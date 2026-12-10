# NestJS + TypeORM 公共分页、动态查询与三层 VO 架构实现规范

> **给内部 AI 助手的指令（Prompt）：**
> 请严格遵循本规范的**分层职责边界、目录结构、`static readonly` 表/字段常量约定、Swagger 泛型分页装饰器以及 `QueryHelper` 四步查询流水线**，在当前 `NestJS + TypeORM` 项目中实现分页列表查询、多表 `JOIN` 与字段投影、动态 `WHERE` 拼接（含前置业务条件分支）以及“指定排序字段置顶 + 其余默认排序字段顺延”的功能。

---

## 一、 整体目录结构与单向依赖流

### 1. 标准目录结构
```text
src/
├── common/
│   ├── decorators/
│   │   └── api-paginated-response.decorator.ts  # 解决 Swagger 泛型擦除不显示 items 字段结构
│   ├── request/
│   │   └── base-page.request.ts                 # BasePageParam 纯接口 + BasePageRequest(Swagger + 校验)
│   ├── response/
│   │   └── page.response.ts                     # PageResult<T> 纯接口 + PageResponse<T>(Swagger)
│   └── database/
│       ├── join-select.builder.ts               # 链式 SELECT 字段投影与动态 JOIN 构造器
│       ├── where.builder.ts                     # 链式动态 WHERE 构造器 (eq/like/between/keyword/when/rawWhen)
│       └── query.helper.ts                      # 统一查询入口、5项默认优先级置顶重排、双模式安全分页
└── modules/order/                               # 业务模块示例（按实际模块替换）
    ├── OrderModule.ts
    ├── controller/
    │   ├── OrderController.ts                   # 路由接入、@ApiPaginatedResponse、Request <-> ServiceVO 转换
    │   ├── request/
    │   │   └── orderRequest.ts                  # 继承 BasePageRequest，承载 @ApiPropertyOptional 与参数校验
    │   └── reponse/
    │       └── orderReponse.ts                  # 承载 @ApiProperty，定义对外前端展示契约
    ├── service/
    │   ├── IOrderService.ts
    │   ├── servicevo/
    │   │   └── order.service-vo.ts              # 纯 TS interface，屏蔽 HTTP/Swagger 协议，支持多入口复用
    │   └── impl/
    │       └── OrderService.ts                  # 业务逻辑编排、虚拟状态拆解、跨服务聚合、事务控制
    └── data/
        ├── entities/
        │   ├── order.entity.ts                  # 数据库单表 1:1 映射（严禁反向 import Repository）
        │   ├── customer.entity.ts
        │   └── shop.entity.ts
        ├── repositoryvo/
        │   └── order.repository-vo.ts           # 纯 TS interface，承载物理查询条件与多表 JOIN 平铺结果
        ├── IOrderRepository.ts
        └── impl/
            ├── OrderRepository.ts               # static readonly 表名/字段常量 + col() + QueryHelper 四步查询
            ├── CustomerRepository.ts
            └── ShopRepository.ts
```

### 2. 三层 VO 职责边界与“防过度设计”准则

```text
HTTP 请求 ──(Request)──▶ [Controller 层] ──(QueryServiceVo)──▶ [Service 层] ──(QueryRepositoryVo)──▶ [Repository 层]
HTTP 响应 ◀─(Response)── [Controller 层] ◀─(ServiceVo)──────── [Service 层] ◀─(RepositoryVo)──────── [Repository 层]
```

| 层级 | 核心对象 | 应该干什么 | 严禁干什么 / 防过度设计技巧 |
| :--- | :--- | :--- | :--- |
| **Controller 层** | `Request` / `Response` (`class`) | 1. 挂载 `@ApiProperty` / `@ApiPaginatedResponse` 生成 Swagger 文档；<br>2. 挂载 `class-validator` 做入参格式校验与类型转换；<br>3. 完成 `Request -> ServiceVO` 与 `ServiceVO -> Response` 转换。 | **严禁**写业务 `if/else` 或出现数据库字段名。<br>*注：因挂载了大量装饰器，必须使用 `class` 并与下层隔离。* |
| **Service 层** | `ServiceVO` (`interface`) | 1. **屏蔽传输协议**（支持 HTTP / 定时任务 Cron / MQ 多入口调用）；<br>2. 业务规则编排、**前端虚拟状态拆解**、跨多个 Repository / 第三方服务聚合数据、控制事务边界。 | **防过度设计**：`ServiceVO` 统一使用**纯 TS `interface`**（零装饰器、零运行时开销），通用分页结构直接复用 `BasePageParam` 与 `PageResult<T>`。 |
| **Repository 层** | `static readonly` + `RepositoryVO` (`interface`) | 1. 用 `static readonly` 集中定义物理表名与物理列名，消灭 SQL 魔法字符串；<br>2. 用 `QueryHelper` 完成 `SELECT & JOIN -> WHERE -> 优先级排序 -> 分页`；<br>3. 多表连表平铺结果直接输出为 `RepositoryVO`。 | **严禁**反向 `import` Service 或 Controller 层的类；<br>**严禁** `Entity` 反向 `import Repository`（防装饰器加载期循环依赖崩溃）；<br>当查询入参与 `ServiceVO` 一致时，直接通过 TS `extends` 复用类型定义。 |

