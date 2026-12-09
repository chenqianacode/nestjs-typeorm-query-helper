# NestJS + TypeORM 公共分页、优先级排序与动态查询实现规范

> **给 AI 助手的指令（Prompt）：**
> 请严格按照本规范的设计理念、目录结构、工具类代码与分层职责，在当前 `NestJS + TypeORM` 项目中实现公共分页查询、动态 `WHERE` 拼接（含前置条件分支）、`JOIN` 关联查询以及“指定字段置顶 + 默认多字段顺延”的排序逻辑。请勿破坏项目既有的 `Controller -> IService/ServiceImpl -> IRepository/RepositoryImpl` 分层解耦结构。

---

## 一、 项目目录结构约定

```text
src/
├── common/
│   ├── request/
│   │   └── base-page.request.ts      # 公共分页与排序入参基类
│   ├── response/
│   │   └── page.response.ts          # 公共分页响应包装类
│   └── database/
│       ├── where.builder.ts          # 链式动态 WHERE 构造器
│       └── query.helper.ts           # 优先级排序、分页执行与查询入口工具
└── modules/order/                    # 业务模块示例（按实际模块名替换）
    ├── OrderModule.ts
    ├── controller/
    │   ├── OrderController.ts
    │   ├── request/
    │   │   └── orderRequest.ts       # 继承 BasePageRequest
    │   └── reponse/                  # 保持与现有项目目录命名一致
    │       └── orderReponse.ts
    ├── service/
    │   ├── IOrderService.ts
    │   └── impl/
    │       └── OrderService.ts
    └── data/
        ├── entities/
        │   ├── order.entity.ts
        │   ├── customer.entity.ts
        │   └── order-item.entity.ts
        ├── IOrderRepository.ts
        └── impl/
            └── OrderRepository.ts
```

---

## 二、 核心工具类设计理念

### 1. `where.builder.ts` 设计理念
1. **链式动态拼接与空值自动忽略**：替代散落的 `if` 判断。当参数为 `undefined`、`null` 或空字符串 `''` 时自动跳过；**但必须保留数字 `0` 和布尔值 `false`**（避免 `status = 0` 被误过滤）。
2. **防参数名覆盖冲突**：对同一字段同时调用多次条件（如 `.gte('order.createdAt', start)` 与 `.lte('order.createdAt', end)`）时，内部通过自增序号 `paramIndex` 生成唯一占位符（如 `:p_order_createdAt_0`、`:p_order_createdAt_1`），杜绝参数互相覆盖。
3. **防 SQL 注入与通配符逃逸**：
   - 所有值均通过 TypeORM 参数化绑定传入；
   - 所有列名强制校验正则 `/^[a-zA-Z0-9_.]+$/`，禁止非法字符拼接；
   - `LIKE` 查询自动转义用户输入中的 `%` 和 `_` 通配符；
   - `IN` / `NOT IN` 自动拦截空数组 `[]`，避免生成 `IN ()` 导致 SQL 语法异常。
4. **支持前置业务条件分支（`when` / `rawWhen`）**：针对类似“`status === 3` 时才额外拼接某些条件或转换虚拟状态”的业务场景，在不打断链式调用的前提下完成条件分支与原生 SQL 表达式拼接，且内部复用同一 `paramIndex` 保证参数安全。

### 2. `query.helper.ts` 设计理念
1. **优先级置顶排序（核心业务规则）**：
   - 支持配置 N 项默认排序规则（例如默认 5 个字段全部 `DESC`）。
   - 当前端传入合法的 `sortKey`（如 `num`）和 `sortType`（兼容大小写 `desc`/`DESC`、`asc`/`ASC`）时，**将该字段置于 `ORDER BY` 第一优先级**，其余未被指定的默认排序字段**保持原有先后顺序顺延排在后面**（自动去重）。
   - 使用**字段白名单映射表**（前端字段名 `key` -> 数据库真实列名 `alias.column`），既支持对 `JOIN` 关联表字段排序，又彻底阻断 `ORDER BY` SQL 注入，同时使用 `orderBy` + `addOrderBy` 严格保证 SQL 多字段排序先后顺序。
