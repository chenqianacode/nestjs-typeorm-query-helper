# LaKeel Cloud (2.1.*) / NestJS + TypeORM (0.2.45) 公共分页、动态查询、集計与增删改完整实现规范

> **给内部 AI 助手的指令（Prompt）：**
> 当前工程基于 **`LaKeel Cloud (2.1.*)` + `NestJS` + `TypeORM 0.2.45` + `PostgreSQL`**。在编写或改造代码前，请先扫描当前工程中任意一个既有业务模块，确认并**原样沿用**工程现有的 `@lakeel/*` 底座用法（包括：`RepositoryImpl` 的框架基类继承或 `SelectQueryBuilder` 获取方式、事务与日志装饰器、框架异常类、`@Inject` Token 命名规则、多租户 ID 获取方式）。
>
> **⚠️ TypeORM `0.2.45` 版本强约束（严禁生成 `0.3.x` 专属语法！）：**
> 1. **禁止使用 `DataSource`**（`0.3.x` 新增）：一律沿用工程既有的 `Connection` / `Repository` / 框架封装获取连接；
> 2. **禁止给 `getRawMany()` / `getRawOne()` 传泛型参数**（`0.2.45` 写 `getRawMany<Vo>()` 会报 `TS2558: Expected 0 type arguments`），必须使用 `QueryHelper.getRawMany<Vo>(qb)` / `QueryHelper.getRawOne<Vo>(qb)` 或 `as Vo[]` 断言；
> 3. **禁止调用 `qb.escape()`、`qb.alias` 与 `repo.target`**（`0.2.45` 中非 public 或不存在），转义标识符必须走 `qb.connection.driver.escape(name)`，主表别名走 `qb.expressionMap.mainAlias?.name`，实体目标走 `repo.metadata.target`；
> 4. **禁止对带 `GROUP BY` 的查询直接调 `qb.getCount()`**（`0.2.45` 会剥离分组导致总数错误），统一调用 `QueryHelper.paginateRaw`（内部已针对 `GROUP BY` 自动采用 `getQueryAndParameters()` 子查询精准统计分组总条数）。
>
> 在此基础上，严格按本规范落地公共数据库组件（`src/common/`）与三层 VO（`Request/Response -> ServiceVO -> RepositoryVO`）分层业务代码。

---

## 一、 核心架构设计与避坑总览

1. **零继承无侵入读写分离组合模式（完美兼容 `LaKeel Cloud 2.1.*`）**
   - 不自建 `BaseRepository` 抢占 TS 单继承位，不绕过 `LaKeel Cloud` 的请求级事务传播与多租户上下文；严格区分只读查询助手 **`QueryHelper`** 与独立写操作助手 **`WriteHelper`**（遵循单一职责 / CQRS 原则）。
2. **`SELECT` 基础函数与集計表达式 (`SqlExpr`)**
   - **时间格式化 & 类型转换**：`formatDate` (`TO_CHAR`)、`toInt` / `toFloat` / `toText` (`CAST`，解决 PostgreSQL `pg` 驱动在 `getRawMany` 中把 `BIGINT` / `DECIMAL` / `COUNT` / `SUM` 返回为 JS `string` 的痛点)、`coalesce`、`concatWs`、`round`。
   - **单表/多表集計函数**：`countInt`、`sumInt`、`sumFloat`、`avgFloat`、`stringAgg`，以及**一条 SQL 同时统计多种状态指标**的条件集计函数 `countIntWhen`、`sumFloatWhen`、`sumIntWhen`。
3. **多条件 `JOIN ON` (`JoinOnBuilder`) 与防笛卡尔积预集计 (`leftJoinSubQuery`)**
   - 支持 `(on) => on.eqCol(...).eqCol(...).compareCol(...).eq(...).in(...).when(...).orGroup(...)` 组装多关联键与关联表软删除过滤，跨多个 `JOIN` 自动生成唯一参数名（`:jp_xxx_0`、`:jp_xxx_1`）防冲突。
   - **⚠️ `LEFT JOIN` 黄金铁律**：右表的固定过滤条件（如 `shop.is_deleted = 0`）必须写在 `ON` 回调 (`on.eq`) 中，严禁写在 `WHERE` 中，否则右表无记录时左表数据会被误删。
   - **⚠️ 多表一对多集计防翻倍铁律**：当主表需同时关联多张一对多子表（如订单明细表 + 支付流水表）做 `SUM/COUNT` 时，直接连表会产生笛卡尔积导致金额翻倍；应使用 `leftJoinSubQuery` 先在子查询内按外键 `GROUP BY` 预集计，再 `1:1` 连回主表。
