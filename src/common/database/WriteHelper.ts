import { EntityManager, ObjectLiteral, QueryBuilder, Repository } from 'typeorm';
import { COMMON_DB_COLUMNS } from '../constants';
import { assertValidSqlIdentifier } from './table';
import { WhereBuilder } from './WhereBuilder';

/**
 * 支持 Entity 部分属性、显式置空 null、或原子 SQL 表达式闭包
 * 兼容 TypeORM 0.2.45，不依赖内部子路径
 */
export type WritePartialEntity<T> = {
  [P in keyof T]?: T[P] | (() => string) | null;
};

export interface WriteWhereOptions {
  /**
   * 对于含 tenant_id 列的多租户表，WriteHelper 默认强制要求 WHERE 必须包含 tenant_id 条件；
   * 仅后台全局运维/跨租户批处理任务可显式传 true 放行。
   */
  allowCrossTenant?: boolean;
  extraParams?: ObjectLiteral;
}

/** 批量写入默认分片大小（防止触发 PostgreSQL 65,535 绑定参数硬上限） */
export const DEFAULT_BATCH_CHUNK_SIZE = 500;

/**
 * 安全写操作执行器（由 BaseRepository.write(manager) 或 new WriteHelper(repo, manager) 创建）
 *
 * 核心安全保障：
 * 1. 所有 UPDATE / DELETE 的 WHERE 构造器强制开启 strict = true（传入 undefined / null / '' / NaN 直接抛错）；
 * 2. 若目标实体包含 tenant_id 列，默认强制校验 WHERE 中必须绑定了 tenant_id 条件，彻底杜绝仅传 is_deleted = 0 导致的跨租户全表误改误删；
 * 3. 自动兼容物理列名（OrderTable.cols.ID）与带当前主表前缀的列名（OrderTable.as().ID），自动加引号转义并拦截误传其他表的列；
 * 4. 多分片批量插入 / Upsert 在未传外部事务 manager 时自动开启事务包裹，避免中途失败留下半截脏数据；
 * 5. Upsert 冲突更新自动补齐 @UpdateDateColumn（updated_at）刷新。
 */
export class WriteHelper<TEntity extends ObjectLiteral> {
  constructor(
    private readonly repo: Repository<TEntity>,
    private readonly manager?: EntityManager,
  ) {}

  private get target(): Function | string {
    return this.repo.metadata.target;
  }

  private get activeManager(): EntityManager {
    return this.manager ?? this.repo.manager;
  }

  private createRootQB(managerOverride?: EntityManager): QueryBuilder<TEntity> {
    const mgr = managerOverride ?? this.manager;
    return mgr ? mgr.createQueryBuilder() : this.repo.createQueryBuilder();
  }

  private escapeColumn(colName: string): string {
    return this.activeManager.connection.driver.escape(colName);
  }

  /**
   * 归一化 UPDATE / DELETE WHERE 中的列名：
   * - 支持裸物理列名 `tenant_id` 或 `"tenant_id"`
   * - 支持当前主表前缀 `"t_order"."tenant_id"` 或 `t_order.tenant_id`（自动剥离主表前缀防 PG 别名缺失报错）
   * - 若误传其他关联表前缀（如 `"t_customer"."id"`），直接抛错拦截
   */
  private normalizeMutationColumn(rawInput: string): {
    sqlColumn: string;
    rawColumnName: string;
  } {
    const trimmed = rawInput.trim();
    const parts = trimmed.split('.');
    const tableName = this.repo.metadata.tableName;

    let colPart: string;
    if (parts.length === 1) {
      colPart = parts[0].replace(/^"|"$/g, '');
    } else if (parts.length === 2) {
      const prefix = parts[0].replace(/^"|"$/g, '');
      if (prefix !== tableName) {
        throw new Error(
          `[WriteHelper] Column "${rawInput}" belongs to "${prefix}", cannot be used directly in ${tableName} mutation WHERE.`,
        );
      }
      colPart = parts[1].replace(/^"|"$/g, '');
    } else {
      throw new Error(`[WriteHelper] Invalid mutation WHERE column "${rawInput}".`);
    }

    assertValidSqlIdentifier(colPart, 'mutation column');
    return {
      sqlColumn: this.escapeColumn(colPart),
      rawColumnName: colPart,
    };
  }