2. **兼容 `JOIN` 的安全分页**：
   - 统一使用 `skip().take().getManyAndCount()`，而非 `offset().limit()`。当查询包含一对多（`OneToMany`）的 `leftJoinAndSelect` 时，`offset/limit` 会按笛卡尔积展开后的行截断导致主表条数不足，而 `skip/take` 能保证返回的主表实体分页条数与 `total` 绝对准确。

---

## 三、 公共基础代码片段

### 1. 公共分页请求与响应 (`base-page.request.ts` & `page.response.ts`)

```typescript
// src/common/request/base-page.request.ts
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export enum SortType {
  ASC = 'ASC',
  DESC = 'DESC',
}

export class BasePageRequest {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;

  @IsOptional()
  @IsString()
  sortKey?: string;

  /** 兼容前端传 'desc' / 'DESC' / 'asc' / 'ASC' */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsEnum(SortType)
  sortType?: SortType;
}
```

```typescript
// src/common/response/page.response.ts
export class PageResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;

  constructor(items: T[], total: number, page: number, pageSize: number) {
    this.items = items;
    this.total = total;
    this.page = page;
    this.pageSize = pageSize;
  }
}
```

### 2. 链式动态条件构造器 (`where.builder.ts`)

```typescript
// src/common/database/where.builder.ts
import { Brackets, ObjectLiteral, SelectQueryBuilder, WhereExpressionBuilder } from 'typeorm';

export class WhereBuilder<T extends ObjectLiteral> {
  private paramIndex = 0;

  constructor(
    private readonly qb: SelectQueryBuilder<T> | WhereExpressionBuilder,
    private readonly prefix = 'p',
  ) {}

  private assertValidColumn(column: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(column)) {
      throw new Error(`Invalid SQL column name: ${column}`);
    }
  }

  private nextParam(column: string): string {
    this.assertValidColumn(column);
    const safeName = column.replace(/\./g, '_');
    return `${this.prefix}_${safeName}_${this.paramIndex++}`;
  }

  /** 过滤 undefined / null / 空白字符串，但保留 0 和 false */
  private hasValue(val: unknown): boolean {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    return true;
  }

  eq(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} = :${param}`, { [param]: val });
    }
    return this;
  }

  ne(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} != :${param}`, { [param]: val });
    }
    return this;
  }

  gt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} > :${param}`, { [param]: val });
    }
    return this;
  }

  gte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} >= :${param}`, { [param]: val });
    }
    return this;
  }

  lt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} < :${param}`, { [param]: val });
    }
    return this;
  }

  lte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} <= :${param}`, { [param]: val });
    }
    return this;
  }

  /** 全模糊 LIKE %val% */
  like(column: string, val?: string): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      const escaped = val!.trim().replace(/[%_]/g, '\\$&');
      this.qb.andWhere(`${column} LIKE :${param}`, { [param]: `%${escaped}%` });
    }
    return this;
  }

  /** 右模糊 LIKE val%（可命中前缀索引） */
  likeRight(column: string, val?: string): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      const escaped = val!.trim().replace(/[%_]/g, '\\$&');
      this.qb.andWhere(`${column} LIKE :${param}`, { [param]: `${escaped}%` });
    }
    return this;
  }

  in(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} IN (:...${param})`, { [param]: vals });
    }
    return this;
  }

  notIn(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} NOT IN (:...${param})`, { [param]: vals });
    }
    return this;
  }

  /** 范围查询：支持单边或双边有值 */
  between(column: string, min?: unknown, max?: unknown): this {
    return this.gte(column, min).lte(column, max);
  }

  isNull(column: string): this {
    this.assertValidColumn(column);
    this.qb.andWhere(`${column} IS NULL`);
    return this;
  }

  isNotNull(column: string): this {
    this.assertValidColumn(column);
    this.qb.andWhere(`${column} IS NOT NULL`);
    return this;
  }

  /** 多字段 OR 关键字搜索：AND (col1 LIKE %kw% OR col2 LIKE %kw%) */
  keyword(columns: string[], kw?: string): this {
    if (this.hasValue(kw) && columns.length > 0) {
      const param = this.nextParam('keyword');
      const escaped = `%${kw!.trim().replace(/[%_]/g, '\\$&')}%`;

      this.qb.andWhere(
        new Brackets((subQb) => {
          columns.forEach((col, idx) => {
            this.assertValidColumn(col);
            if (idx === 0) {
              subQb.where(`${col} LIKE :${param}`, { [param]: escaped });
            } else {
              subQb.orWhere(`${col} LIKE :${param}`, { [param]: escaped });
            }
          });
        }),
      );
    }
    return this;
  }

  /**
   * 条件分支：满足特定前置条件（例如 status === 3）时才拼接子条件，可选 else 分支
   */
  when(
    condition: boolean | undefined | null,
    onTrue: (wb: this) => void,
    onFalse?: (wb: this) => void,
  ): this {
    if (Boolean(condition)) {
      onTrue(this);
    } else if (onFalse) {
      onFalse(this);
    }
    return this;
  }

  /**
   * 原生表达式分支：满足前置条件时拼接自定义 SQL（如跨列对比、数据库函数等）
   */
  rawWhen(
    condition: boolean | undefined | null,
    sql: string,
    params?: ObjectLiteral,
  ): this {
    if (Boolean(condition)) {
      this.qb.andWhere(sql, params);
    }
    return this;
  }
}
```

