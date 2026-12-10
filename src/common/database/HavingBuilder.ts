import { SelectQueryBuilder } from 'typeorm';
import {
  BaseConditionBuilder,
  ConditionCore,
  resolveSqlOperand,
} from './ConditionCore';
import { SqlExpr } from './SqlExprHelper';

/**
 * GROUP BY 分组与 HAVING 集计过滤构造器（继承 BaseConditionBuilder，保持统一的比较方法集）
 */
export class HavingBuilder<T = any> extends BaseConditionBuilder<SqlExpr | string> {
  constructor(private readonly qb: SelectQueryBuilder<T>, prefix = 'h') {
    super(
      new ConditionCore(qb, prefix, (sql, params) => qb.andHaving(sql, params)),
    );
  }

  /**
   * 追加一个或多个 GROUP BY 分组维度（若 qb 已有 groupBys 则自动走 addGroupBy，不会误清空既有分组）
   */
  fields(...colsOrExprs: Array<string | SqlExpr>): this {
    for (const item of colsOrExprs) {
      const expr = resolveSqlOperand(item);
      const hasExisting =
        Array.isArray(this.qb.expressionMap.groupBys) &&
        this.qb.expressionMap.groupBys.length > 0;
      if (!hasExisting) {
        this.qb.groupBy(expr);
      } else {
        this.qb.addGroupBy(expr);
      }
    }
    return this;
  }
}
