import { Brackets, ObjectLiteral, SelectQueryBuilder, WhereExpressionBuilder } from 'typeorm';

export class WhereBuilder<T extends ObjectLiteral> {
  private paramIndex = 0;

  constructor(
    private readonly qb: SelectQueryBuilder<T> | WhereExpressionBuilder,
    private readonly prefix = 'p',
  ) {}

  private assertValidColumn(column: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(column)) {
      throw new Error(`Invalid SQL column name: ${column}`);
    }
  }

  private nextParam(column: string): string {
    this.assertValidColumn(column);
    const safeName = column.replace(/\./g, '_');
    return `${this.prefix}_${safeName}_${this.paramIndex++}`;
  }

  /** 过滤 undefined / null / 空白字符串，但保留 0 和 false */
  private hasValue(val: unknown): boolean {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    return true;
  }

  eq(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} = :${param}`, { [param]: val });
    }
    return this;
  }

  ne(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} != :${param}`, { [param]: val });
    }
    return this;
  }

  gt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} > :${param}`, { [param]: val });
    }
    return this;
  }

  gte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} >= :${param}`, { [param]: val });
    }
    return this;
  }

  lt(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} < :${param}`, { [param]: val });
    }
    return this;
  }

  lte(column: string, val: unknown): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} <= :${param}`, { [param]: val });
    }
    return this;
  }

  /** 全模糊 LIKE %val% */
  like(column: string, val?: string): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      const escaped = val!.trim().replace(/[%_]/g, '\\$&');
      this.qb.andWhere(`${column} LIKE :${param}`, { [param]: `%${escaped}%` });
    }
    return this;
  }

  /** 右模糊 LIKE val%（可命中前缀索引） */
  likeRight(column: string, val?: string): this {
    if (this.hasValue(val)) {
      const param = this.nextParam(column);
      const escaped = val!.trim().replace(/[%_]/g, '\\$&');
      this.qb.andWhere(`${column} LIKE :${param}`, { [param]: `${escaped}%` });
    }
    return this;
  }

  in(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} IN (:...${param})`, { [param]: vals });
    }
    return this;
  }

  notIn(column: string, vals?: unknown[]): this {
    if (Array.isArray(vals) && vals.length > 0) {
      const param = this.nextParam(column);
      this.qb.andWhere(`${column} NOT IN (:...${param})`, { [param]: vals });
    }
    return this;
  }

  /** 范围查询：支持单边或双边有值 */
  between(column: string, min?: unknown, max?: unknown): this {
    return this.gte(column, min).lte(column, max);
  }

  isNull(column: string): this {
    this.assertValidColumn(column);
    this.qb.andWhere(`${column} IS NULL`);
    return this;
  }

  isNotNull(column: string): this {
    this.assertValidColumn(column);
    this.qb.andWhere(`${column} IS NOT NULL`);
    return this;
  }

  /** 多字段 OR 关键字搜索：AND (col1 LIKE %kw% OR col2 LIKE %kw%) */
  keyword(columns: string[], kw?: string): this {
    if (this.hasValue(kw) && columns.length > 0) {
      const param = this.nextParam('keyword');
      const escaped = `%${kw!.trim().replace(/[%_]/g, '\\$&')}%`;

      this.qb.andWhere(
        new Brackets((subQb) => {
          columns.forEach((col, idx) => {
            this.assertValidColumn(col);
            if (idx === 0) {
              subQb.where(`${col} LIKE :${param}`, { [param]: escaped });
            } else {
              subQb.orWhere(`${col} LIKE :${param}`, { [param]: escaped });
            }
          });
        }),
      );
    }
    return this;
  }

  /**
   * 条件分支：满足特定前置条件（例如 status === 3）时才拼接子条件，可选 else 分支
   */
  when(
    condition: boolean | undefined | null,
    onTrue: (wb: this) => void,
    onFalse?: (wb: this) => void,
  ): this {
    if (Boolean(condition)) {
      onTrue(this);
    } else if (onFalse) {
      onFalse(this);
    }
    return this;
  }

  /**
   * 原生表达式分支：满足前置条件时拼接自定义 SQL（如跨列对比、数据库函数等）
   */
  rawWhen(
    condition: boolean | undefined | null,
    sql: string,
    params?: ObjectLiteral,
  ): this {
    if (Boolean(condition)) {
      this.qb.andWhere(sql, params);
    }
    return this;
  }
}
