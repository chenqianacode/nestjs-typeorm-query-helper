import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { SqlExpr } from './sql-expr.helper';

/**
 * GROUP BY 分组与 HAVING 集计过滤构造器（适配单表分组集计 & 多表关联分组集计）
 */
export class GroupHavingBuilder<T = any> {
  private paramIndex = 0;
  private hasGroupField = false;

  constructor(
    private readonly qb: SelectQueryBuilder<T>,
    private readonly prefix = 'hp',
  ) {}

  private assertValidIdentifier(name: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(name)) {
      throw new Error(`Invalid SQL column identifier in GROUP BY / HAVING: ${name}`);
    }
  }

  private resolveExpr(colOrExpr: string | SqlExpr): string {
    if (colOrExpr instanceof SqlExpr) {
      return colOrExpr.toSql();
    }
    this.assertValidIdentifier(colOrExpr);
    return colOrExpr;
  }

  private nextParam(): string {
    return `${this.prefix}_${this.paramIndex++}`;
  }

  private hasValue(val: unknown): boolean {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    return true;
  }

  /**
   * 1. 指定一个或多个 GROUP BY 分组维度（支持物理字段常量或 SqlExpr 如按日格式化表达式）
   * 示例：.fields(col(C.ALIAS, C.COL_ID), col(C.ALIAS, C.COL_NAME))
   */
  fields(...colsOrExprs: Array<string | SqlExpr>): this {
    for (const item of colsOrExprs) {
      const expr = this.resolveExpr(item);
      if (!this.hasGroupField) {
        this.qb.groupBy(expr);
        this.hasGroupField = true;
      } else {
        this.qb.addGroupBy(expr);
      }
    }
    return this;
  }

  // ==================== 2. HAVING 集计结果过滤 ====================

  havingEq(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} = :${param}`, { [param]: val });
    }
    return this;
  }

  havingNe(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} != :${param}`, { [param]: val });
    }
    return this;
  }

  havingGt(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} > :${param}`, { [param]: val });
    }
    return this;
  }

  havingGte(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} >= :${param}`, { [param]: val });
    }
    return this;
  }

  havingLt(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} < :${param}`, { [param]: val });
    }
    return this;
  }

  havingLte(aggExpr: SqlExpr | string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam();
      this.qb.andHaving(`${this.resolveExpr(aggExpr)} <= :${param}`, { [param]: val });
    }
    return this;
  }

  havingBetween(aggExpr: SqlExpr | string, min?: unknown, max?: unknown): this {
    return this.havingGte(aggExpr, min).havingLte(aggExpr, max);
  }

  /** 满足前置业务条件时，才往 HAVING 中追加过滤条件 */
  havingWhen(
    condition: boolean | undefined | null,
    onTrue: (ghb: this) => void,
    onFalse?: (ghb: this) => void,
  ): this {
    if (Boolean(condition)) {
      onTrue(this);
    } else if (onFalse) {
      onFalse(this);
    }
    return this;
  }

  /** 原生 HAVING 条件片段 */
  havingRaw(
    condition: boolean | undefined | null,
    sql: string,
    params?: ObjectLiteral,
  ): this {
    if (Boolean(condition)) {
      this.qb.andHaving(sql, params);
    }
    return this;
  }
}