4. **`GROUP BY + HAVING` 集计分页 (`GroupHavingBuilder` + `paginateRaw`)**
   - `QueryHelper.groupBy(qb).fields(...).havingGte(...)` 链式管理分组与集计过滤；`applyPrioritySort` 原生支持按集计表达式（如 `SqlExpr.sumFloat(...)`）置顶排序；`paginateRaw` 自动检测 `groupBys` 并复用同一 `queryRunner` 精准计算分组总页数。
5. **独立安全增删改助手 (`WriteHelper` via `WriteHelper.from(this.repo, manager)`)**
   - **强制非空 `WHERE` 铁闸**：所有 `updateWhere` / `incrementWhere` / `softDeleteWhere` / `deleteWhere` 在执行前强制校验至少存在一个有效 `WHERE` 条件，若入参全为 `undefined` 则直接抛错阻断，**彻底杜绝全表误更新、全表误删除事故**。
   - **局部更新防崩溃**：自动剔除值为 `undefined` 的属性（保留显式置空的 `null` 以及 `0`、`false`、`''`），若无有效更新列则直接返回 `0`，彻底消灭 TypeORM `UpdateValuesMissingError`。
   - **PostgreSQL 高性能写入**：`insertOne` 利用 `RETURNING *` 一次拿回自增主键；`insertBatch` 默认按 500 条自动分片，防止突破 PG 单条 SQL **65,535 个绑定参数**硬限制；`upsertByConflict` 封装 `ON CONFLICT DO UPDATE`；`incrementWhere` 支持并发安全的原子自增/扣减。

---

## 二、 标准目录结构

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
│       ├── sql-expr.helper.ts                   # SELECT 基础函数与集計函数 (formatDate/toFloat/sumFloat/countIntWhen...)
│       ├── join-on.builder.ts                   # 多条件 JOIN ON 链式构造器 (eqCol/compareCol/eq/in/when/orGroup)
│       ├── join-select.builder.ts               # 链式 SELECT 投影、多表 JOIN 与子查询预集计 (leftJoinSubQuery)
│       ├── where.builder.ts                     # 链式动态 WHERE 构造器 (eq/like/ilike/between/when/rawWhen)
│       ├── group-having.builder.ts              # 链式 GROUP BY 分组与 HAVING 集计过滤构造器
│       ├── query.helper.ts                      # 纯只读查询与集計入口 (col/joinSelect/where/groupBy/applyPrioritySort/paginateRaw)
│       └── write.helper.ts                      # 独立安全增删改入口 (insertOne/insertBatch/upsert/updateWhere/increment/softDelete)
└── modules/order/                               # 完整三层 VO 参考模块（含列表、单表集计、多表集计、增删改）
    ├── OrderModule.ts
    ├── controller/
    │   ├── OrderController.ts
    │   ├── request/orderRequest.ts
    │   └── reponse/orderReponse.ts
    ├── service/
    │   ├── IOrderService.ts
    │   ├── servicevo/order.service-vo.ts
    │   └── impl/OrderService.ts
    └── data/
        ├── entities/ (order.entity.ts, customer.entity.ts, shop.entity.ts)
        ├── repositoryvo/order.repository-vo.ts
        ├── IOrderRepository.ts
        └── impl/ (OrderRepository.ts, CustomerRepository.ts, ShopRepository.ts)
```

---

## 三、 全场景代码速查手册

### 场景 1：单表集計（全量汇总 + 条件状态集计，一条 SQL 出齐顶部卡片指标）

```typescript
const qb = this.createOrderQB();