  private stripUndefined(data: WritePartialEntity<TEntity>): ObjectLiteral {
    const cleaned: ObjectLiteral = {};
    for (const [key, val] of Object.entries(data as ObjectLiteral)) {
      if (val !== undefined) {
        cleaned[key] = val;
      }
    }
    return cleaned;
  }

  private assertSafeMutationWhere(
    qb: QueryBuilder<any>,
    whereBuilder: WhereBuilder<TEntity>,
    actionName: string,
    allowCrossTenant = false,
  ): void {
    if (!qb.expressionMap.wheres || qb.expressionMap.wheres.length === 0) {
      throw new Error(
        `[WriteHelper] Unsafe ${actionName} blocked: at least one valid WHERE condition is required.`,
      );
    }

    const hasTenantColumn = Boolean(
      this.repo.metadata.findColumnWithDatabaseName?.(COMMON_DB_COLUMNS.TENANT_ID),
    );
    if (
      hasTenantColumn &&
      !allowCrossTenant &&
      !whereBuilder.constrainedColumns.has(COMMON_DB_COLUMNS.TENANT_ID)
    ) {
      throw new Error(
        `[WriteHelper] Unsafe cross-tenant ${actionName} on "${this.repo.metadata.tableName}" blocked: missing required "${COMMON_DB_COLUMNS.TENANT_ID}" WHERE condition.`,
      );
    }
  }

  private async runChunkedAtomically<TItem>(
    items: TItem[],
    chunkSize: number,
    execChunk: (chunk: TItem[], mgr?: EntityManager) => Promise<void>,
  ): Promise<void> {
    const safeChunkSize = chunkSize > 0 ? chunkSize : DEFAULT_BATCH_CHUNK_SIZE;
    const chunks: TItem[][] = [];
    for (let i = 0; i < items.length; i += safeChunkSize) {
      chunks.push(items.slice(i, i + safeChunkSize));
    }
    if (chunks.length === 0) return;

    // 多批次且调用方未提供外层事务 manager 时，自动包裹在同一事务中保证原子性
    if (!this.manager && chunks.length > 1) {
      await this.repo.manager.transaction(async (txManager) => {
        for (const chunk of chunks) {
          await execChunk(chunk, txManager);
        }
      });
      return;
    }

    for (const chunk of chunks) {
      await execChunk(chunk, this.manager);
    }
  }

  // ==================== 1. 新增（单条 / 分片批量 / 分片 Upsert） ====================

  /**
   * 单条插入并返回生成的主键或默认字段映射
   */
  async insertOne(data: WritePartialEntity<TEntity>): Promise<ObjectLiteral> {
    const cleaned = this.stripUndefined(data);
    const result = await this.createRootQB()
      .insert()
      .into(this.target)
      .values(cleaned as any)
      .execute();

    return result.generatedMaps?.[0] ?? result.identifiers?.[0] ?? {};
  }

  /**
   * 单条插入并提取整型自增主键 ID（若未获取到有效数字主键则立即抛错，防止静默返回 NaN）
   */
  async insertOneAndGetId(
    data: WritePartialEntity<TEntity>,
    idProperty: keyof TEntity & string = 'id' as keyof TEntity & string,
  ): Promise<number> {
    const generated = await this.insertOne(data);
    const rawId = Number(generated[idProperty]);
    if (!Number.isFinite(rawId)) {
      throw new Error(
        `[WriteHelper] Failed to retrieve generated numeric "${idProperty}" from ${this.repo.metadata.tableName} insert.`,
      );
    }
    return rawId;
  }

  /**
   * 批量分片插入（默认每批 500 条防 PG 65,535 参数上限，跨多片时自动开启事务保证原子回滚）
   */
  async insertBatch(
    rows: Array<WritePartialEntity<TEntity>>,
    chunkSize: number = DEFAULT_BATCH_CHUNK_SIZE,
  ): Promise<number> {
    if (!Array.isArray(rows) || rows.length === 0) {
      return 0;
    }

    await this.runChunkedAtomically(rows, chunkSize, async (chunk, mgr) => {
      const cleanedChunk = chunk.map((row) => this.stripUndefined(row));
      await this.createRootQB(mgr)
        .insert()
        .into(this.target)
        .values(cleanedChunk as any)
        .execute();
    });

    return rows.length;
  }

