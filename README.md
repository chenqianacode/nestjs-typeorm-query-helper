# LaKeel Cloud (2.1.*) / NestJS 8 + TypeORM (0.2.45) 公共分页、动态查询、集計与安全增删改规范

> **工程定位与技术栈约束：**
> 当前工程面向 **`LaKeel Cloud (2.1.*)` + `NestJS 8` + `TypeORM 0.2.45` + `PostgreSQL`**，采用内聚单包结构与语义化分层模型设计。
>
> **⚠️ TypeORM `0.2.45` 版本强约束（严禁使用 `0.3.x` 专属 API）：**
> 1. **禁止使用 `DataSource`**：一律沿用 `Connection` / `Repository` / `EntityManager`；
> 2. **禁止给 `getRawMany()` / `getRawOne()` 传泛型参数**：统一调用 `QueryHelper.getRawMany<T>(qb)` / `QueryHelper.getRawOne<T>(qb)`；
> 3. **禁止调用 `qb.escape()`、`qb.alias` 与 `repo.target`**：转义标识符统一走 `qb.connection.driver.escape(name)`，实体目标统一走 `repo.metadata.target`；
> 4. **禁止对带 `GROUP BY` / `DISTINCT` 的查询直接调 `qb.getCount()`**：统一调用 `QueryHelper.paginateRaw`（自动精简子查询计数并在空结果时短路跳过数据查询）。

---

## 一、 核心架构与安全机制

1. **表/列元数据单一事实来源与双引号转义（`defineTable`）**
   - 通过 `defineTable('t_order', { ... })` 一次性定义物理表名与列名，同时供 Entity `@Column({ name })`、`QueryHelper`（`OrderTable.as()` 自动输出 `"alias"."column"` 双引号安全转义引用，彻底防止驼峰别名大小写折叠与保留字冲突）以及 `WriteHelper` 共用。
2. **统一条件基类（`BaseConditionBuilder`）与 `QueryBuilder` 级参数防冲突**
   - `WhereBuilder`、`JoinOnBuilder`、`HavingBuilder` 统一继承自 `BaseConditionBuilder`，共享完整的比较方法集（`eq/ne/gt/gte/lt/lte/between/in/notIn/isNull/isNotNull/when/rawWhen`），并对 `rawWhen` 与 `anyOf` 自动补齐圆括号保护，杜绝 `OR` 优先级污染；
   - 参数计数器通过 `WeakMap` 绑定在 `QueryBuilder` 实例上，多次调用 `where(qb)`、`select(qb).selectColumnsAs(...)`、`groupBy(qb).fields(...)` 均可安全叠加而不互相覆盖；同时在读写双模式下统一拦截 `NaN / Infinity`。
3. **写操作多租户与严格非空 `WHERE` 双重铁闸（`WriteHelper`）**
   - `updateWhere / incrementWhere / deleteWhere` 强制开启 `strict = true`（任何 `WHERE` 条件传入 `undefined / null / '' / NaN` 立即抛错阻断）；
   - 对含 `tenant_id` 列的多租户表，默认**强制校验 `WHERE` 中必须绑定 `tenant_id` 条件**，即使传入了 `is_deleted = 0` 等常量条件也绝不会退化为跨租户全表误改误删；
   - `insertBatch` 与 `upsertByConflict` 在跨多分片且未传入外层事务 `manager` 时**自动开启事务包裹**，且 `upsertByConflict` 自动将 `@UpdateDateColumn`（`updated_at`）纳入冲突更新列。
4. **解耦白名单排序与确定性兜底排序（`QueryHelper.applySort`）**
   - 将“允许前端排序的字段白名单（`allowed`）”与“默认/同值确定性兜底排序（`defaultSorts`，如 `[created_at DESC, id DESC]`）”解耦，避免多列全排导致索引失效，并通过唯一主键兜底彻底消除同时间翻页重行或漏行。
5. **语义化各层模型命名（告别机械的 `*ServiceVo` / `*RepositoryVo`）**
   - **Controller 层**：`*Request` / `*Response`（配合 `@ToQueryNumber`、`@IsOptionalNonNull`、`@IsOptionalNullable` 与 `Response.from()` 显式白名单映射）；
   - **业务与数据访问契约**：按真实职责命名为 `*Filter` / `*Query`（查询筛选条件）、`*ListItem` / `*Summary` / `*OrderStats`（只读投影模型）、`CreateOrderCommand` / `UpdateOrderCommand` / `ShipOrderCommand`（业务写命令）、`NewOrderRecord` / `OrderUpdatePatch`（持久化记录与局部更新补丁）。

