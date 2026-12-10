# LaKeel Cloud (2.1.*) / NestJS + TypeORM (0.2.45) 公共分页、动态查询与三层 VO 实现规范

> **给内部 AI 助手的指令（Prompt）：**
> 当前工程基于 **`LaKeel Cloud (2.1.*)` + `NestJS` + `TypeORM 0.2.45` + `PostgreSQL`**。在编写或改造代码前，请先扫描当前工程中任意一个既有业务模块，确认并**原样沿用**工程现有的 `@lakeel/*` 底座用法（包括：`RepositoryImpl` 的框架基类继承或 `SelectQueryBuilder` 获取方式、事务与日志装饰器、框架异常类、`@Inject` Token 命名规则）。
>
> **⚠️ TypeORM `0.2.45` 版本强约束（严禁生成 `0.3.x` 专属语法！）：**
> 1. **禁止使用 `DataSource`**（`0.3.x` 新增）：一律沿用工程既有的 `Connection` / `Repository` / 框架封装获取连接；
> 2. **禁止给 `getRawMany()` / `getRawOne()` 传泛型参数**（`0.2.45` 写 `getRawMany<Vo>()` 会报 `TS2558: Expected 0 type arguments`），必须写成 `(await qb.getRawMany()) as Vo[]`；
> 3. **禁止调用 `qb.escape()` 与 `qb.alias`**（`0.2.45` 中非 public / 不存在），转义标识符必须走 `qb.connection.driver.escape(name)`，主表别名走 `qb.expressionMap.mainAlias?.name`；
> 4. **禁止调用无参 `qb.orderBy()`**（`0.2.45` 签名要求至少 1 个参数；且 `qb.getCount()` 内部 `executeCountQuery` 已自动 `clone` 并剥离 `orderBy/limit/offset`，直接 `await qb.getCount()` 即可）。
>
> 在此基础上，严格按本规范落地公共查询组件（`src/common/`）与三层 VO 分层代码：
> - **禁止自建 `BaseRepository` 继承基类**（避免与 `LaKeel Cloud` 框架基类产生单继承冲突或绕过多租户/事务上下文），采用 `QueryHelper` **无侵入式组合模式**；
> - 保持 `Controller (Request/Response + Swagger) -> Service (IService + ServiceVO) -> Data (IRepository + RepositoryVO + static readonly 物理表/字段常量)` 单向依赖结构；
> - 使用 `QueryHelper` 四步流水线：**`joinSelect` -> `where` -> `applyPrioritySort`（传参置顶 + 其余默认项顺延） -> `paginateRaw`**。

---

## 一、 为什么针对 `LaKeel Cloud 2.1.*` + `TypeORM 0.2.45` 采用“无侵入组合模式”？

1. **保护框架事务传播与多租户上下文（不自建 `BaseRepository`）**
   - `LaKeel Cloud 2.1.*` 内部接管了请求级事务传播（Transaction）、多租户 Schema 隔离与日志追踪，工程内的 `RepositoryImpl` 通常已继承框架基类或通过框架封装方法获取 `EntityManager` / `SelectQueryBuilder`。
   - TypeScript 仅支持单继承（`extends`）。`QueryHelper` 采用**纯组合设计**（`QueryHelper.col`、`QueryHelper.joinSelect(qb)`、`QueryHelper.where(qb)`），不抢占 `extends` 继承位，直接增强框架生成的 `qb`，100% 保留框架原生事务与多租户能力。
2. **精确对齐 `TypeORM 0.2.45` 类型签名**
   - `JoinSelectBuilder.selectColumnsAs` 使用 `0.2.45` 原生 `this.qb.connection.driver.escape(voKey)` 转义别名；
   - `QueryHelper.paginateRaw` 使用 `0.2.45` 原生 `qb.getCount()` + `(await qb.offset().limit().getRawMany()) as R[]`；
   - `QueryHelper.joinSelect` 使用 `qb.expressionMap.mainAlias?.name` 回退解析主表别名，在 `TypeORM 0.2.45` 下 100% 零编译警告。
3. **针对 PostgreSQL 深度适配**
   - **驼峰别名防小写折叠**：PostgreSQL 会将未加双引号的 `AS orderNo` 自动折叠为全小写 `orderno`，导致 `RepositoryVO` 丢字段。`selectColumnsAs` 通过驱动转义在 PG 下自动生成 `AS "orderNo"`。
   - **大小写不敏感模糊检索**：`WhereBuilder` 原生提供 PostgreSQL 专用的 `ilike`、`ilikeRight` 以及 `keyword(..., true)`，并自动转义输入中的 `%` 与 `_` 通配符。