### 3. 排序与分页助手 (`query.helper.ts`)

```typescript
// src/common/database/query.helper.ts
import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { BasePageRequest, SortType } from '../request/base-page.request';
import { WhereBuilder } from './where.builder';

export interface SortRule {
  key: string;          // 前端传入的 sortKey 名称，例如 'num'
  column: string;       // 数据库真实查询别名+字段，例如 'order.num' 或 'customer.name'
  defaultOrder: SortType;
}

export class QueryHelper {
  /** 1. 开启链式动态 WHERE 构造 */
  static where<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /**
   * 2. 优先级重排：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方。
   */
  static applyPrioritySort<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    req: BasePageRequest,
    defaultRules: SortRule[],
    extraAllowedColumns: Record<string, string> = {},
  ): SelectQueryBuilder<T> {
    const columnMap = new Map<string, string>();
    defaultRules.forEach((r) => columnMap.set(r.key, r.column));
    Object.entries(extraAllowedColumns).forEach(([k, col]) => columnMap.set(k, col));

    const finalSorts: Array<{ column: string; order: SortType }> = [];

    const normalizedOrder =
      req.sortType?.toUpperCase() === SortType.ASC ? SortType.ASC : SortType.DESC;

    // 前端指定排序字段置顶
    if (req.sortKey && columnMap.has(req.sortKey)) {
      finalSorts.push({
        column: columnMap.get(req.sortKey)!,
        order: req.sortType ? normalizedOrder : SortType.DESC,
      });
    }

    // 其余默认排序项按原顺序顺延
    for (const rule of defaultRules) {
      if (rule.key !== req.sortKey) {
        finalSorts.push({
          column: rule.column,
          order: rule.defaultOrder,
        });
      }
    }

    finalSorts.forEach((item, index) => {
      if (index === 0) {
        qb.orderBy(item.column, item.order);
      } else {
        qb.addOrderBy(item.column, item.order);
      }
    });

    return qb;
  }

  /** 3. 安全分页查询（兼容一对多 leftJoinAndSelect） */
  static async paginate<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    req: BasePageRequest,
  ): Promise<[T[], number]> {
    const page = Number(req.page) > 0 ? Number(req.page) : 1;
    const pageSize = Number(req.pageSize) > 0 ? Number(req.pageSize) : 20;
    const skip = (page - 1) * pageSize;

    qb.skip(skip).take(pageSize);
    return qb.getManyAndCount();
  }
}
```

---

## 四、 各分层职责与代码实现模板

### 1. Data / Repository 层 (`data/`)