---

## 二、 目录结构

```text
nestjs-typeorm-query-helper/
├── MIGRATION_PROMPT.md                          # 存量项目零破坏平滑迁移 AI 提示词与分场景指令
├── package.json                                 # 单包工程配置（build / typecheck / test / start）
├── tsconfig.json                                # 严格 TS 类型检查与测试编译配置（noImplicitAny: true）
├── tsconfig.build.json                          # 生产构建配置（自动排除 __tests__）
└── src/
    ├── main.ts                                  # 应用启动入口（ValidationPipe transform + whitelist）
    ├── AppModule.ts
    ├── index.ts
    ├── common/
    │   ├── constants/                           # COMMON_DB_COLUMNS / PAGINATION_DEFAULT
    │   ├── enums/                               # DeleteFlag / SortType
    │   ├── decorators/                          # @ApiPaginatedResponse, @TenantId, @ToQueryNumber 等
    │   ├── request/BasePageRequest.ts           # PageQuery & BasePageRequest
    │   ├── response/PageResponse.ts             # PageResult<T> & PageResponse<T>
    │   └── database/
    │       ├── table.ts                         # defineTable 表/列元数据与双引号安全转义
    │       ├── ConditionCore.ts                 # ConditionCore 与 BaseConditionBuilder 公共基类
    │       ├── SqlExprHelper.ts                 # SqlExpr（NUMERIC 精确金额集计、日期格式化、类型转换）
    │       ├── JoinOnBuilder.ts                 # 多条件 JOIN ON 构造器
    │       ├── JoinSelectBuilder.ts             # SELECT 可叠加投影、多表 JOIN 与预集计子查询
    │       ├── WhereBuilder.ts                  # 动态 WHERE（支持 keyword / anyOf 分组 / 严格写模式）
    │       ├── HavingBuilder.ts                 # GROUP BY 与 HAVING 构造器
    │       ├── QueryHelper.ts                   # 只读查询、白名单+兜底排序与直接产出 PageResult 的分页入口
    │       ├── WriteHelper.ts                   # 安全分片事务写入、多租户严格条件更新/原子自增/删除
    │       ├── BaseRepository.ts                # 轻量 Repository 基类（createQB / write）
    │       └── __tests__/database-helper.spec.ts# 基于真实 TypeORM 0.2.45 PostgresDriver 的完整测试套件
    └── order/                                   # 订单领域模块（保留 LaKeel Cloud I*Service/I*Repository DI 规范）
        ├── enums/OrderEnum.ts                   # OrderStatus
        ├── entity/                              # OrderEntity(OrderTable), CustomerEntity, ShopEntity
        ├── model/OrderModel.ts                  # 语义化领域查询、读模型、命令与持久化补丁定义
        ├── controller/                          # OrderController + request/ + response/
        ├── service/                             # IOrderService + impl/OrderService
        ├── data/                                # IOrderRepository + impl/OrderRepository
        └── di/OrderModule.ts
```

---

## 三、 核心用法速查

### 1. 单表集計（精确 `NUMERIC` 金额汇总 + 条件状态集计）

```typescript
const ORD = OrderTable.as();
const qb = this.createQB();

QueryHelper.select(qb).selectColumnsAs<OrderSummary>({
  totalCount:  SqlExpr.countInt(ORD.ID),
  totalNum:    SqlExpr.sumInt(ORD.NUM),
  totalAmount: SqlExpr.sumMoney(ORD.AMOUNT),
  avgAmount:   SqlExpr.avgMoney(ORD.AMOUNT, 2),
  paidAmount:  SqlExpr.sumMoneyEq(ORD.STATUS, OrderStatus.PAID, ORD.AMOUNT),
  refundCount: SqlExpr.countIntEq(ORD.STATUS, OrderStatus.REFUNDED),
});

QueryHelper.where(qb)
  .eq(ORD.IS_DELETED, DeleteFlag.NOT_DELETED)
  .eq(ORD.TENANT_ID, filter.tenantId)
  .between(ORD.CREATED_AT, filter.startTime, filter.endTime);

const summary = await QueryHelper.getRawOne<OrderSummary>(qb);
```

### 2. 多表分组集計（`JOIN + GROUP BY + HAVING + 白名单排序 + 分页`）

