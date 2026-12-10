import { QueryRunner, SelectQueryBuilder } from 'typeorm';
import { PAGINATION_DEFAULT } from '../constants';
import { SortType } from '../enums';
import { PageQuery } from '../request/BasePageRequest';
import { PageResult } from '../response/PageResponse';
import { HavingBuilder } from './HavingBuilder';
import { JoinSelectBuilder } from './JoinSelectBuilder';
import { SqlExpr } from './SqlExprHelper';
import { WhereBuilder } from './WhereBuilder';

export interface SortFieldOption {
  /** 带双引号别名的物理列（如 ORD.AMOUNT）或集计表达式 SqlExpr */
  column: string | SqlExpr;
  /** 前端仅传 sortKey 未传 sortType 时采用的默认方向（默认 DESC） */
  defaultOrder?: SortType;
}

export interface FallbackSort {
  column: string | SqlExpr;
  order: SortType;
}

export interface SortConfig {
  /** 允许前端通过 sortKey 指定的排序字段白名单 */
  allowed: Record<string, string | SqlExpr | SortFieldOption>;
  /**
   * 默认与确定性兜底排序（通常仅 1~2 列以命中索引并确保翻页顺序确定，如 [created_at DESC, id DESC]）
   */
  defaultSorts: readonly FallbackSort[];
}

export interface PaginateRawOptions {
  /**
   * 当存在一对多 JOIN 且未使用 GROUP BY / DISTINCT，需要按连表展开后的结果集精确统计总行数时，
   * 可显式设为 true 以强制采用子查询 COUNT(*) 而非 TypeORM 默认的 COUNT(DISTINCT 主表主键)。
   */
  countBySubQuery?: boolean;
}

export function normalizePagination(param: Partial<PageQuery>): {
  page: number;
  pageSize: number;
  offset: number;
} {
  const rawPage = Number(param.page);
  const page =
    Number.isFinite(rawPage) && rawPage >= PAGINATION_DEFAULT.MIN_PAGE
      ? Math.floor(rawPage)
      : PAGINATION_DEFAULT.PAGE;

  const rawSize = Number(param.pageSize);
  const clampedSize =
    Number.isFinite(rawSize) && rawSize >= PAGINATION_DEFAULT.MIN_PAGE_SIZE
      ? Math.min(Math.floor(rawSize), PAGINATION_DEFAULT.MAX_PAGE_SIZE)
      : PAGINATION_DEFAULT.PAGE_SIZE;

  return {
    page,
    pageSize: clampedSize,
    offset: (page - 1) * clampedSize,
  };
}

function resolveSortColumn(colOrExpr: string | SqlExpr): string {
  return colOrExpr instanceof SqlExpr ? colOrExpr.toSql() : colOrExpr;
}

function isSortFieldOption(
  entry: string | SqlExpr | SortFieldOption,
): entry is SortFieldOption {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    !(entry instanceof SqlExpr) &&
    'column' in entry
  );
}

/**
 * 纯只读查询与集計（聚合）助手（适配 LaKeel Cloud 2.1.* + TypeORM 0.2.45 + PostgreSQL）
 */
export class QueryHelper {
  /** 1. 开启链式 SELECT 投影与多表 JOIN / 子查询连表构造 */
  static select<T = any>(qb: SelectQueryBuilder<T>): JoinSelectBuilder<T> {
    return new JoinSelectBuilder(qb);
  }

  /** 2. 开启链式动态 WHERE 构造（空值自动跳过，同一 qb 多次调用参数不冲突） */
  static where<T = any>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /** 3. 开启链式 GROUP BY 分组与 HAVING 集计过滤构造 */
  static groupBy<T = any>(qb: SelectQueryBuilder<T>): HavingBuilder<T> {
    return new HavingBuilder(qb);
  }