---

## 二、 核心工具类设计理念与避坑说明

### 1. Swagger 泛型分页装饰器 (`@ApiPaginatedResponse`)
- **痛点**：TypeScript 编译后会擦除泛型 `PageResponse<OrderResponse>`，直接写 `@ApiOkResponse({ type: PageResponse })` 会导致 Swagger 文档中 `items` 变成无字段的 `object[]`。
- **方案**：通过 `@ApiExtraModels(PageResponse, model)` + OpenAPI `allOf` + `getSchemaPath(model)` 动态绑定 `items` 元素模型，前端在 Swagger UI 中可直接查看完整返回字段。

### 2. `join-select.builder.ts`（配合 `static readonly` 表名与物理列名）
- **跨数据库安全投影 (`selectColumnsAs<RepositoryVo>`)**：
  接收 `{ vo属性名: Repository.col(Repository.COL_XXX) }` 映射对象，内部调用 TypeORM 原生 `qb.escape(voKey)` 自动适配当前数据库驱动转义符（MySQL 自动加反引号 `` `orderNo` ``，PostgreSQL 自动加双引号 `"orderNo"`），既防止驼峰别名被折叠为全小写，又享受 `RepositoryVo` 属性名编译期校验。
- **灵活连表 (`leftJoinTable` / `innerJoinTable` / `joinWhen`)**：
  无需在 `Entity` 上强行绑死 `@ManyToOne` 外键装饰器，直接传入关联表的 `static readonly TABLE_NAME` 和 `col()` 常量即可完成多表 `JOIN`；配合 `joinWhen` 可实现“仅当传入某筛选条件时才动态连表”。

### 3. `where.builder.ts`（链式动态 `WHERE` 与条件分支）
- **智能判空**：自动跳过 `undefined`、`null`、空白字符串 `''` 和空数组 `[]`（防止 `IN ()` SQL 语法报错），**精准保留数字 `0` 和布尔值 `false`**。
- **唯一参数名**：内置自增序号 `paramIndex`（如 `:p_o_created_at_0`、`:p_o_created_at_1`），同一字段多次调用（如 `gte` + `lte`）绝不互相覆盖参数。
- **安全防护**：所有列名强制通过 `/^[a-zA-Z0-9_.]+$/` 白名单字符校验；`like` / `likeRight` / `keyword` 自动转义用户输入中的 `%` 和 `_` 通配符。
- **前置业务分支 (`when` / `rawWhen`)**：优雅支持“`status === 3` 时才拼接附加条件”或跨列对比表达式，不断链、不重名。

### 4. `query.helper.ts`（优先级置顶排序 + 双模式分页）
- **优先级置顶排序 (`applyPrioritySort`)**：
  预设 N 项默认排序规则（如默认 5 项物理列全部 `DESC`）。若前端传入合法的 `sortKey`（如 `num`）与 `sortType`（兼容 `desc`/`DESC`），自动将该字段**置顶为第一排序优先级**，其余未被指定的 4 项按原默认顺序依次追加在后面（通过 `orderBy` + `addOrderBy` 严格保序，并通过白名单映射杜绝 `ORDER BY` 注入）。
- **物理列名平铺分页 (`paginateRaw`) vs 实体分页 (`paginate`)**：
  - 当 `static readonly` 存的是**下划线物理列名**（如 `order_no`、`created_at`）且配合多表投影返回 `RepositoryVO` 时，**必须使用 `paginateRaw`**（内部克隆并清空 `ORDER BY` 后统计 `getCount()`，再用 `offset/limit + getRawMany()` 取数），完美规避 TypeORM `skip/take` 按驼峰属性解析元数据报错的问题，且 SQL 性能更优。
  - 当使用 Entity 驼峰属性名且含一对多实体嵌套映射时，使用 `paginate`（`skip/take + getManyAndCount()`）。