```typescript
const ORD = OrderTable.as();
const CUST = CustomerTable.as();
const SHOP = ShopTable.as();
const qb = this.createQB();

QueryHelper.select(qb)
  .selectColumnsAs<CustomerShopOrderStats>({
    customerId:   SqlExpr.toInt(CUST.ID),
    customerName: SqlExpr.coalesce(CUST.NAME, ''),
    shopId:       SqlExpr.toInt(SHOP.ID),
    shopName:     SqlExpr.coalesce(SHOP.SHOP_NAME, ''),
    orderCount:   SqlExpr.countInt(ORD.ID),
    totalNum:     SqlExpr.sumInt(ORD.NUM),
    totalAmount:  SqlExpr.sumMoney(ORD.AMOUNT),
    refundCount:  SqlExpr.countIntEq(ORD.STATUS, OrderStatus.REFUNDED),
  })
  .innerJoinTable(CUST, (on) =>
    on.eqCol(CUST.ID, ORD.CUSTOMER_ID)
      .eqCol(CUST.TENANT_ID, ORD.TENANT_ID)
      .eq(CUST.IS_DELETED, DeleteFlag.NOT_DELETED),
  )
  .innerJoinTable(SHOP, (on) =>
    on.eqCol(SHOP.ID, ORD.SHOP_ID)
      .eqCol(SHOP.TENANT_ID, ORD.TENANT_ID)
      .eq(SHOP.IS_DELETED, DeleteFlag.NOT_DELETED),
  );

QueryHelper.where(qb)
  .eq(ORD.IS_DELETED, DeleteFlag.NOT_DELETED)
  .eq(ORD.TENANT_ID, query.tenantId)
  .between(ORD.CREATED_AT, query.startTime, query.endTime);

QueryHelper.groupBy(qb)
  .fields(CUST.ID, CUST.NAME, SHOP.ID, SHOP.SHOP_NAME)
  .gte(SqlExpr.sum(ORD.AMOUNT), query.minTotalAmount)
  .gte(SqlExpr.count(ORD.ID), query.minOrderCount);

QueryHelper.applySort(qb, query, OrderRepository.STATS_SORT_CONFIG);
return QueryHelper.paginateRaw<CustomerShopOrderStats>(qb, query);
```

### 3. 安全新增、分片事务 Upsert、多租户严格更新与原子自增（`this.write(manager)`）

```typescript
const C = OrderTable.cols;

// 1. 单条新增并安全提取整型主键
const id = await this.write(manager).insertOneAndGetId({
  tenantId: record.tenantId,
  orderNo: record.orderNo,
  num: record.num,
  amount: record.amount.toFixed(2),
});

// 2. 分片批量新增 / 分片冲突 Upsert（跨多片自动开启事务，且自动刷新 updated_at）
await this.write(manager).insertBatch(rows);
await this.write(manager).upsertByConflict(
  rows,
  [C.TENANT_ID, C.ORDER_NO],
  [C.AMOUNT, C.STATUS],
);

// 3. 多租户严格条件局部更新（自动忽略 undefined；漏传 tenantId 或 id 为空立即抛错阻断）
await this.write(manager).updateWhere(
  { amount: patch.amount !== undefined ? patch.amount.toFixed(2) : undefined },
  (w) => w.eq(C.TENANT_ID, tenantId).eq(C.ID, id).eq(C.IS_DELETED, DeleteFlag.NOT_DELETED),
);

// 4. 并发安全原子累加（数据库级防超发）
await this.write(manager).incrementWhere('shippedNum', deltaNum, (w) =>
  w.eq(C.TENANT_ID, tenantId)
   .eq(C.ID, id)
   .rawWhen(deltaNum > 0, `"${C.SHIPPED_NUM}" + :d <= "${C.NUM}"`, { d: deltaNum }),
);
```

---

## 四、 构建与测试

```bash
npm run typecheck
npm run build
npm test
```

---

## 五、 存量项目平滑迁移（AI 提示词）

如需在不破坏既有接口契约、数据库映射、Repository 继承链与多租户/事务体系的前提下，将本工程架构以**增量并行、可随时回滚**的方式逐步引入存量 NestJS + TypeORM 项目，请直接复制使用：

- [MIGRATION_PROMPT.md](./MIGRATION_PROMPT.md)：包含可直接粘贴给 AI 编程助手的**零破坏平滑迁移完整提示词**（内置 `Phase 0 只读体检门禁 -> Phase 1 无侵入接入底座 -> Phase 2 单点只读试点 -> Phase 3 渐进推广`、避坑对照表及分场景快捷追加指令）。