  /**
   * PostgreSQL 分片冲突更新（INSERT ... ON CONFLICT (...) DO UPDATE SET ...）
   * - 自动将实体 @UpdateDateColumn（如 updated_at）补入覆盖列，防止冲突更新后更新时间停留在旧值；
   * - 跨多片时自动事务包裹。
   */
  async upsertByConflict(
    rows: WritePartialEntity<TEntity> | Array<WritePartialEntity<TEntity>>,
    conflictColumns: string[],
    overwriteColumns: string[],
    chunkSize: number = DEFAULT_BATCH_CHUNK_SIZE,
  ): Promise<void> {
    const list = Array.isArray(rows) ? rows : [rows];
    if (list.length === 0) return;

    const finalOverwrite = [...overwriteColumns];
    const updateDateCol = this.repo.metadata.updateDateColumn?.databaseName;
    if (
      updateDateCol &&
      !finalOverwrite.includes(updateDateCol) &&
      !conflictColumns.includes(updateDateCol)
    ) {
      finalOverwrite.push(updateDateCol);
    }

    await this.runChunkedAtomically(list, chunkSize, async (chunk, mgr) => {
      const cleanedChunk = chunk.map((item) => this.stripUndefined(item));
      await this.createRootQB(mgr)
        .insert()
        .into(this.target)
        .values(cleanedChunk as any)
        .orUpdate(finalOverwrite, conflictColumns)
        .execute();
    });
  }

  // ==================== 2. 修改（严格 WHERE + 强制租户校验局部更新 / 原子自增扣减） ====================

  async updateWhere(
    data: WritePartialEntity<TEntity>,
    whereFn: (w: WhereBuilder<TEntity>) => void,
    options: WriteWhereOptions = {},
  ): Promise<number> {
    const cleaned = this.stripUndefined(data);
    if (Object.keys(cleaned).length === 0) {
      return 0;
    }

    const updateQb = this.createRootQB()
      .update(this.target)
      .set(cleaned as any);

    if (options.extraParams) {
      updateQb.setParameters(options.extraParams);
    }

    const whereBuilder = new WhereBuilder<TEntity>(updateQb as any, {
      prefix: 'uw',
      strict: true,
      normalizeColumn: (col) => this.normalizeMutationColumn(col),
    });
    whereFn(whereBuilder);
    this.assertSafeMutationWhere(
      updateQb,
      whereBuilder,
      'UPDATE',
      options.allowCrossTenant,
    );

    const result = await updateQb.execute();
    return result.affected ?? 0;
  }

  /**
   * 原子自增 / 扣减（自动通过 EntityMetadata 解析属性对应的物理列名）
   */
  async incrementWhere(
    entityProperty: keyof TEntity & string,
    delta: number,
    whereFn: (w: WhereBuilder<TEntity>) => void,
    extraSet: WritePartialEntity<TEntity> = {},
    options: WriteWhereOptions = {},
  ): Promise<number> {
    if (!Number.isFinite(delta)) {
      throw new Error(`Invalid increment delta: ${delta}`);
    }
    const colMeta = this.repo.metadata.findColumnWithPropertyName(entityProperty);
    if (!colMeta) {
      throw new Error(
        `Column metadata not found for property "${entityProperty}" on ${this.repo.metadata.name}`,
      );
    }
    const escapedCol = this.escapeColumn(colMeta.databaseName);

    const patch: WritePartialEntity<TEntity> = {
      ...extraSet,
      [entityProperty]: () => `${escapedCol} + :__inc_delta`,
    };

    return this.updateWhere(patch, whereFn, {
      ...options,
      extraParams: { ...options.extraParams, __inc_delta: delta },
    });
  }

  // ==================== 3. 删除（物理删除，软删除直接调 updateWhere） ====================

  async deleteWhere(
    whereFn: (w: WhereBuilder<TEntity>) => void,
    options: Pick<WriteWhereOptions, 'allowCrossTenant'> = {},
  ): Promise<number> {
    const deleteQb = this.createRootQB().delete().from(this.target);
    const whereBuilder = new WhereBuilder<TEntity>(deleteQb as any, {
      prefix: 'dw',
      strict: true,
      normalizeColumn: (col) => this.normalizeMutationColumn(col),
    });
    whereFn(whereBuilder);
    this.assertSafeMutationWhere(
      deleteQb,
      whereBuilder,
      'DELETE',
      options.allowCrossTenant,
    );

    const result = await deleteQb.execute();
    return result.affected ?? 0;
  }
}
