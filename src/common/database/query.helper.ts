import { SelectQueryBuilder } from 'typeorm';
import { BasePageParam, SortType } from '../request/base-page.request';
import { JoinSelectBuilder } from './join-select.builder';
import { WhereBuilder } from './where.builder';

export interface SortRule {
  key: string;          // 前端传入的 sortKey 名称，例如 'num'
  column: string;       // 带别名的真实字段常量，例如 QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_NUM)
  defaultOrder: SortType;
}

/**
 * 无侵入式组合查询助手（专为 LaKeel Cloud 2.1.* 等企业级底座设计）
 * 设计原则：不通过自定义 BaseRepository 抢占继承位，不触碰框架底层的事务与多租户上下文，
 * 仅对 Repository 已获取到的 SelectQueryBuilder (qb) 进行链式增强。
 */
export class QueryHelper {
  /**
   * 0. 零继承字段别名拼装工具（省去每个 Repository 重复编写 col 方法，同时不占用 extends 继承位）
   */
  static col(alias: string, column: string): string {
    return `${alias}.${column}`;
  }

  /** 1. 开启链式 SELECT & JOIN 构造 */
  static joinSelect<T extends Record<string, any>>(
    qb: SelectQueryBuilder<T>,
    rootAlias?: string,
  ): JoinSelectBuilder<T> {
    return new JoinSelectBuilder(qb, rootAlias ?? qb.alias);
  }

  /** 2. 开启链式动态 WHERE 构造 */
  static where<T extends Record<string, any>>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /**
   * 3. 优先级置顶重排：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方（自动去重）。
   */
  static applyPrioritySort<T extends Record<string, any>>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
    defaultRules: SortRule[],
    extraAllowedColumns: Record<string, string> = {},
  ): SelectQueryBuilder<T> {
    const columnMap = new Map<string, string>();
    defaultRules.forEach((r) => columnMap.set(r.key, r.column));
    Object.entries(extraAllowedColumns).forEach(([k, col]) => columnMap.set(k, col));

    const finalSorts: Array<{ column: string; order: SortType }> = [];

    const normalizedOrder =
      param.sortType?.toUpperCase() === SortType.ASC ? SortType.ASC : SortType.DESC;

    // 前端指定排序字段置顶
    if (param.sortKey && columnMap.has(param.sortKey)) {
      finalSorts.push({
        column: columnMap.get(param.sortKey)!,
        order: param.sortType ? normalizedOrder : SortType.DESC,
      });
    }

    // 其余默认排序项按原顺序顺延
    for (const rule of defaultRules) {
      if (rule.key !== param.sortKey) {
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

  /**
   * 4. 平铺投影分页（LaKeel Cloud + static readonly 物理列名 + RepositoryVO 首选模式）
   * 配合 selectColumnsAs / selectRaw 使用，直接输出 [RepositoryVo[], total]
   */
  static async paginateRaw<R = any, T extends Record<string, any> = any>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
  ): Promise<[R[], number]> {
    const page = Number(param.page) > 0 ? Number(param.page) : 1;
    const pageSize = Number(param.pageSize) > 0 ? Number(param.pageSize) : 20;
    const offset = (page - 1) * pageSize;

    // 克隆并清空 ORDER BY 后统计总数：避免 PostgreSQL 下 COUNT(DISTINCT) 携带非聚合排序列报错，同时提升计数性能
    const total = await qb.clone().orderBy().getCount();
    const rawItems = await qb.offset(offset).limit(pageSize).getRawMany<R>();

    return [rawItems, total];
  }

  /**
   * 5. 实体映射安全分页（适用于 Entity 驼峰属性查询 + 一对多关联，使用 skip/take + getManyAndCount）
   */
  static async paginate<T extends Record<string, any>>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
  ): Promise<[T[], number]> {
    const page = Number(param.page) > 0 ? Number(param.page) : 1;
    const pageSize = Number(param.pageSize) > 0 ? Number(param.pageSize) : 20;
    const skip = (page - 1) * pageSize;

    qb.skip(skip).take(pageSize);
    return qb.getManyAndCount();
  }
}
