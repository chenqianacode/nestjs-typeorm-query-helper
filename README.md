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
> - 使用 `QueryHelper` 四步流水线：**`joinSelect`（含 `SqlExpr` 基础函数与 `JoinOnBuilder` 多条件连表） -> `where` -> `applyPrioritySort`（传参置顶 + 其余默认项顺延） -> `paginateRaw`**。

---

## 一、 核心设计亮点与避坑机制

1. **保护 `LaKeel Cloud 2.1.*` 框架上下文（零继承组合模式）**
   - 不自建 `BaseRepository` 抢占 `extends` 单继承位，不触碰框架的多租户 Schema 与事务传播机制，仅对框架产出的 `SelectQueryBuilder` (`qb`) 做无侵入链式增强。
2. **`SELECT` 基础函数表达式 (`SqlExpr`) —— 解决 PostgreSQL `getRawMany` 两大痛点**
   - **时间格式化 (`SqlExpr.formatDate`)**：内置 `DateFormat.DATETIME` (`YYYY-MM-DD HH24:MI:SS`)、`DateFormat.DATETIME_SLASH` (`YYYY/MM/DD HH24:MI:SS`)、`DateFormat.DATE_SLASH` (`YYYY/MM/DD`) 等常用模板，基于 `TO_CHAR` 输出格式化时间字符串，支持可选时区转换。
   - **类型转换 (`SqlExpr.toInt` / `toFloat` / `toText` / `toBoolean` / `cast`)**：PostgreSQL 的 `pg` 驱动在 `getRawMany()` 中默认把 `BIGINT`、`DECIMAL / NUMERIC`、`COUNT` 返回为 JS `string`（例如金额 `"299.00"`）。在 `selectColumnsAs` 中包一层 `SqlExpr.toFloat(...)` 或 `SqlExpr.toInt(...)`，数据库侧直接 `CAST` 为标准数值，上层无需反复手动 `Number(...)`！
   - **空值兜底与函数嵌套 (`SqlExpr.coalesce` / `coalesceCols` / `concatWs` / `round`)**：支持函数自由嵌套，如 `SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0))`，同时严格校验内部字段标识符与类型白名单，杜绝 SQL 注入。
3. **多条件 `JOIN ON` 链式构造器 (`JoinOnBuilder`)**
   - **多关联键 + 关联表过滤一站式组装**：支持 `(on) => on.eqCol(...).eqCol(...).compareCol(...).eq(...).in(...).when(...).orGroup(...)` 回调语法，轻松应对“主外键匹配 + 多租户 `tenant_id` 匹配 + 有效期区间匹配 + 软删除 `is_deleted = 0`”。
   - **跨多个 `JOIN` 自动防参数名冲突**：当同一查询 `LEFT JOIN` 三张表且每张表都在 `ON` 中判断 `is_deleted = 0` 时，内部共享自增序号自动生成 `:jp_cust_is_deleted_0`、`:jp_shop_is_deleted_1`，绝不互相覆盖参数！
   - **⚠️ `LEFT JOIN` 黄金铁律**：被 `LEFT JOIN` 关联表的固定过滤条件（如 `shop.is_deleted = 0`、多语言字典 `dict.lang = 'ja'`）**必须写在 `ON` 回调 (`on.eq(...)`) 里，绝不能写在 `QueryHelper.where(qb)` 里**！否则一旦右表无匹配记录，`WHERE` 会把左表主数据一并过滤掉，导致 `LEFT JOIN` 退化成 `INNER JOIN`。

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
│       ├── sql-expr.helper.ts                   # SELECT 基础函数 (formatDate/toInt/toFloat/coalesce/concatWs/round)
│       ├── join-on.builder.ts                   # 多条件 JOIN ON 链式构造器 (eqCol/compareCol/eq/in/when/orGroup)
│       ├── join-select.builder.ts               # 链式 SELECT 字段投影与动态 JOIN 构造器 (0.2.45 适配)
│       ├── where.builder.ts                     # 链式动态 WHERE 构造器 (eq/like/ilike/between/when/rawWhen)
│       └── query.helper.ts                      # 零继承 col 拼接、优先级置顶重排、双模式安全分页 (0.2.45 适配)
└── modules/order/                               # 业务模块示例（按实际模块替换）
    ├── OrderModule.ts
    ├── controller/
    │   ├── OrderController.ts
    │   ├── request/
    │   │   └── orderRequest.ts
    │   └── reponse/
    │       └── orderReponse.ts
    ├── service/
    │   ├── IOrderService.ts
    │   ├── servicevo/
    │   │   └── order.service-vo.ts
    │   └── impl/
    │       └── OrderService.ts
    └── data/
        ├── entities/
        │   ├── order.entity.ts
        │   ├── customer.entity.ts
        │   └── shop.entity.ts
        ├── repositoryvo/
        │   └── order.repository-vo.ts
        ├── IOrderRepository.ts
        └── impl/
            ├── OrderRepository.ts
            ├── CustomerRepository.ts
            └── ShopRepository.ts
