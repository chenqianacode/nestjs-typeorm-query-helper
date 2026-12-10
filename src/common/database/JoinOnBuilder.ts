import { ObjectLiteral } from 'typeorm';
import {
  BaseConditionBuilder,
  ConditionCore,
  SqlCompareOperator,
} from './ConditionCore';

/**
 * 多条件 JOIN ON 链式构造器（与整个 QueryBuilder 共享参数计数器，跨多张关联表参数绝不冲突）
 */
export class JoinOnBuilder extends BaseConditionBuilder<string> {
  private readonly conditions: string[] = [];
  private readonly parameters: ObjectLiteral = {};

  constructor(qbKey: object, prefix = 'j') {
    const conditions: string[] = [];
    const parameters: ObjectLiteral = {};
    super(
      new ConditionCore(qbKey, prefix, (sql, params) => {
        conditions.push(sql);
        if (params) {
          Object.assign(parameters, params);
        }
      }),
    );
    this.conditions = conditions;
    this.parameters = parameters;
  }

  eqCol(leftColumn: string, rightColumn: string): this {
    return this.compareCol(leftColumn, '=', rightColumn);
  }

  neCol(leftColumn: string, rightColumn: string): this {
    return this.compareCol(leftColumn, '!=', rightColumn);
  }

  compareCol(leftColumn: string, op: SqlCompareOperator, rightColumn: string): this {
    if (!leftColumn?.trim() || !rightColumn?.trim()) {
      throw new Error('[JoinOnBuilder] compareCol requires non-empty column operands.');
    }
    this.conditions.push(`${leftColumn} ${op} ${rightColumn}`);
    return this;
  }

  like(column: string, val?: string): this {
    this.core.likePattern(column, val, 'contains', false);
    return this;
  }

  likeRight(column: string, val?: string): this {
    this.core.likePattern(column, val, 'right', false);
    return this;
  }

  ilike(column: string, val?: string): this {
    this.core.likePattern(column, val, 'contains', true);
    return this;
  }

  ilikeRight(column: string, val?: string): this {
    this.core.likePattern(column, val, 'right', true);
    return this;
  }

  build(): { condition?: string; parameters?: ObjectLiteral } {
    if (this.conditions.length === 0) {
      return { condition: undefined, parameters: undefined };
    }
    const hasParams = Object.keys(this.parameters).length > 0;
    return {
      condition: this.conditions.join(' AND '),
      parameters: hasParams ? this.parameters : undefined,
    };
  }
}
