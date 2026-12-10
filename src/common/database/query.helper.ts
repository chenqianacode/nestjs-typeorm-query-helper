import { EntityManager, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { BasePageParam, SortType } from '../request/base-page.request';
import { GroupHavingBuilder } from './group-having.builder';
import { JoinSelectBuilder } from './join-select.builder';
import { DateFormat, SqlExpr } from './sql-expr.helper';
import { WhereBuilder } from './where.builder';
import { WriteBuilder, WritePartialEntity } from './write.builder';

export { DateFormat, SqlExpr, WritePartialEntity };

export interface SortRule {
  key: string;                    // 前端传入的 sortKey 名称，例如 'num' 或集计列 'totalAmount'
  column: string | SqlExpr;       // 带别名的真实字段常量或集计表达式 SqlExpr
  defaultOrder: SortType;
}

/**
 * 无侵入式组合查询、集計（聚合）与增删改助手（精确适配 LaKeel Cloud 2.1.* + TypeORM 0.2.45 + PostgreSQL）
 */
export class QueryHelper {
  /** SELECT 基础函数与集计表达式快捷入口 */
  static readonly expr = SqlExpr;

  /**
   * 0. 零继承字段别名拼装工具（省去每个 Repository 重复编写 col 方法，同时不占用 extends 继承位）
   */
  static col(alias: string, column: string): string {
    return `${alias}.${column}`;
  }

  /**
   * 1. 开启链式 SELECT & JOIN（含子查询预集计 leftJoinSubQuery）构造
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

  /** 3. 开启链式 GROUP BY 分组与 HAVING 集计结果过滤构造（单表/多表集计通用） */
  static groupBy<T = any>(qb: SelectQueryBuilder<T>): GroupHavingBuilder<T> {
    return new GroupHavingBuilder(qb);
  }

  /** 4. 开启安全增删改构造（支持传入事务 EntityManager，内置非空 WHERE 铁闸与 PG 分片批量写入） */
  static write<TEntity extends ObjectLiteral>(
    repo: Repository<TEntity>,
    manager?: EntityManager,
  ): WriteBuilder<TEntity> {
    return new WriteBuilder<TEntity>(repo, manager);
  }

  /**
   * 5. 优先级置顶重排（支持普通列与集计函数列 SqlExpr 参与排序）：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方（自动去重）。
   */
  static applyPrioritySort<T = any>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
    defaultRules: SortRule[],
    extraAllowedColumns: Record<string, string | SqlExpr> = {},
  ): SelectQueryBuilder<T> {
    const resolveCol = (c: string | SqlExpr): string =>
      c instanceof SqlExpr ? c.toSql() : c;

    const columnMap = new Map<string, string>();
    defaultRules.forEach((r) => columnMap.set(r.key, resolveCol(r.column)));
    Object.entries(extraAllowedColumns).forEach(([k, col]) =>
      columnMap.set(k, resolveCol(col)),
    );

    const finalSorts: Array<{ column: string; order: SortType }> = [];

    const normalizedOrder =
      param.sortType?.toUpperCase() === SortType.ASC ? SortType.ASC : SortType.DESC;

    if (param.sortKey && columnMap.has(param.sortKey)) {
      finalSorts.push({
        column: columnMap.get(param.sortKey)!,
        order: param.sortType ? normalizedOrder : SortType.DESC,
      });
    }

    for (const rule of defaultRules) {
      if (rule.key !== param.sortKey) {
        finalSorts.push({
          column: resolveCol(rule.column),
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
   * 6. 获取单行平铺结果（常用于全表无 GROUP BY 单表/多表总计栏，解决 TypeORM 0.2.45 getRawOne 无泛型问题）
   */
  static async getRawOne<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
  ): Promise<R | undefined> {
    const row = await qb.getRawOne();
    return (row as R) ?? undefined;
  }

  /**
   * 7. 获取不分页的多行平铺结果（常用于固定维度的报表集计，如按状态统计）
   */
  static async getRawMany<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
  ): Promise<R[]> {
    return (await qb.getRawMany()) as R[];
  }

  /**
   * 8. 平铺投影分页（自动兼容普通多表列表分页 & 带 GROUP BY + HAVING 的分组集计分页！）
   *  - 无 GROUP BY 时：走 TypeORM 0.2.45 原生 qb.getCount()；
   *  - 有 GROUP BY 时：0.2.45 原生 getCount() 会丢失分组导致总数错误，此处自动克隆并复用当前 qb.queryRunner
   *    通过子查询 SELECT COUNT(*) FROM (<grouped_query>) 精准统计分组后的总组数（100% 保留框架事务与多租户上下文）。
   */
  static async paginateRaw<R = any, T = any>(
    qb: SelectQueryBuilder<T>,
    param: BasePageParam,
  ): Promise<[R[], number]> {
    const page = Number(param.page) > 0 ? Number(param.page) : 1;
    const pageSize = Number(param.pageSize) > 0 ? Number(param.pageSize) : 20;
    const offset = (page - 1) * pageSize;

    let total: number;
    const hasGroupBy =
      Array.isArray(qb.expressionMap.groupBys) &&
      qb.expressionMap.groupBys.length > 0;

    if (hasGroupBy) {
      const subQb = qb.clone();
      subQb.expressionMap.orderBys = {};
      subQb.offset(undefined);
      subQb.limit(undefined);

      // TypeORM 0.2.45 在 PostgreSQL 下 getQuery() 已编译为 $1, $2 位置占位符，
      // 必须使用 getQueryAndParameters() 取出位置参数数组并在同一 queryRunner / connection 上执行
      const [subSql, subParams] = subQb.getQueryAndParameters();
      const countSql = `SELECT COUNT(*) AS "cnt" FROM (${subSql}) "grp_cnt"`;
      const countRows = qb.queryRunner
        ? await qb.queryRunner.query(countSql, subParams)
        : await qb.connection.query(countSql, subParams);

      total = Number(countRows?.[0]?.cnt ?? 0);
    } else {
      total = await qb.getCount();
    }

    const rawItems = (await qb.offset(offset).limit(pageSize).getRawMany()) as R[];

    return [rawItems, total];
  }

  /**
   * 9. 实体映射安全分页（适用于 Entity 驼峰属性查询 + 一对多关联，使用 skip/take + getManyAndCount）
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
