import { EntityManager, ObjectLiteral, QueryBuilder, Repository } from 'typeorm';
import { WhereBuilder } from './where.builder';

/**
 * 支持 Entity 部分属性、显式置空 null、或原子 SQL 表达式闭包（如 () => 'shipped_num + :delta'）
 * 无需依赖 TypeORM 内部子路径（typeorm/query-builder/...），100% 兼容 TypeORM 0.2.45
 */
export type WritePartialEntity<T> = {
  [P in keyof T]?: T[P] | (() => string) | null;
};

/**
 * 无侵入式安全增删改构造器（适配 LaKeel Cloud 2.1.* + TypeORM 0.2.45 + PostgreSQL）
 * 核心特性：
 *  1. 兼容框架事务上下文（支持默认 repo 或显式传入事务 EntityManager）；
 *  2. 强制非空 WHERE 铁闸保护（防止因入参 undefined 导致全表误 UPDATE / 全表误 DELETE 线上事故）；
 *  3. 自动剔除值为 undefined 的字段（保留 null/0/false/''），避免 UpdateValuesMissingError 崩溃；
 *  4. 批量插入自动按 chunkSize 分片，避免突破 PostgreSQL 单条 SQL 65535 个绑定参数上限。
 */
export class WriteBuilder<TEntity extends ObjectLiteral> {
  constructor(
    private readonly repo: Repository<TEntity>,
    private readonly manager?: EntityManager,
  ) {}

  private get target(): Function | string {
    return this.repo.metadata.target;
  }

  private createRootQB(): QueryBuilder<TEntity> {
    return this.manager
      ? this.manager.createQueryBuilder()
      : this.repo.createQueryBuilder();
  }

  private assertValidIdentifier(name: string): void {
    if (!/^[a-zA-Z0-9_]+$/.test(name)) {
      throw new Error(`Invalid SQL column name in WriteBuilder: ${name}`);
    }
  }

  /** 剔除值为 undefined 的键，保留 null（显式清空列）、0、false、'' 与原子函数闭包 */
  private stripUndefined(data: WritePartialEntity<TEntity>): ObjectLiteral {
    const cleaned: ObjectLiteral = {};
    for (const [key, val] of Object.entries(data as ObjectLiteral)) {
      if (val !== undefined) {
        cleaned[key] = val;
      }
    }
    return cleaned;
  }

  /** 安全铁闸：拦截没有任何有效 WHERE 条件的 UPDATE 或 DELETE */
  private assertHasWhere(qb: QueryBuilder<any>, actionName: string): void {
    if (!qb.expressionMap.wheres || qb.expressionMap.wheres.length === 0) {
      throw new Error(
        `[WriteBuilder] Unsafe ${actionName} blocked: at least one valid WHERE condition is required.`,
      );
    }
  }

  // ==================== 1. 新增（单条 / 大批量分片 / PostgreSQL Upsert） ====================

  /**
   * 单条高性能插入（利用 PostgreSQL RETURNING * 一次往返直接拿回数据库生成的主键与默认时间等完整字段）
   */
  async insertOne(data: WritePartialEntity<TEntity>): Promise<TEntity> {
    const cleaned = this.stripUndefined(data);
    const result = await this.createRootQB()
      .insert()
      .into(this.target)
      .values(cleaned as any)
      .returning('*')
      .execute();

    const generated = result.generatedMaps?.[0] ?? result.raw?.[0] ?? {};
    return { ...(cleaned as any), ...generated } as TEntity;
  }

  /**
   * 批量分片插入（默认每批 500 条，防止超出 PostgreSQL 65535 个绑定参数上限，性能远高于 repo.save）
   */
  async insertBatch(
    rows: Array<WritePartialEntity<TEntity>>,
    chunkSize = 500,
  ): Promise<number> {
    if (!Array.isArray(rows) || rows.length === 0) {
      return 0;
    }
    const safeChunkSize = chunkSize > 0 ? chunkSize : 500;
    for (let i = 0; i < rows.length; i += safeChunkSize) {
      const chunk = rows
        .slice(i, i + safeChunkSize)
        .map((row) => this.stripUndefined(row));
      await this.createRootQB()
        .insert()
        .into(this.target)
        .values(chunk as any)
        .execute();
    }
    return rows.length;
  }