  /**
   * 4. 白名单置顶排序 + 精简确定性兜底排序（解耦“可排序字段白名单”与“默认 ORDER BY 链”）：
   * - 若前端传入合法 sortKey，则置顶为第一排序列（未传 sortType 时采用该字段自身的 defaultOrder，默认 DESC）；
   * - 随后仅追加 defaultSorts（如 [created_at DESC, id DESC]）且自动按物理列去重，确保既能命中复合索引又不会在同值时翻页重行/漏行。
   */
  static applySort<T = any>(
    qb: SelectQueryBuilder<T>,
    param: Pick<PageQuery, 'sortKey' | 'sortType'>,
    config: SortConfig,
  ): SelectQueryBuilder<T> {
    const explicitOrder =
      param.sortType?.toUpperCase() === SortType.ASC
        ? SortType.ASC
        : param.sortType?.toUpperCase() === SortType.DESC
          ? SortType.DESC
          : undefined;

    const finalSorts: Array<{ column: string; order: SortType }> = [];
    const seenColumns = new Set<string>();

    if (
      param.sortKey &&
      Object.prototype.hasOwnProperty.call(config.allowed, param.sortKey)
    ) {
      const entry = config.allowed[param.sortKey];
      const column = isSortFieldOption(entry)
        ? resolveSortColumn(entry.column)
        : resolveSortColumn(entry);
      const fallbackOrder = isSortFieldOption(entry)
        ? entry.defaultOrder ?? SortType.DESC
        : SortType.DESC;

      finalSorts.push({
        column,
        order: explicitOrder ?? fallbackOrder,
      });
      seenColumns.add(column);
    }

    for (const item of config.defaultSorts) {
      const col = resolveSortColumn(item.column);
      if (!seenColumns.has(col)) {
        finalSorts.push({ column: col, order: item.order });
        seenColumns.add(col);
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
   * 5. 获取单行平铺结果（解决 TypeORM 0.2.45 getRawOne 无泛型参数问题）
   */
  static async getRawOne<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
  ): Promise<R | undefined> {
    return (await qb.getRawOne()) as R | undefined;
  }

  /**
   * 6. 获取多行平铺结果（解决 TypeORM 0.2.45 getRawMany 无泛型参数问题）
   */
  static async getRawMany<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
  ): Promise<R[]> {
    return (await qb.getRawMany()) as R[];
  }

  /**
   * 7. 平铺投影分页：
   * - 直接返回标准 PageResult<R>（消除上层重复拆装元组与二次 normalizePagination）；
   * - 自动兼容普通分页、GROUP BY / HAVING 分组分页与 SELECT DISTINCT 分页；
   * - GROUP BY 计数子查询自动精简内层投影为 SELECT 1，且当 total === 0 或 offset >= total 时直接短路跳过第二次重查询。
   */
  static async paginateRaw<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
    param: PageQuery,
    options: PaginateRawOptions = {},
  ): Promise<PageResult<R>> {
    const { page, pageSize, offset } = normalizePagination(param);

    const hasGroupBy =
      Array.isArray(qb.expressionMap.groupBys) &&
      qb.expressionMap.groupBys.length > 0;
    const hasHaving =
      Array.isArray(qb.expressionMap.havings) &&
      qb.expressionMap.havings.length > 0;
    const isDistinct =
      qb.expressionMap.selectDistinct === true ||
      (Array.isArray(qb.expressionMap.selectDistinctOn) &&
        qb.expressionMap.selectDistinctOn.length > 0);
    const hasPrimaryMetadata =
      Boolean(qb.expressionMap.mainAlias?.hasMetadata) &&
      qb.expressionMap.mainAlias!.metadata.primaryColumns.length > 0;

    const useSubQueryCount =
      options.countBySubQuery === true ||
      hasGroupBy ||
      hasHaving ||
      isDistinct ||
      (!hasPrimaryMetadata && qb.expressionMap.joinAttributes.length > 0);

    let total: number;
    if (useSubQueryCount) {
      const countQb = qb.clone();
      countQb
        .orderBy()
        .offset(undefined)
        .limit(undefined)
        .skip(undefined)
        .take(undefined)
        .setOption('disable-global-order');

      // 非 DISTINCT 的分组/普通子查询无需计算昂贵的 SUM/AVG/TO_CHAR 投影列，精简为 SELECT 1 即可精准计数
      if (!isDistinct) {
        countQb.select('1');
      }

      const [subSql, subParams] = countQb.getQueryAndParameters();
      const countSql = `SELECT COUNT(*) AS "cnt" FROM (${subSql}) "grp_cnt"`;
      const activeRunner = (qb as unknown as { queryRunner?: QueryRunner })
        .queryRunner;
      const countRows = await qb.connection.query(
        countSql,
        subParams,
        activeRunner,
      );

      total = Number(countRows?.[0]?.cnt ?? 0);
    } else {
      total = await qb.getCount();
    }

    if (total === 0 || offset >= total) {
      return { items: [], total, page, pageSize };
    }

    const dataQb = qb.clone().offset(offset).limit(pageSize);
    const items = (await dataQb.getRawMany()) as R[];

    return { items, total, page, pageSize };
  }
}
