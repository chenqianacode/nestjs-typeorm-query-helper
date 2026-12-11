# 存量项目平滑迁移提示词（零破坏 / 渐进式接入指南）

本文档提供一份可直接复制给 AI 编程助手（Cursor / Claude Code / Windsurf / Antigravity / Copilot 等）的**工程级平滑迁移提示词**，用于将本仓库的 `QueryHelper`、`WriteHelper`、`defineTable`、`SqlExpr` 及分层规范，以**增量并行、零破坏、可随时回滚**的方式安全引入你现有的 NestJS + TypeORM 项目（含 `LaKeel Cloud 2.1.*` / `NestJS 8` + `TypeORM 0.2.45` + `PostgreSQL` 存量工程）。

---

## 使用前说明

1. **提供参考源码**：将本仓库中的 `src/common/`（及可选参考模块 `src/order/`）以以下任意一种方式提供给 AI：
   - 方式 A：直接让 AI 读取本仓库本地路径或 GitHub 仓库 `https://github.com/chenqianacode/nestjs-typeorm-query-helper`；
   - 方式 B：先将本仓库 `src/common/` 复制到临时参考目录，再贴入下方提示词。
2. **填写上下文参数**：复制下方「完整迁移提示词」后，只需填写开头 `【本次迁移上下文】` 中的 3~5 项即可发送。
3. **坚持分阶段确认**：提示词已内置 **Phase 0 门禁**——AI 会先只读扫描你的存量项目并输出《兼容性评估与迁移计划表》，**确认无误后再动手改代码**。

---

## 完整迁移提示词（直接复制以下全部内容）

````markdown
你现在是一名资深 NestJS + TypeORM + PostgreSQL 架构师与存量系统重构专家。
我需要将参考架构 `nestjs-typeorm-query-helper`（`defineTable` + `QueryHelper` + `WriteHelper` + `SqlExpr` + 语义化模型与安全 DTO 校验）**平滑、渐进地迁移并接入到当前存量项目中**。

### 【本次迁移上下文】（使用前按需填写）
- **参考仓库/模板路径**：`https://github.com/chenqianacode/nestjs-typeorm-query-helper`（或本地路径：`<填写路径>`）
- **当前存量项目目标目录**：`<例如：./ 或 ./apps/api>`
- **本次迁移范围**：`<例如：Phase 0 体检 + Phase 1 仅接入公共底座 / 仅迁移 xxx 模块的列表查询 / 新建 yyy 模块>`
- **公共组件目标存放路径**：`<例如：src/common/database（若原项目已有同名目录，请先协商隔离路径）>`
- **特殊约束（选填）**：`<例如：保留现有分页响应格式 { code, data: { list, totalCount } } / 物理软删除列为 del_flg>`

---

## 一、 不可逾越的安全铁律（Zero Breaking Changes）

你在整个迁移过程中必须严格遵守以下 7 条底线，**任何一条存在冲突时必须立即暂停并向我确认，严禁擅自决策**：

1. **增量并行，严禁大爆炸式重写（Strangler Fig 模式）**
   - 新旧架构必须长期和平共存。禁止一次性全量改写存量模块，禁止顺手“重构”本次范围之外的任何文件。
   - 优先保证“存量代码一行不改也能正常编译运行”，再按阶段、按单点接口逐步接入。

2. **对外 API 契约 100% 兼容**
   - 严禁擅自修改既有接口的 HTTP Method、URL 路由、Query/Body 参数名、HTTP 状态码、错误码与响应 JSON 结构。
   - 若存量项目的分页入参/出参字段名（如 `pageNo`/`limit`/`list`/`totalCount` 或统一响应壳 `{ code, data, message }`）与模板中的 `PageQuery` / `PageResponse`（`page`/`pageSize`/`items`/`total`）不一致，**必须保留原项目对外契约**，通过轻量适配器（Adapter / 映射函数）在内部桥接，严禁强改前端契约。
   - 特别注意字段值类型兼容：若原接口对 `DECIMAL` / `BIGINT` 字段原本返回 `string` 且前端强依赖 `string`，切勿擅自用 `SqlExpr.toMoney` / `SqlExpr.toInt` 改成 `number`（除非我明确确认）。
   - 严禁在 `main.ts` 中擅自开启或修改全局 `ValidationPipe` 的 `whitelist: true`、`forbidNonWhitelisted: true`、`transform: true` 等可能影响存量接口的全局行为。