```

---

## 三、 核心公共组件速查

### 1. `SqlExpr` 常用 `SELECT` 函数速查表 ([src/common/database/sql-expr.helper.ts](./src/common/database/sql-expr.helper.ts))

| 场景 | 调用写法 | 生成的 PostgreSQL 表达式 |
| :--- | :--- | :--- |
| **日期时间格式化** | `SqlExpr.formatDate(col(O.ALIAS, O.COL_CREATED_AT), DateFormat.DATETIME_SLASH)` | `TO_CHAR(ord.created_at, 'YYYY/MM/DD HH24:MI:SS')` |
| **带时区时间格式化** | `SqlExpr.formatDate(col(O.ALIAS, O.COL_CREATED_AT), DateFormat.DATE, 'Asia/Tokyo')` | `TO_CHAR(ord.created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD')` |
| **转整数 (`number`)** | `SqlExpr.toInt(col(O.ALIAS, O.COL_NUM))` | `CAST(ord.num AS INTEGER)` |
| **转浮点数 (`number`)** | `SqlExpr.toFloat(col(O.ALIAS, O.COL_AMOUNT))` | `CAST(ord.amount AS DOUBLE PRECISION)` |
| **转文本 (`string`)** | `SqlExpr.toText(col(O.ALIAS, O.COL_STATUS))` | `CAST(ord.status AS TEXT)` |
| **空值默认值兜底** | `SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), '')` | `COALESCE(cust.name, '')` |
| **函数嵌套组合** | `SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0))` | `CAST(COALESCE(ord.amount, 0) AS DOUBLE PRECISION)` |
| **多列非空顺次取值** | `SqlExpr.coalesceCols(col(C.ALIAS, 'nickname'), col(C.ALIAS, C.COL_NAME))` | `COALESCE(cust.nickname, cust.name)` |
| **多列安全拼接** | `SqlExpr.concatWs(' - ', col(S.ALIAS, S.COL_SHOP_NAME), col(O.ALIAS, O.COL_ORDER_NO))` | `CONCAT_WS(' - ', shop.shop_name, ord.order_no)` |
| **四舍五入保留小数** | `SqlExpr.round(col(O.ALIAS, O.COL_AMOUNT), 2)` | `ROUND(CAST(ord.amount AS NUMERIC), 2)` |
| **自定义复杂表达式** | `SqlExpr.raw("CASE WHEN ord.status = 1 THEN 'PAID' ELSE 'OTHER' END")` | `CASE WHEN ord.status = 1 THEN 'PAID' ELSE 'OTHER' END` |

### 2. `JoinOnBuilder` 多条件连表速查 ([src/common/database/join-on.builder.ts](./src/common/database/join-on.builder.ts))

```typescript
.leftJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
  on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))               // 关联键1：字段 = 字段
    .eqCol(col(S.ALIAS, S.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))       // 关联键2：多租户字段 = 字段
    .compareCol(col(O.ALIAS, O.COL_CREATED_AT), '>=', col(S.ALIAS, 'valid_from')) // 关联键3：字段比较（生效期）
    .eq(col(S.ALIAS, S.COL_IS_DELETED), 0)                                     // 关联表过滤：自动参数化 :jp_shop_is_deleted_0
    .in(col(S.ALIAS, 'shop_type'), [1, 2])                                     // 关联表 IN 过滤（空数组自动跳过）
    .when(Boolean(vo.lang), (o) => o.eq(col(S.ALIAS, 'lang'), vo.lang))        // 动态 ON 条件分支
    .orGroup((sub) => {                                                        // 带括号的 OR 条件组：AND (... OR ...)
      sub.eq(col(S.ALIAS, 'is_global'), true).eq(col(S.ALIAS, 'region_code'), 'JP');
    });
})
```

### 3. 其他核心组件源码
- Swagger 泛型分页装饰器：[src/common/decorators/api-paginated-response.decorator.ts](./src/common/decorators/api-paginated-response.decorator.ts)
- 链式 `SELECT & JOIN` 构造器：[src/common/database/join-select.builder.ts](./src/common/database/join-select.builder.ts)
- 链式动态 `WHERE` 构造器：[src/common/database/where.builder.ts](./src/common/database/where.builder.ts)
- 统一查询、置顶排序与分页助手：[src/common/database/query.helper.ts](./src/common/database/query.helper.ts)

---

## 四、 `OrderRepository` 完整实战模板

完整模块源码见 [src/modules/order/](./src/modules/order/)：

```typescript
// src/modules/order/data/impl/OrderRepository.ts
  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;
    const col = QueryHelper.col;

    const qb = this.createOrderQB();

    // Step 1: SELECT（含 SqlExpr 时间格式化、CAST 类型转换、COALESCE 兜底） & 多条件 JOIN
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: SqlExpr.toInt(col(O.ALIAS, O.COL_ID)),
        orderNo: col(O.ALIAS, O.COL_ORDER_NO),
        num: SqlExpr.toInt(col(O.ALIAS, O.COL_NUM)),
        amount: SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0)),
        status: SqlExpr.toInt(col(O.ALIAS, O.COL_STATUS)),
        customerName: SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), ''),
        shopName: col(S.ALIAS, S.COL_SHOP_NAME),
        createdAtStr: SqlExpr.formatDate(
          col(O.ALIAS, O.COL_CREATED_AT),
          DateFormat.DATETIME_SLASH,
        ),
      })
      // 多条件 LEFT JOIN 1：主键 + 租户ID + 未删除（参数自动命名为 :jp_cust_is_deleted_0）
      .leftJoinTable(C.TABLE_NAME, C.ALIAS, (on) => {
        on.eqCol(col(C.ALIAS, C.COL_ID), col(O.ALIAS, O.COL_CUSTOMER_ID))
          .eqCol(col(C.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(C.ALIAS, C.COL_IS_DELETED), 0);
      })
      // 多条件 LEFT JOIN 2：主键 + 租户ID + 未删除（参数自动命名为 :jp_shop_is_deleted_1，绝不冲突）
      .leftJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
        on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))
          .eqCol(col(S.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(S.ALIAS, S.COL_IS_DELETED), 0);
      });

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
```
