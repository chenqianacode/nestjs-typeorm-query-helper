import { EntityManager, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { WriteHelper } from './WriteHelper';

/**
 * 轻量通用 Repository 基类（适配 NestJS 8 + TypeORM 0.2.45）
 *
 * 表名与物理列常量统一由 `defineTable` 提供单一事实来源，
 * 基类仅收敛查询构建器与安全写操作入口。
 */
export abstract class BaseRepository<T extends ObjectLiteral> {
  protected readonly defaultAlias: string;

  constructor(
    protected readonly repo: Repository<T>,
    defaultAlias?: string,
  ) {
    this.defaultAlias = defaultAlias ?? repo.metadata.tableName;
  }

  /**
   * 创建带默认主表别名的 SelectQueryBuilder
   */
  protected createQB(alias: string = this.defaultAlias): SelectQueryBuilder<T> {
    return this.repo.createQueryBuilder(alias);
  }

  /**
   * 获取当前实体的安全写操作助手（内置严格非空 WHERE 校验、多租户字段校验并透传事务 EntityManager）
   */
  protected write(manager?: EntityManager): WriteHelper<T> {
    return new WriteHelper<T>(this.repo, manager);
  }
}