3. **数据库 Schema 与实体映射零破坏**
   - 严禁修改数据库 DDL、物理表名、物理列名、索引、外键、字段可空性或已有 Entity 属性名。
   - 引入 `defineTable(...)` 时，必须**100% 严格照抄当前项目真实数据库/Entity 中的物理表名与物理列名**，作为只读元数据声明使用，绝不能为了迎合模板去改数据库列。

4. **不抢占单继承位，优先采用无侵入组合模式**
   - 检查存量项目的 Repository 是否已继承框架基类（如 `LaKeel Cloud` 底座基类、TypeORM `Repository` 或自定义 `AbstractRepository`）或依赖特定 DI Token（`I*Service` / `I*Repository`）、请求级事务上下文（CLS / AsyncLocalStorage / 拦截器）。
   - **若存在继承链冲突，严禁强行修改既有 Repository 改为 `extends BaseRepository`**！应直接使用组合模式：
     - 读查询：直接调用 `QueryHelper.select(qb)` / `QueryHelper.where(qb)` / `QueryHelper.groupBy(qb)` / `QueryHelper.applySort(...)` / `QueryHelper.paginateRaw(...)`；
     - 写操作：直接实例化 `new WriteHelper(this.repo, manager)`（透传原项目既有事务 `EntityManager`）。
   - 仅在无继承冲突的新模块或明确确认后的 Repository 中按需继承 `BaseRepository`。

5. **严格遵守 TypeORM 0.2.45 版本红线（若原项目为 0.2.x）**
   - 严禁引入 TypeORM `0.3.x` 专属 API，严禁擅自升级 `package.json` 中的 NestJS / TypeORM / TypeScript 依赖版本：
     - 禁止使用 `DataSource`，一律沿用 `Connection` / `Repository` / `EntityManager`；
     - 禁止给 `qb.getRawMany()` / `qb.getRawOne()` 传泛型参数，统一使用 `QueryHelper.getRawMany<T>(qb)` / `QueryHelper.getRawOne<T>(qb)`；
     - 禁止调用 `qb.escape()`、`qb.alias`、`repo.target`，统一使用 `qb.connection.driver.escape(name)` 与 `repo.metadata.target`；
     - 禁止对带 `GROUP BY` / `DISTINCT` 的查询直接调用 `qb.getCount()`，统一通过 `QueryHelper.paginateRaw` 进行子查询计数。
   - 若扫描发现原项目实际使用的是 TypeORM `0.3.x` 或非 PostgreSQL 数据库（如 MySQL），必须在 Phase 0 立即报告并提出方言/API 适配方案（例如 `ILIKE`、`TO_CHAR`、`::` / `CAST`、`RETURNING`、`ON CONFLICT` 均为 PostgreSQL 特性）。

6. **按原项目真实规范本地化对齐多租户、软删除与主键策略**
   - 迁移前必须核实原项目真实的多租户列（可能是 `tenant_id`、`corp_id`、或无租户列）、软删除列与取值（可能是 `is_deleted` `0/1`、`del_flg` `'0'/'1'`、或 `deleted_at IS NULL`）、审计列（`created_at`/`updated_at` 等），并据此本地化配置 `COMMON_DB_COLUMNS` 与 `DeleteFlag`（严禁把模板默认值硬套到原项目）。
   - `@TenantId()` 装饰器严禁照搬占位实现或覆盖原项目鉴权体系，必须桥接原项目现有的认证/租户上下文，或直接沿用原项目既有的租户获取方式。
   - **主键类型核查**：`WriteHelper.insertOneAndGetId()` 仅适用于数据库自增整型主键；若原项目表使用 `UUID` / `string` / 雪花字符串 / 联合主键，必须改用 `insertOne()` 或封装对应的字符串主键提取方法。