---

## 三、 公共层完整代码 (`src/common/`)

### 1. `base-page.request.ts` & `page.response.ts` & `@ApiPaginatedResponse`

```typescript
// src/common/request/base-page.request.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export enum SortType {
  ASC = 'ASC',
  DESC = 'DESC',
}

/** 纯净分页接口（供 ServiceVO / RepositoryVO 继承，零装饰器污染） */
export interface BasePageParam {
  page: number;
  pageSize: number;
  sortKey?: string;
  sortType?: SortType;
}

/** Controller 层分页基类（含 Swagger 与校验装饰器） */
export class BasePageRequest implements BasePageParam {
  @ApiPropertyOptional({ description: '页码（从 1 开始）', default: 1, example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ description: '每页条数（最大 100）', default: 20, example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;

  @ApiPropertyOptional({ description: '优先排序字段名（置顶排序，其余默认项顺延）', example: 'num' })
  @IsOptional()
  @IsString()
  sortKey?: string;

  @ApiPropertyOptional({ description: '排序方向（兼容大小写）', enum: SortType, example: SortType.DESC })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsEnum(SortType)
  sortType?: SortType;
}
```

```typescript
// src/common/response/page.response.ts
import { ApiProperty } from '@nestjs/swagger';

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export class PageResponse<T> implements PageResult<T> {
  @ApiProperty({ description: '当前页数据列表', isArray: true })
  items: T[];

  @ApiProperty({ description: '总记录数', example: 125 })
  total: number;

  @ApiProperty({ description: '当前页码', example: 1 })
  page: number;

  @ApiProperty({ description: '每页条数', example: 20 })
  pageSize: number;

  constructor(items: T[], total: number, page: number, pageSize: number) {
    this.items = items;
    this.total = total;
    this.page = page;
    this.pageSize = pageSize;
  }
}
```

```typescript
// src/common/decorators/api-paginated-response.decorator.ts
import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { PageResponse } from '../response/page.response';

export const ApiPaginatedResponse = <TModel extends Type<any>>(
  model: TModel,
  description = '分页查询成功',
) => {
  return applyDecorators(
    ApiExtraModels(PageResponse, model),
    ApiOkResponse({
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(PageResponse) },
          {
            properties: {
              items: {
                type: 'array',
                items: { $ref: getSchemaPath(model) },
              },
            },
          },
        ],
      },
    }),
  );
};
```

### 2. `join-select.builder.ts` / `where.builder.ts` / `query.helper.ts`
完整源码位于：
- [src/common/database/join-select.builder.ts](./src/common/database/join-select.builder.ts)
- [src/common/database/where.builder.ts](./src/common/database/where.builder.ts)
- [src/common/database/query.helper.ts](./src/common/database/query.helper.ts)

---

## 四、 业务模块分层实现标准模板 (`src/modules/order/`)

### 1. Repository 层（`static readonly` + `RepositoryVO` + 四步查询流水线）

```typescript
// src/modules/order/data/repositoryvo/order.repository-vo.ts
import { BasePageParam } from '../../../../common/request/base-page.request';

export interface OrderQueryRepositoryVo extends BasePageParam {
  orderNo?: string;
  status?: number;
  customerName?: string;
  shopName?: string;
  minRefundAmount?: number;
  onlyPartialShipped?: boolean;
  startTime?: string;
  endTime?: string;
  keyword?: string;
}

export interface OrderRepositoryVo {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: number;
  customerName?: string;
  shopName?: string;
  createdAt: Date;
}
```

