import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { BasePageParam, SortType } from '../request/base-page.request';
import { JoinSelectBuilder } from './join-select.builder';
import { WhereBuilder } from './where.builder';

export interface SortRule {
  key: string;          // 前端传入的 sortKey 名称，例如 'num'
  column: string;       // 数据库真实查询别名+字段（引用 static readonly），例如 OrderRepository.col(OrderRepository.COL_NUM)
  defaultOrder: SortType;
}

export class QueryHelper {
  /** 1. 开启链式 SELECT & JOIN 构造 */
  static joinSelect<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    rootAlias?: string,
  ): JoinSelectBuilder<T> {
    return new JoinSelectBuilder(qb, rootAlias ?? qb.alias);
  }

  /** 2. 开启链式动态 WHERE 构造 */
  static where<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /**
   * 3. 优先级置顶重排：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方（自动去重）。
   */
  static applyPrioritySort<T extends ObjectLiteral>(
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
   * 4. 平铺投影分页（最契合 static readonly 物理列名 + RepositoryVO 架构）
   * 配合 selectColumnsAs / selectRaw 使用，直接返回 [RepositoryVo[], total]
   */
  static async paginateRaw<R = any, T extends ObjectLiteral = any>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
  ): Promise<[R[], number]> {
    const page = Number(param.page) > 0 ? Number(param.page) : 1;
    const pageSize = Number(param.pageSize) > 0 ? Number(param.pageSize) : 20;
    const offset = (page - 1) * pageSize;

    // 克隆并清空 ORDER BY 后统计总数，提升性能并避免部分数据库 COUNT + ORDER BY 报错
    const total = await qb.clone().orderBy().getCount();
    const rawItems = await qb.offset(offset).limit(pageSize).getRawMany<R>();

    return [rawItems, total];
  }

  /**
   * 5. 实体映射安全分页（适用于 Entity 属性名查询 + 一对多关联，使用 skip/take + getManyAndCount）
   */
  static async paginate<T extends ObjectLiteral>(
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