7. **`WriteHelper` 严格写模式上线防误伤校验**
   - `WriteHelper.updateWhere / incrementWhere / deleteWhere` 默认开启 `strict = true`（任何 `WHERE` 参数为 `undefined / null / '' / NaN` 会直接抛错阻断），且对包含多租户列的表默认强制要求 `WHERE` 必须绑定租户条件。
   - 迁移任何存量写方法前，必须先核对：
     1. 原逻辑是否允许某些 `WHERE` 入参为空（若原逻辑是动态可选条件，需确认安全边界，不可盲目直接替换导致线上 500）；
     2. 原逻辑是否属于合法的全局运维/跨租户批处理（若是，需显式传入 `{ allowCrossTenant: true }` 并加注释说明）；
     3. 事务链路中的 `EntityManager` 是否已完整透传，避免写入脱离外层事务；
     4. 局部更新中 `undefined`（跳过该列）与 `null`（显式置空）的语义是否与原逻辑完全一致。

---

## 二、 四阶段平滑迁移执行流程（必须严格按序推进）

### Phase 0：存量项目只读体检与兼容性盘点（⚠️ 本阶段禁止修改任何代码）
请先只读扫描当前项目，向我输出一份简洁清晰的《兼容性评估与迁移计划表》，必须包含：
1. **技术栈核查**：NestJS、TypeORM、TypeScript、数据库驱动（`pg`/`mysql2` 等）、测试框架（Jest/Mocha/Vitest）及构建脚本。
2. **目录与命名冲突检查**：原项目是否已有 `common/`、`database/`、`BaseRepository`、`PageResponse`、`BasePageRequest`、`DeleteFlag`、`SortType` 等文件或符号。
3. **核心差异与适配点清单**：
   - 分页入参/出参结构差异（是否需要 Adapter）；
   - 多租户列、软删除列及枚举值、主键类型（自增 int vs UUID/string）差异；
   - Repository 继承体系与事务/CLS 上下文传递方式（采用组合模式还是继承 `BaseRepository`）；
   - `tsconfig.json` 严格度（如 `noImplicitAny`、`strictNullChecks`、`strictPropertyInitialization`）及 ESLint/Prettier 规则；
   - `main.ts` 中 `ValidationPipe` 的现状。
4. **拟采用的最小改动落地方案**：列出 Phase 1 准备新增的文件清单，以及推荐的 Phase 2 试点接口。

> **门禁要求**：输出完 Phase 0 报告后**立即停止并等待我确认**，未经我确认不得进入 Phase 1。

---

### Phase 1：无侵入植入公共基础设施（纯增量，零修改存量业务）
在我确认 Phase 0 方案后执行：
1. **仅按需引入** `src/common/database/` 下的高内聚核心文件（`table.ts`、`ConditionCore.ts`、`SqlExprHelper.ts`、`JoinOnBuilder.ts`、`JoinSelectBuilder.ts`、`WhereBuilder.ts`、`HavingBuilder.ts`、`QueryHelper.ts`、`WriteHelper.ts`，以及仅在需要时引入的 `BaseRepository.ts`）和配套的常量/枚举/装饰器。
2. **绝不直接复制 `src/order/` 示例模块或 `src/AppModule.ts` / `src/main.ts`** 到存量业务代码中。
3. 按 Phase 0 确认的结果完成最小化本地化适配：
   - 对齐 `COMMON_DB_COLUMNS`（如多租户列名、软删除列名）与枚举；
   - 若分页格式不同，新增独立的分页结果适配器（不改动存量分页 DTO）；
   - 遵循原项目的 ESLint / Prettier / 命名风格与 `tsconfig` 编译要求。