```typescript
// src/modules/order/data/impl/OrderRepository.ts
@Injectable()
export class OrderRepository implements IOrderRepository {
  // 1. 表名与物理列名常量 (static readonly)
  static readonly TABLE_NAME = 't_order';
  static readonly ALIAS = 'o';

  static readonly COL_ID = 'id';
  static readonly COL_ORDER_NO = 'order_no';
  static readonly COL_CUSTOMER_ID = 'customer_id';
  static readonly COL_SHOP_ID = 'shop_id';
  static readonly COL_PRIORITY = 'priority';
  static readonly COL_NUM = 'num';
  static readonly COL_SHIPPED_NUM = 'shipped_num';
  static readonly COL_AMOUNT = 'amount';
  static readonly COL_STATUS = 'status';
  static readonly COL_REFUND_AMOUNT = 'refund_amount';
  static readonly COL_REFUND_TIME = 'refund_time';
  static readonly COL_CREATED_AT = 'created_at';

  static col(column: string, alias: string = OrderRepository.ALIAS): string {
    return `${alias}.${column}`;
  }

  // 2. 默认 5 项降序规则
  private static readonly DEFAULT_SORTS: SortRule[] = [
    { key: 'priority',  column: OrderRepository.col(OrderRepository.COL_PRIORITY),   defaultOrder: SortType.DESC },
    { key: 'amount',    column: OrderRepository.col(OrderRepository.COL_AMOUNT),     defaultOrder: SortType.DESC },
    { key: 'num',       column: OrderRepository.col(OrderRepository.COL_NUM),        defaultOrder: SortType.DESC },
    { key: 'status',    column: OrderRepository.col(OrderRepository.COL_STATUS),     defaultOrder: SortType.DESC },
    { key: 'createdAt', column: OrderRepository.col(OrderRepository.COL_CREATED_AT), defaultOrder: SortType.DESC },
  ];

  constructor(
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;

    const qb = this.repo.createQueryBuilder(O.ALIAS);

    // Step 1: SELECT & JOIN
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: O.col(O.COL_ID),
        orderNo: O.col(O.COL_ORDER_NO),
        num: O.col(O.COL_NUM),
        amount: O.col(O.COL_AMOUNT),
        status: O.col(O.COL_STATUS),
        createdAt: O.col(O.COL_CREATED_AT),
        customerName: C.col(C.COL_NAME),
        shopName: S.col(S.COL_SHOP_NAME),
      })
      .leftJoinTable(C.TABLE_NAME, C.ALIAS, `${C.col(C.COL_ID)} = ${O.col(O.COL_CUSTOMER_ID)}`)
      .leftJoinTable(
        S.TABLE_NAME,
        S.ALIAS,
        `${S.col(S.COL_ID)} = ${O.col(O.COL_SHOP_ID)} AND ${S.col(S.COL_IS_DELETED)} = :isDel`,
        { isDel: 0 },
      );

    // Step 2: 动态 WHERE（含 status === 3 条件分支与跨列比较）
    QueryHelper.where(qb)
      .likeRight(O.col(O.COL_ORDER_NO), vo.orderNo)
      .like(C.col(C.COL_NAME), vo.customerName)
      .like(S.col(S.COL_SHOP_NAME), vo.shopName)
      .eq(O.col(O.COL_STATUS), vo.status)
      .when(vo.status === 3, (w) => {
        w.isNotNull(O.col(O.COL_REFUND_TIME))
          .gte(O.col(O.COL_REFUND_AMOUNT), vo.minRefundAmount);
      })
      .rawWhen(vo.onlyPartialShipped, `${O.col(O.COL_SHIPPED_NUM)} < ${O.col(O.COL_NUM)}`)
      .between(O.col(O.COL_CREATED_AT), vo.startTime, vo.endTime)
      .keyword([O.col(O.COL_ORDER_NO), C.col(C.COL_NAME)], vo.keyword);

    // Step 3: 优先级动态排序（传参置顶 + 其余顺延）
    QueryHelper.applyPrioritySort(qb, vo, O.DEFAULT_SORTS, {
      customerName: C.col(C.COL_NAME),
      shopName: S.col(S.COL_SHOP_NAME),
    });

    // Step 4: 平铺投影分页
    return QueryHelper.paginateRaw<OrderRepositoryVo>(qb, vo);
  }
}
```

### 2. Service 层（`ServiceVO` + 业务编排）
参见 [src/modules/order/service/servicevo/order.service-vo.ts](./src/modules/order/service/servicevo/order.service-vo.ts) 与 [src/modules/order/service/impl/OrderService.ts](./src/modules/order/service/impl/OrderService.ts)。

### 3. Controller 层（Swagger 文档注解 + 参数校验 + 转发）
参见 [src/modules/order/controller/request/orderRequest.ts](./src/modules/order/controller/request/orderRequest.ts)、[src/modules/order/controller/reponse/orderReponse.ts](./src/modules/order/controller/reponse/orderReponse.ts) 与 [src/modules/order/controller/OrderController.ts](./src/modules/order/controller/OrderController.ts)。