  /**
   * PostgreSQL 冲突更新（INSERT ... ON CONFLICT (...) DO UPDATE SET ...）
   * @param rows 单条或多条待写入实体属性对象
   * @param conflictColumns 唯一约束冲突物理列名数组（使用 static readonly 常量，如 [O.COL_TENANT_ID, O.COL_ORDER_NO]）
   * @param overwriteColumns 冲突时需要覆盖更新的物理列名数组（如 [O.COL_AMOUNT, O.COL_STATUS]）
   */
  async upsertByConflict(
    rows: WritePartialEntity<TEntity> | Array<WritePartialEntity<TEntity>>,
    conflictColumns: string[],
    overwriteColumns: string[],
  ): Promise<void> {
    const list = Array.isArray(rows) ? rows : [rows];
    if (list.length === 0) return;

    conflictColumns.forEach((c) => this.assertValidIdentifier(c));
    overwriteColumns.forEach((c) => this.assertValidIdentifier(c));

    const cleanedList = list.map((item) => this.stripUndefined(item));
    await this.createRootQB()
      .insert()
      .into(this.target)
      .values(cleanedList as any)
      .orUpdate(overwriteColumns, conflictColumns)
      .execute();
  }

  // ==================== 2. 修改（安全局部更新 / 原子自增扣减） ====================

  /**
   * 按动态条件安全更新（自动忽略 undefined 属性；若无有效更新列则直接返回 0；若无有效 WHERE 条件则抛错阻断）
   * 注意：Update/Delete 的 WHERE 中不带表别名，直接传 static readonly 物理列名（如 O.COL_ID, O.COL_TENANT_ID）
   * @returns 受影响的行数 affected（可用于乐观锁判断：affected === 0 代表数据不存在或并发版本已变更）
   */
  async updateWhere(
    data: WritePartialEntity<TEntity>,
    whereFn: (w: WhereBuilder<TEntity>) => void,
    extraParams?: ObjectLiteral,
  ): Promise<number> {
    const cleaned = this.stripUndefined(data);
    if (Object.keys(cleaned).length === 0) {
      return 0;
    }

    const updateQb = this.createRootQB()
      .update(this.target)
      .set(cleaned as any);

    if (extraParams) {
      updateQb.setParameters(extraParams);
    }

    const whereBuilder = new WhereBuilder<TEntity>(updateQb as any, 'wp');
    whereFn(whereBuilder);
    this.assertHasWhere(updateQb, 'UPDATE');

    const result = await updateQb.execute();
    return result.affected ?? 0;
  }

  /**
   * 原子自增 / 自减更新（防高并发读写覆盖，如库存扣减、发货数量累加、版本号 +1）
   * @param entityProperty Entity 上的驼峰属性名（如 'shippedNum'）
   * @param physicalColumn 数据库物理列名（使用 static readonly 常量，如 O.COL_SHIPPED_NUM）
   * @param delta 变化量（正数为增加，负数为扣减，如 -1）
   * @param whereFn WHERE 条件回调（可配合条件防超卖，如 w.lte(...)）
   * @param extraSet 可选同时更新的其他属性（如状态或更新时间）
   */
  async incrementWhere(
    entityProperty: keyof TEntity & string,
    physicalColumn: string,
    delta: number,
    whereFn: (w: WhereBuilder<TEntity>) => void,
    extraSet: WritePartialEntity<TEntity> = {},
  ): Promise<number> {
    this.assertValidIdentifier(physicalColumn);
    if (!Number.isFinite(delta)) {
      throw new Error(`Invalid increment delta: ${delta}`);
    }

    const patch: WritePartialEntity<TEntity> = {
      ...extraSet,
      [entityProperty]: () => `${physicalColumn} + :__inc_delta`,
    };

    return this.updateWhere(patch, whereFn, { __inc_delta: delta });
  }

  // ==================== 3. 删除（逻辑软删除 / 物理硬删除） ====================

  /**
   * 逻辑软删除（企业级项目推荐：更新软删标记与审计字段，强制校验 WHERE 非空）
   * 示例：.softDeleteWhere({ isDeleted: 1 }, (w) => w.eq(S.COL_TENANT_ID, tenantId).eq(S.COL_ID, id))
   */
  async softDeleteWhere(
    softDeletePatch: WritePartialEntity<TEntity>,
    whereFn: (w: WhereBuilder<TEntity>) => void,
  ): Promise<number> {
    return this.updateWhere(softDeletePatch, whereFn);
  }

  /**
   * 物理硬删除（DELETE FROM ... WHERE ...，强制校验 WHERE 非空，防止全表误删）
   */
  async deleteWhere(
    whereFn: (w: WhereBuilder<TEntity>) => void,
  ): Promise<number> {
    const deleteQb = this.createRootQB().delete().from(this.target);
    const whereBuilder = new WhereBuilder<TEntity>(deleteQb as any, 'dp');
    whereFn(whereBuilder);
    this.assertHasWhere(deleteQb, 'DELETE');

    const result = await deleteQb.execute();
    return result.affected ?? 0;
  }
}