4. 引入并适配数据库辅助类的单元测试（可基于原项目测试框架或独立脚本运行），执行存量项目的**类型检查、构建、全部存量测试与新增单测**。
5. 汇报 Phase 1 改动文件清单与验证结果，确认**存量代码零修改、零回归**后，再等待我指示是否进入 Phase 2。

---

### Phase 2：单点低风险试点迁移（只选 1 个查询接口验证闭环）
1. 仅针对我指定的 **1 个低风险只读查询方法**（如分页列表、多表 JOIN 或汇总统计）进行试点：
   - 为涉及的表新增 `defineTable(...)` 元数据定义（可放在独立 `*Table.ts` 文件或原 Entity 文件旁，**不改原 Entity 的数据库映射行为**）；
   - 保持 Controller 与 Service 对外签名、HTTP 入参、响应 JSON 100% 不变；
   - 仅在 Repository 内部用 `QueryHelper.select / where / groupBy / applySort / paginateRaw` 重写该查询方法；
   - 注意遵循 `LEFT JOIN` 铁律（右表固定过滤如软删除/租户条件写在 `ON` 回调中，严禁放进 `WHERE`）与一对多预集计铁律（多张一对多子表汇总使用 `leftJoinSubQuery` 防笛卡尔积翻倍）。
2. **等价性核对**：明确列出迁移前后生成的 SQL（含 `SELECT` 列别名、`JOIN ON`、`WHERE`、`GROUP BY`、`ORDER BY`、`LIMIT/OFFSET`、COUNT 逻辑）与返回对象字段类型对比，确认行为完全等价。
3. 补齐该试点方法的单元测试，跑通全部检查并提交一个独立、可随时回滚的小粒度改动。

---

### Phase 3：渐进式推广（新旧共存，按需演进）
后续开发严格遵循以下演进策略：
- **所有新模块 / 新接口**：默认采用新架构落地（`defineTable` + 语义化模型 `*Filter`/`*Query`/`*ListItem`/`*Command`/`*Patch` + `QueryHelper` + `WriteHelper` + `@ToQueryNumber` / `@IsOptionalNonNull` 等安全装饰器）。
- **存量读接口**：不主动大规模改造；仅在有需求变更、慢查询调优、或修复分页计数/排序抖动/JOIN 缺陷时顺带单方法迁移。
- **存量写接口**：最后迁移且必须逐方法审查（核实主键类型、`EntityManager` 事务透传、`strict` WHERE 边界、`tenant_id` 约束与局部更新 `null` 语义），每迁一个方法必补测试。
- **单次变更粒度**：每个 PR / Commit 仅包含单一模块或单一阶段改动，确保随时可通过 `git revert` 秒级回滚。

---

## 三、 迁移避坑与自检对照表（执行每一步前必须自查）

| 存量项目常见现状 | 错误做法（禁止） | 正确平滑适配做法（必须） |
| :--- | :--- | :--- |
| Repository 已继承既有框架基类 | 强行改成 `extends BaseRepository` | 保留原继承，直接组合调用 `QueryHelper.*` 与 `new WriteHelper(this.repo, manager)` |
| 现有分页返回 `{ list, totalCount, pageNo }` | 直接把接口改成返回 `PageResponse` (`items/total/page`) | 保持原响应结构，新增适配器将 `PageResult<T>` 转为原结构 |
| 现有租户列为 `corp_id` 或部分表无租户列 | 照抄 `tenant_id` 导致 `WriteHelper` 误拦截或失效 | 修改 `COMMON_DB_COLUMNS.TENANT_ID` 对齐真实列名；无租户列自动跳过；跨租户任务显式传 `{ allowCrossTenant: true }` |
| 现有软删除为 `del_flg = '0'/'1'` 或 `deleted_at` | 照抄 `DeleteFlag.NOT_DELETED = 0` | 按原项目枚举/语义本地化定义常量，绝不混用 |
| 表主键为 `UUID` / `string` | 调用 `insertOneAndGetId()` 导致 `NaN` 报错 | 使用 `insertOne()` 读取主键或封装 `insertOneAndGetStringId()` |
| 前端期望金额/大整数仍为 `string` | 盲目用 `SqlExpr.toMoney` / `SqlExpr.toInt` 改成 `number` | 保留原始列投影或与我确认后再变更类型 |
| 存量接口依赖 `ValidationPipe` 透传未声明字段 | 直接在 `main.ts` 全局加 `whitelist: true` | 不改全局 Pipe，仅在新 DTO 上使用局部校验装饰器 |
| `LEFT JOIN` 右表有软删除过滤 | 把 `right.is_deleted = 0` 写进 `WHERE` | 必须写在 `.leftJoinTable(RIGHT, (on) => on.eqCol(...).eq(RIGHT.IS_DELETED, ...))` 中 |
| 同时关联多张一对多子表做 `SUM/COUNT` | 直接连表导致笛卡尔积金额翻倍 | 使用 `leftJoinSubQuery` 先按外键 `GROUP BY` 预集计再 1:1 连回 |