---

## 二、 目录结构与三层 VO 职责边界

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
│       ├── join-select.builder.ts               # 链式 SELECT 字段投影与动态 JOIN 构造器 (0.2.45 适配)
│       ├── where.builder.ts                     # 链式动态 WHERE 构造器 (eq/like/ilike/between/when/rawWhen)
│       └── query.helper.ts                      # 零继承 col 拼接、优先级置顶重排、双模式安全分页 (0.2.45 适配)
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
    │       └── OrderService.ts                  # 业务逻辑编排、虚拟状态拆解、跨服务聚合、框架事务边界
    └── data/
        ├── entities/
        │   ├── order.entity.ts                  # 数据库单表 1:1 映射（严禁反向 import Repository 防循环依赖）
        │   ├── customer.entity.ts
        │   └── shop.entity.ts
        ├── repositoryvo/
        │   └── order.repository-vo.ts           # 纯 TS interface，承载物理查询条件与多表 JOIN 平铺结果
        ├── IOrderRepository.ts
        └── impl/
            ├── OrderRepository.ts               # static readonly 物理表/字段常量 + QueryHelper 四步查询
            ├── CustomerRepository.ts
            └── ShopRepository.ts
```

### 2. 三层 VO 职责对照与“防过度设计”准则

| 层级 | 核心对象 | 核心职责 | 严禁事项 / 防过度设计技巧 |
| :--- | :--- | :--- | :--- |
| **Controller 层** | `Request` / `Response` (`class`) | 1. 挂载 `@ApiProperty` 与 `@ApiPaginatedResponse` 生成 Swagger 文档；<br>2. 挂载 `class-validator` 完成 Query/Body 类型转型与格式校验；<br>3. 执行 `Request -> ServiceVO` 与 `ServiceVO -> Response` 转换。 | **严禁**写业务判断或数据库列名。<br>因为挂载了大量装饰器，必须用 `class` 并与下层隔离。 |
| **Service 层** | `ServiceVO` (`interface`) | 1. 屏蔽 HTTP 协议，支持多端 Controller / 定时批处理复用；<br>2. 业务编排、前端虚拟状态拆解、跨服务数据聚合、开启 `LaKeel Cloud` 事务。 | **防过度设计**：`ServiceVO` 用**纯 TS `interface`**（零装饰器、零运行时成本），分页结构直接复用 `BasePageParam` 与 `PageResult<T>`。 |
| **Repository 层** | `static readonly` + `RepositoryVO` (`interface`) | 1. 用 `static readonly` 定义物理表名、**语义化短别名**（如 `'ord'`/`'cust'`，不用单字母防多表撞车）与物理列名；<br>2. 用 `QueryHelper` 执行 `SELECT & JOIN -> WHERE -> 置顶排序 -> 分页` 并输出 `RepositoryVO`。 | **严禁**反向 `import` Service 或 Controller；<br>**严禁** `Entity` 反向 `import Repository`（防装饰器加载期循环依赖崩溃）；<br>查询条件与上层一致时用 TS `extends` 复用。 |

---

## 三、 核心公共代码速览 (`src/common/`)

完整源码可直接复制对应文件：
1. **Swagger 泛型分页装饰器**：[src/common/decorators/api-paginated-response.decorator.ts](./src/common/decorators/api-paginated-response.decorator.ts)
2. **公共分页入参与响应基类**：[src/common/request/base-page.request.ts](./src/common/request/base-page.request.ts) & [src/common/response/page.response.ts](./src/common/response/page.response.ts)
3. **链式 `SELECT & JOIN` 构造器 (`TypeORM 0.2.45`)**：[src/common/database/join-select.builder.ts](./src/common/database/join-select.builder.ts)
4. **链式动态 `WHERE` 构造器 (`TypeORM 0.2.45`)**：[src/common/database/where.builder.ts](./src/common/database/where.builder.ts)
5. **统一查询、置顶排序与分页助手 (`TypeORM 0.2.45`)**：[src/common/database/query.helper.ts](./src/common/database/query.helper.ts)

---

## 四、 `OrderRepository` 标准实现模板（无侵入接入 `LaKeel Cloud 2.1.*`）

完整模块代码见 [src/modules/order/](./src/modules/order/)，核心 `OrderRepository` 写法如下：

```typescript
// src/modules/order/data/impl/OrderRepository.ts
@Injectable()
export class OrderRepository implements IOrderRepository {
  // 1. 表名、语义化短别名与物理列名常量 (static readonly)
  static readonly TABLE_NAME = 't_order';
  static readonly ALIAS = 'ord';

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