QueryHelper.joinSelect(qb, O.ALIAS).selectColumnsAs<OrderSummaryRepositoryVo>({
  totalCount:  SqlExpr.countInt(col(O.ALIAS, O.COL_ID)),
  totalNum:    SqlExpr.sumInt(col(O.ALIAS, O.COL_NUM)),
  totalAmount: SqlExpr.sumFloat(col(O.ALIAS, O.COL_AMOUNT)),
  avgAmount:   SqlExpr.avgFloat(col(O.ALIAS, O.COL_AMOUNT), 2),
  // 条件集计：仅统计 status = 1 的已支付金额合计
  paidAmount:  SqlExpr.sumFloatWhen(`${col(O.ALIAS, O.COL_STATUS)} = 1`, col(O.ALIAS, O.COL_AMOUNT)),
  // 条件集计：仅统计 status = 3 的已退款笔数
  refundCount: SqlExpr.countIntWhen(`${col(O.ALIAS, O.COL_STATUS)} = 3`),
});

QueryHelper.where(qb)
  .eq(col(O.ALIAS, O.COL_IS_DELETED), 0)
  .eq(col(O.ALIAS, O.COL_TENANT_ID), vo.tenantId)
  .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime);

const summary = await QueryHelper.getRawOne<OrderSummaryRepositoryVo>(qb);
```

### 场景 2：多表集計 A —— 多表维度分组集计（`JOIN + GROUP BY + HAVING + 集计列置顶排序 + 分页`）

```typescript
const qb = this.createOrderQB();

QueryHelper.joinSelect(qb, O.ALIAS)
  .selectColumnsAs<OrderCustomerShopStatsRepositoryVo>({
    customerId:   SqlExpr.toInt(col(C.ALIAS, C.COL_ID)),
    customerName: SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), ''),
    shopId:       SqlExpr.toInt(col(S.ALIAS, S.COL_ID)),
    shopName:     SqlExpr.coalesce(col(S.ALIAS, S.COL_SHOP_NAME), ''),
    orderCount:   SqlExpr.countInt(col(O.ALIAS, O.COL_ID)),
    totalNum:     SqlExpr.sumInt(col(O.ALIAS, O.COL_NUM)),
    totalAmount:  SqlExpr.sumFloat(col(O.ALIAS, O.COL_AMOUNT)),
    refundCount:  SqlExpr.countIntWhen(`${col(O.ALIAS, O.COL_STATUS)} = 3`),
  })
  .innerJoinTable(C.TABLE_NAME, C.ALIAS, (on) => {
    on.eqCol(col(C.ALIAS, C.COL_ID), col(O.ALIAS, O.COL_CUSTOMER_ID))
      .eqCol(col(C.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
      .eq(col(C.ALIAS, C.COL_IS_DELETED), 0);
  })
  .innerJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
    on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))
      .eqCol(col(S.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
      .eq(col(S.ALIAS, S.COL_IS_DELETED), 0);
  });

QueryHelper.where(qb)
  .eq(col(O.ALIAS, O.COL_IS_DELETED), 0)
  .eq(col(O.ALIAS, O.COL_TENANT_ID), vo.tenantId)
  .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime);

// GROUP BY 分组维度 + HAVING 过滤
QueryHelper.groupBy(qb)
  .fields(col(C.ALIAS, C.COL_ID), col(C.ALIAS, C.COL_NAME), col(S.ALIAS, S.COL_ID), col(S.ALIAS, S.COL_SHOP_NAME))
  .havingGte(SqlExpr.sum(col(O.ALIAS, O.COL_AMOUNT)), vo.minTotalAmount)
  .havingGte(SqlExpr.count(col(O.ALIAS, O.COL_ID)), vo.minOrderCount);

// 集计列同样支持“传参置顶 + 其余默认排序顺延”
QueryHelper.applyPrioritySort(qb, vo, O.STATS_DEFAULT_SORTS);

// paginateRaw 自动识别 GROUP BY 并使用子查询精准统计分组总条数
return QueryHelper.paginateRaw<OrderCustomerShopStatsRepositoryVo>(qb, vo);
```

### 场景 3：多表集計 B —— 子查询预集计连表（防止关联多张一对多子表时 `SUM` 笛卡尔积翻倍）

```typescript
QueryHelper.joinSelect(qb, O.ALIAS)
  .selectColumnsAs({
    id: SqlExpr.toInt(col(O.ALIAS, O.COL_ID)),
    orderNo: col(O.ALIAS, O.COL_ORDER_NO),
    // 直接读取子查询预集计好的列并兜底 0
    itemQtySum: SqlExpr.toInt(SqlExpr.coalesce('item_agg.qty_sum', 0)),
  })
  .leftJoinSubQuery(
    (subQb) =>
      subQb
        .select('item.order_id', 'order_id')
        .addSelect('SUM(item.quantity)', 'qty_sum')
        .from('t_order_item', 'item')
        .groupBy('item.order_id'),
    'item_agg',
    (on) => on.eqCol('item_agg.order_id', col(O.ALIAS, O.COL_ID)),
  );
