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
 * 无侵入式组合查询助手（精确适配 LaKeel Cloud 2.1.* + TypeORM 0.2.45 + PostgreSQL）
 */
export class QueryHelper {
  /**
   * 0. 零继承字段别名拼装工具（省去每个 Repository 重复编写 col 方法，同时不占用 extends 继承位）
   */
  static col(alias: string, column: string): string {
    return `${alias}.${column}`;
  }

  /**
   * 1. 开启链式 SELECT & JOIN 构造
   * 注意：TypeORM 0.2.45 没有 qb.alias getter，主别名存放在 qb.expressionMap.mainAlias.name
   */
  static joinSelect<T = any>(
    qb: SelectQueryBuilder<T>,
    rootAlias?: string,
  ): JoinSelectBuilder<T> {
    const resolvedAlias = rootAlias ?? qb.expressionMap.mainAlias?.name ?? '';
    return new JoinSelectBuilder(qb, resolvedAlias);
  }

  /** 2. 开启链式动态 WHERE 构造 */
  static where<T = any>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /**
   * 3. 优先级置顶重排：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方（自动去重）。
   */
  static applyPrioritySort<T = any>(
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
   * 4. 平铺投影分页（LaKeel Cloud + TypeORM 0.2.45 + static readonly 物理列名 + RepositoryVO 首选模式）
   * 针对 TypeORM 0.2.45 的两点关键适配：
   *  - 0.2.45 的 qb.getCount() 内部 executeCountQuery 会自动 clone 并剥离 orderBy/limit/offset；
   *  - 0.2.45 的 getRawMany() 不接受泛型参数（写 getRawMany<R>() 会报 TS2558），需通过 as R[] 断言返回。
   */
  static async paginateRaw<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
  ): Promise<[R[], number]> {
    const page = Number(param.page) > 0 ? Number(param.page) : 1;
    const pageSize = Number(param.pageSize) > 0 ? Number(param.pageSize) : 20;
    const offset = (page - 1) * pageSize;

    const total = await qb.getCount();
    const rawItems = (await qb.offset(offset).limit(pageSize).getRawMany()) as R[];

    return [rawItems, total];
  }

  /**
   * 5. 实体映射安全分页（适用于 Entity 驼峰属性查询 + 一对多关联，使用 skip/take + getManyAndCount）
   */
  static async paginate<T = any>(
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