  // 2. 默认 5 项降序规则（前端传 sortKey='num', sortType='desc' 时自动将 num 置顶，其余 4 项按原序顺延）
  private static readonly DEFAULT_SORTS: SortRule[] = [
    { key: 'priority',  column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_PRIORITY),   defaultOrder: SortType.DESC },
    { key: 'amount',    column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_AMOUNT),     defaultOrder: SortType.DESC },
    { key: 'num',       column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_NUM),        defaultOrder: SortType.DESC },
    { key: 'status',    column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_STATUS),     defaultOrder: SortType.DESC },
    { key: 'createdAt', column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_CREATED_AT), defaultOrder: SortType.DESC },
  ];

  constructor(
    // [LaKeel Cloud 2.1.* 接入点]：保留工程既有的框架基类继承或 Repository / EntityManager 注入方式
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  private createOrderQB(): SelectQueryBuilder<OrderEntity> {
    // 若工程通过 LaKeel Cloud 框架方法获取带租户/事务上下文的 QueryBuilder，在此统一替换即可
    return this.repo.createQueryBuilder(OrderRepository.ALIAS);
  }

  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;
    const col = QueryHelper.col;

    const qb = this.createOrderQB();

    // Step 1: SELECT & JOIN（内部走 qb.connection.driver.escape 自动双引号转义驼峰别名投影至 OrderRepositoryVo）
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: col(O.ALIAS, O.COL_ID),
        orderNo: col(O.ALIAS, O.COL_ORDER_NO),
        num: col(O.ALIAS, O.COL_NUM),
        amount: col(O.ALIAS, O.COL_AMOUNT),
        status: col(O.ALIAS, O.COL_STATUS),
        createdAt: col(O.ALIAS, O.COL_CREATED_AT),
        customerName: col(C.ALIAS, C.COL_NAME),
        shopName: col(S.ALIAS, S.COL_SHOP_NAME),
      })
      .leftJoinTable(C.TABLE_NAME, C.ALIAS, `${col(C.ALIAS, C.COL_ID)} = ${col(O.ALIAS, O.COL_CUSTOMER_ID)}`)
      .leftJoinTable(
        S.TABLE_NAME,
        S.ALIAS,
        `${col(S.ALIAS, S.COL_ID)} = ${col(O.ALIAS, O.COL_SHOP_ID)} AND ${col(S.ALIAS, S.COL_IS_DELETED)} = :isDel`,
        { isDel: 0 },
      );

    // Step 2: 动态 WHERE（支持 PostgreSQL ilike、status === 3 条件分支与跨列比较）
    QueryHelper.where(qb)
      .likeRight(col(O.ALIAS, O.COL_ORDER_NO), vo.orderNo)
      .ilike(col(C.ALIAS, C.COL_NAME), vo.customerName)
      .ilike(col(S.ALIAS, S.COL_SHOP_NAME), vo.shopName)
      .eq(col(O.ALIAS, O.COL_STATUS), vo.status)
      .when(vo.status === 3, (w) => {
        w.isNotNull(col(O.ALIAS, O.COL_REFUND_TIME))
          .gte(col(O.ALIAS, O.COL_REFUND_AMOUNT), vo.minRefundAmount);
      })
      .rawWhen(vo.onlyPartialShipped, `${col(O.ALIAS, O.COL_SHIPPED_NUM)} < ${col(O.ALIAS, O.COL_NUM)}`)
      .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime)
      .keyword([col(O.ALIAS, O.COL_ORDER_NO), col(C.ALIAS, C.COL_NAME)], vo.keyword, true);

    // Step 3: 优先级动态排序（传参置顶 + 其余默认项顺延）
    QueryHelper.applyPrioritySort(qb, vo, O.DEFAULT_SORTS, {
      customerName: col(C.ALIAS, C.COL_NAME),
      shopName: col(S.ALIAS, S.COL_SHOP_NAME),
    });

    // Step 4: 平铺投影分页
    return QueryHelper.paginateRaw<OrderRepositoryVo>(qb, vo);
  }
}
```
