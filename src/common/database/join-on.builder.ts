import { ObjectLiteral } from 'typeorm';

export type SqlCompareOperator = '=' | '!=' | '>' | '>=' | '<' | '<=';

const ALLOWED_OPERATORS = new Set<string>(['=', '!=', '>', '>=', '<', '<=']);

/**
 * 多条件 JOIN ON 链式构造器
 * 解决两个核心痛点：
 *  1. 多字段关联（如主外键 + 租户ID + 有效期区间）与关联表自身过滤（如 LEFT JOIN 时必须写在 ON 里的 is_deleted = 0）；
 *  2. 同一查询中多张关联表绑定同名参数（如多个表都判断 is_deleted = 0）时自动生成唯一占位符，防止参数互相覆盖。
 */
export class JoinOnBuilder {
  private readonly conditions: string[] = [];
  private readonly parameters: ObjectLiteral = {};

  constructor(
    private readonly nextIndex: () => number,
    private readonly joinMode: 'AND' | 'OR' = 'AND',
    private readonly prefix = 'jp',
  ) {}

  private assertValidColumn(column: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(column)) {
      throw new Error(`Invalid SQL column identifier in JOIN ON: ${column}`);
    }
  }

  private nextParam(column: string): string {
    this.assertValidColumn(column);
    const safeName = column.replace(/\./g, '_');
    return `${this.prefix}_${safeName}_${this.nextIndex()}`;
  }

  private hasValue(val: unknown): boolean {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    return true;
  }

  // ==================== 1. 字段 对比 字段 (表间关联键匹配) ====================

  /** 字段等于字段：leftCol = rightCol（如 shop.id = ord.shop_id） */
  eqCol(leftColumn: string, rightColumn: string): this {
    return this.compareCol(leftColumn, '=', rightColumn);
  }

  /** 字段不等于字段：leftCol != rightCol */
  neCol(leftColumn: string, rightColumn: string): this {
    return this.compareCol(leftColumn, '!=', rightColumn);
  }

  /** 字段间比较：支持 =, !=, >, >=, <, <=（如订单时间落在关联表生效区间内） */
  compareCol(leftColumn: string, op: SqlCompareOperator, rightColumn: string): this {
    this.assertValidColumn(leftColumn);
    this.assertValidColumn(rightColumn);
    if (!ALLOWED_OPERATORS.has(op)) {
      throw new Error(`Invalid SQL operator: ${op}`);
    }
    this.conditions.push(`${leftColumn} ${op} ${rightColumn}`);
    return this;
  }

  // ==================== 2. 字段 对比 参数值 (关联表过滤，自动参数化) ====================

  /** 字段等于参数值（为空自动忽略，保留 0 和 false） */
  eq(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} = :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  ne(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} != :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  gt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} > :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  gte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} >= :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  lt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} < :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  lte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} <= :${param}`);
      this.parameters[param] = val;
    }
    return this;
  }

  between(column: string, min?: unknown, max?: unknown): this {
    return this.gte(column, min).lte(column, max);
  }

  in(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} IN (:...${param})`);
      this.parameters[param] = vals;
    }
    return this;
  }

  notIn(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.conditions.push(`${column} NOT IN (:...${param})`);
      this.parameters[param] = vals;
    }
    return this;
  }

  isNull(column: string): this {
    this.assertValidColumn(column);
    this.conditions.push(`${column} IS NULL`);
    return this;
  }

  isNotNull(column: string): this {
    this.assertValidColumn(column);
    this.conditions.push(`${column} IS NOT NULL`);
    return this;
  }

  // ==================== 3. 动态分支、括号 OR 分组与原生表达式 ====================

  /** 满足前置业务条件时，才往 JOIN ON 中追加子条件 */
  when(
    condition: boolean | undefined | null,
    onTrue: (on: this) => void,
    onFalse?: (on: this) => void,
  ): this {
    if (Boolean(condition)) {
      onTrue(this);
    } else if (onFalse) {
      onFalse(this);
    }
    return this;
  }

  /**
   * 在 JOIN ON 中追加带括号的 OR 条件组：AND (cond1 OR cond2)
   */
  orGroup(factory: (subOn: JoinOnBuilder) => void): this {
    const subBuilder = new JoinOnBuilder(this.nextIndex, 'OR', this.prefix);
    factory(subBuilder);
    const built = subBuilder.build();
    if (built.condition) {
      this.conditions.push(`(${built.condition})`);
      Object.assign(this.parameters, built.parameters);
    }
    return this;
  }

  /** 追加原生 ON 条件片段 */
  raw(sql: string, params?: ObjectLiteral): this {
    if (sql && sql.trim() !== '') {
      this.conditions.push(sql);
      if (params) {
        Object.assign(this.parameters, params);
      }
    }
    return this;
  }

  /** 编译生成最终的 condition 字符串与绑定参数对象 */
  build(): { condition?: string; parameters?: ObjectLiteral } {
    if (this.conditions.length === 0) {
      return { condition: undefined, parameters: undefined };
    }
    const hasParams = Object.keys(this.parameters).length > 0;
    return {
      condition: this.conditions.join(` ${this.joinMode} `),
      parameters: hasParams ? this.parameters : undefined,
    };
  }
}