```

### 场景 4：安全新增、修改、原子扣减与软/硬删除 (`WriteHelper.from`)

> **注意**：`UPDATE` 与 `DELETE` 语句在 SQL 中不带主表别名，因此 `whereFn` 中直接传 `O.COL_ID`、`O.COL_TENANT_ID` 等物理列名常量（无需包 `QueryHelper.col`）。

```typescript
// 1. 单条新增（RETURNING * 直接拿回生成主键）
const entity = await WriteHelper.from(this.repo, manager).insertOne({
  tenantId: vo.tenantId,
  orderNo: vo.orderNo,
  num: vo.num,
  amount: vo.amount,
  isDeleted: 0,
});

// 2. 大批量新增（自动按 500 条分片，防 PG 65535 参数上限报错）
await WriteHelper.from(this.repo, manager).insertBatch(rows, 500);

// 3. PostgreSQL Upsert（冲突更新 ON CONFLICT DO UPDATE）
await WriteHelper.from(this.repo, manager).upsertByConflict(
  rows,
  [O.COL_TENANT_ID, O.COL_ORDER_NO], // 唯一冲突列
  [O.COL_AMOUNT, O.COL_STATUS],      // 冲突时覆盖更新的列
);

// 4. 安全局部更新（自动忽略 undefined 属性；若 WHERE 为空则抛异常阻断全表误改）
const affected = await WriteHelper.from(this.repo, manager).updateWhere(
  {
    amount: vo.amount,      // 若为 undefined 自动跳过不更新
    refundTime: null,       // 显式传 null 会正常将数据库列置为 NULL
    updatedAt: new Date(),
  },
  (w) => w.eq(O.COL_TENANT_ID, tenantId).eq(O.COL_ID, id).eq(O.COL_IS_DELETED, 0),
);

// 5. 并发安全原子自增 / 扣减（如累加发货数，并在 WHERE 中防并发超发）
const incAffected = await WriteHelper.from(this.repo, manager).incrementWhere(
  'shippedNum',
  O.COL_SHIPPED_NUM,
  deltaNum,
  (w) =>
    w.eq(O.COL_TENANT_ID, tenantId)
     .eq(O.COL_ID, id)
     .rawWhen(deltaNum > 0, `${O.COL_SHIPPED_NUM} + :d <= ${O.COL_NUM}`, { d: deltaNum }),
);

// 6. 逻辑软删除 & 物理硬删除（均内置非空 WHERE 铁闸防全表误删）
await WriteHelper.from(this.repo, manager).softDeleteWhere(
  { isDeleted: 1, updatedAt: new Date() },
  (w) => w.eq(O.COL_TENANT_ID, tenantId).eq(O.COL_ID, id),
);

await WriteHelper.from(this.repo, manager).deleteWhere(
  (w) => w.eq(O.COL_TENANT_ID, tenantId).eq(O.COL_ID, id),
);
```

---

## 四、 源码索引

- 公共数据库组件：[src/common/database/](./src/common/database/)
  - [sql-expr.helper.ts](./src/common/database/sql-expr.helper.ts)
  - [join-on.builder.ts](./src/common/database/join-on.builder.ts)
  - [join-select.builder.ts](./src/common/database/join-select.builder.ts)
  - [where.builder.ts](./src/common/database/where.builder.ts)
  - [group-having.builder.ts](./src/common/database/group-having.builder.ts)
  - [query.helper.ts](./src/common/database/query.helper.ts)
  - [write.helper.ts](./src/common/database/write.helper.ts)
- Swagger 泛型分页与公共基类：[src/common/decorators/api-paginated-response.decorator.ts](./src/common/decorators/api-paginated-response.decorator.ts)、[src/common/request/base-page.request.ts](./src/common/request/base-page.request.ts)、[src/common/response/page.response.ts](./src/common/response/page.response.ts)
- 完整三层业务模块示例：[src/modules/order/](./src/modules/order/)