---

## 四、 每次输出与提交的验收要求

在每个阶段结束后，你必须向我汇报：
1. **改动文件清单**（区分：新增文件 / 修改文件，并说明是否触及存量业务代码）；
2. **兼容性核查结果**（对外 API 契约、数据库映射、TypeORM 版本、多租户与事务透传）；
3. **验证命令与结果**（typecheck / build / 存量测试 / 新增单测）；
4. **回滚说明与下一步建议**。

现在，请严格从 **Phase 0（只读体检与兼容性盘点）** 开始执行，不要修改任何代码。
````

---

## 分场景快捷追加指令

在完成 Phase 0 / Phase 1 后，你可以根据当下需求直接复制以下任意一段追加给 AI，控制改动半径：

### 场景 A：仅接入底座，不动任何存量业务
```text
本次只执行 Phase 0 和 Phase 1：
1. 仅引入公共数据库组件（table / ConditionCore / SqlExprHelper / JoinOnBuilder / JoinSelectBuilder / WhereBuilder / HavingBuilder / QueryHelper / WriteHelper）并适配当前项目的列名常量与编译规范；
2. 严禁修改任何现有业务模块的 Controller / Service / Repository / Entity / main.ts；
3. 补齐并跑通数据库组件的单元测试与原有全部构建/测试命令。
```

### 场景 B：仅迁移指定模块的只读查询接口（低风险试点）
```text
本次只执行 Phase 2：
仅迁移 <模块名> 中 <Repository类名>.<方法名> 这 1 个只读查询方法。
要求：
1. 为涉及的表补齐 defineTable 元数据，严禁改动原 Entity 的 @Column 映射；
2. Controller / Service 对外入参、出参字段名与数据类型保持 100% 不变；
3. 输出迁移前后的 SQL 与返回结构对比，补充单元测试并验证通过。
```

### 场景 C：谨慎迁移指定模块的写操作方法
```text
本次仅迁移 <模块名> 中 <Repository类名>.<方法名> 这 1 个写操作方法到 WriteHelper。
动手前请先逐项确认并汇报：
1. 目标表主键类型（自增 int 还是 UUID/string）；
2. 目标表是否含多租户列，以及 WHERE 是否必须强制校验租户隔离或属于合法跨租户任务；
3. 外层事务 EntityManager 的透传路径；
4. 原逻辑对空 WHERE 参数与 undefined/null 更新字段的边界处理；
确认无误后再修改代码并补充单元测试（覆盖正常写入、空 WHERE 拦截、缺租户拦截）。
```

### 场景 D：新建业务模块直接按新规范落地
```text
在当前项目中新建 <新模块名> 模块，遵循原项目的模块注册、鉴权、租户上下文、响应包装壳与 DI 规范，同时在数据访问层与领域模型层全面采用已接入的 QueryHelper / WriteHelper / defineTable / SqlExpr 与语义化模型规范。严禁修改任何其他存量模块代码。
```