#### 核心职责
- **只关注数据访问与 SQL 组装**，不包含业务逻辑与响应 DTO 转换。
- 在 `RepositoryImpl` 中完成：
  1. 创建 `QueryBuilder` 并声明表关联（`leftJoinAndSelect` / `leftJoin`）；
  2. 定义当前业务表的默认多字段排序规则常量（如默认 5 项降序）；
  3. 使用 `QueryHelper.where(qb)` 组装动态条件与 `when` 状态分支；
  4. 使用 `QueryHelper.applyPrioritySort(...)` 应用优先级排序；
  5. 使用 `QueryHelper.paginate(...)` 返回 `[Entity[], total]`。

#### 代码模板
参见 `src/modules/order/data/IOrderRepository.ts` 与 `src/modules/order/data/impl/OrderRepository.ts`：

```typescript
// 默认 5 项降序规则。若前端传 sortKey='num', sortType='desc'，
// 实际排序顺序自动变为：num -> priority -> amount -> status -> createdAt
const ORDER_DEFAULT_SORTS: SortRule[] = [
  { key: 'priority',  column: 'order.priority',  defaultOrder: SortType.DESC },
  { key: 'amount',    column: 'order.amount',    defaultOrder: SortType.DESC },
  { key: 'num',       column: 'order.num',       defaultOrder: SortType.DESC },
  { key: 'status',    column: 'order.status',    defaultOrder: SortType.DESC },
  { key: 'createdAt', column: 'order.createdAt', defaultOrder: SortType.DESC },
];

@Injectable()
export class OrderRepository implements IOrderRepository {
  constructor(
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  async findPage(req: OrderQueryRequest): Promise<[OrderEntity[], number]> {
    const qb = this.repo.createQueryBuilder('order');

    // 1. JOIN 关联表
    qb.leftJoinAndSelect('order.customer', 'customer')
      .leftJoinAndSelect('order.items', 'items');

    // 2. 链式拼接动态 WHERE
    QueryHelper.where(qb)
      .likeRight('order.orderNo', req.orderNo)
      .like('customer.name', req.customerName)
      .eq('order.status', req.status)
      // 前置条件示例：当 status === 3 时才附加额外筛选条件
      .when(req.status === 3, (w) => {
        w.isNotNull('order.refundTime')
         .gte('order.refundAmount', req.minRefundAmount);
      })
      // 原生条件示例：特定条件下进行跨列比较
      .rawWhen(req.onlyPartialShipped, 'order.shippedNum < order.num')
      .between('order.createdAt', req.startTime, req.endTime)
      .keyword(['order.orderNo', 'customer.name'], req.keyword);

    // 3. 优先级动态排序（同时可开放关联表字段参与排序）
    QueryHelper.applyPrioritySort(qb, req, ORDER_DEFAULT_SORTS, {
      customerName: 'customer.name',
    });

    // 4. 执行分页
    return QueryHelper.paginate(qb, req);
  }
}
```

---

### 2. Service 层 (`service/`)

#### 核心职责
- **业务编排与模型转换**：通过接口 Token 注入 `IOrderRepository`，不直接依赖 TypeORM 的 `Repository` 或 `QueryBuilder`（保持与 ORM 解耦）。
- 将底层返回的 `Entity[]`（包含关联实体数据）裁剪、脱敏并映射为对外暴露的 `OrderResponse[]`，最终封装成 `PageResponse<OrderResponse>` 返回。

参见 `src/modules/order/service/IOrderService.ts` 与 `src/modules/order/service/impl/OrderService.ts`。

---

### 3. Controller 层 (`controller/`)

#### 核心职责
- **路由接入、入参绑定与格式校验**：
  - `request/orderRequest.ts` 继承 `BasePageRequest`，通过 `class-validator` 与 `class-transformer` 校验和转换 Query 参数类型（需确保全局开启 `ValidationPipe({ transform: true })`）。
  - `reponse/orderReponse.ts` 定义清晰的前端契约字段。
  - `OrderController` 仅接收请求并转发给 `IOrderService`，不写任何业务判断或查询逻辑。

参见 `src/modules/order/controller/` 目录下完整源码。
