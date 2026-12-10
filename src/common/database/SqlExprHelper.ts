/**
 * PostgreSQL / 标准 SQL 常用日期格式化模板常量
 */
export const DateFormat = {
  DATETIME: 'YYYY-MM-DD HH24:MI:SS',
  DATE: 'YYYY-MM-DD',
  DATETIME_SLASH: 'YYYY/MM/DD HH24:MI:SS',
  DATE_SLASH: 'YYYY/MM/DD',
  YEAR_MONTH: 'YYYY-MM',
  YEAR_MONTH_SLASH: 'YYYY/MM',
  TIME: 'HH24:MI:SS',
} as const;

export type SqlCastType =
  | 'INTEGER'
  | 'BIGINT'
  | 'NUMERIC'
  | 'DOUBLE PRECISION'
  | 'TEXT'
  | 'VARCHAR'
  | 'BOOLEAN'
  | 'DATE'
  | 'TIMESTAMP'
  | 'TIMESTAMPTZ';

const DEFAULT_DECIMAL_SCALE = 2;

/**
 * SELECT 基础 SQL 函数与集計（聚合）表达式包装器（针对 PostgreSQL + TypeORM 0.2.45 优化，支持嵌套组合）
 */
export class SqlExpr {
  private constructor(private readonly expression: string) {}

  toSql(): string {
    return this.expression;
  }

  private static resolveOperand(colOrExpr: string | SqlExpr): string {
    return colOrExpr instanceof SqlExpr ? colOrExpr.toSql() : colOrExpr;
  }

  private static assertValidScale(scale: number): void {
    if (!Number.isInteger(scale) || scale < 0) {
      throw new Error(`Invalid SQL decimal scale: ${scale}`);
    }
  }

  private static escapeLiteral(val: string | number | boolean): string {
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new Error(`Invalid SQL numeric literal: ${val}`);
      }
      return String(val);
    }
    if (typeof val === 'boolean') {
      return val ? 'TRUE' : 'FALSE';
    }
    return `'${val.replace(/'/g, "''")}'`;
  }

  // ==================== 1. 时间格式化 & 类型转换 ====================

  /**
   * 格式化时间戳列为字符串。
   * 注意：传入 timeZone 时，目标列应为 TIMESTAMPTZ（带时区时间戳），以保证 AT TIME ZONE 按目标时区正确换算。
   */
  static formatDate(
    colOrExpr: string | SqlExpr,
    format: string = DateFormat.DATETIME,
    timeZone?: string,
  ): SqlExpr {
    const target = this.resolveOperand(colOrExpr);
    const safeFormat = this.escapeLiteral(format);
    if (timeZone) {
      const safeTz = this.escapeLiteral(timeZone);
      return new SqlExpr(`TO_CHAR(${target} AT TIME ZONE ${safeTz}, ${safeFormat})`);
    }
    return new SqlExpr(`TO_CHAR(${target}, ${safeFormat})`);
  }

  static cast(colOrExpr: string | SqlExpr, targetType: SqlCastType): SqlExpr {
    return new SqlExpr(`CAST(${this.resolveOperand(colOrExpr)} AS ${targetType})`);
  }

  static toInt(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'INTEGER');
  }

  static toFloat(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'DOUBLE PRECISION');
  }

  static toText(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'TEXT');
  }

  /**
   * 金额/十进制列安全转 JS number：先在精确 NUMERIC 域按指定小数位四舍五入，再转为 DOUBLE PRECISION 供 pg 驱动解析为 number
   */
  static toMoney(
    colOrExpr: string | SqlExpr,
    scale: number = DEFAULT_DECIMAL_SCALE,
  ): SqlExpr {
    return this.toFloat(this.round(this.coalesce(colOrExpr, 0), scale));
  }

  static coalesce(
    colOrExpr: string | SqlExpr,
    fallbackValue: string | number | boolean,
  ): SqlExpr {
    return new SqlExpr(
      `COALESCE(${this.resolveOperand(colOrExpr)}, ${this.escapeLiteral(fallbackValue)})`,
    );
  }

  static round(
    colOrExpr: string | SqlExpr,
    scale: number = DEFAULT_DECIMAL_SCALE,
  ): SqlExpr {
    this.assertValidScale(scale);
    return new SqlExpr(
      `ROUND(CAST(${this.resolveOperand(colOrExpr)} AS NUMERIC), ${scale})`,
    );
  }

  // ==================== 2. 集計（聚合）函数 ====================

  static count(column = '*', distinct = false): SqlExpr {
    const inner = distinct && column !== '*' ? `DISTINCT ${column}` : column;
    return new SqlExpr(`COUNT(${inner})`);
  }

  /** 计数并转为 JS number：CAST(COUNT(...) AS INTEGER) */
  static countInt(column = '*', distinct = false): SqlExpr {
    return this.toInt(this.count(column, distinct));
  }

  static sum(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`SUM(${this.resolveOperand(colOrExpr)})`);
  }

  /** 整数求和（32 位整型范围，空集兜底 0 并转为 JS number） */
  static sumInt(colOrExpr: string | SqlExpr): SqlExpr {
    return this.toInt(this.coalesce(this.sum(colOrExpr), 0));
  }

  /**
   * 金额/十进制精确求和：先在 PostgreSQL NUMERIC 精确十进制域完成 SUM + ROUND，
   * 再转为 JS number，避免二进制浮点累加尾差
   */
  static sumMoney(
    colOrExpr: string | SqlExpr,
    scale: number = DEFAULT_DECIMAL_SCALE,
  ): SqlExpr {
    return this.toFloat(this.round(this.coalesce(this.sum(colOrExpr), 0), scale));
  }

  /** 通用浮点求和（兼容非固定小数位指标） */
  static sumFloat(colOrExpr: string | SqlExpr): SqlExpr {
    return this.toFloat(this.coalesce(this.sum(colOrExpr), 0));
  }

  static avg(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`AVG(${this.resolveOperand(colOrExpr)})`);
  }

  /** 平均值（在 NUMERIC 域保留指定小数位，空集兜底 0 并转为 JS number） */
  static avgMoney(
    colOrExpr: string | SqlExpr,
    scale: number = DEFAULT_DECIMAL_SCALE,
  ): SqlExpr {
    return this.toFloat(this.coalesce(this.round(this.avg(colOrExpr), scale), 0));
  }

  /**
   * 条件计数集计（安全相等匹配）：
   * 示例：SqlExpr.countIntEq(ORD.STATUS, OrderStatus.REFUNDED)
   */
  static countIntEq(
    colOrExpr: string | SqlExpr,
    matchValue: string | number | boolean,
  ): SqlExpr {
    const col = this.resolveOperand(colOrExpr);
    const val = this.escapeLiteral(matchValue);
    return new SqlExpr(`CAST(COUNT(CASE WHEN ${col} = ${val} THEN 1 END) AS INTEGER)`);
  }

  /**
   * 条件金额精确求和集计（先在 NUMERIC 域完成条件 SUM + ROUND，再转 JS number）：
   * 示例：SqlExpr.sumMoneyEq(ORD.STATUS, OrderStatus.PAID, ORD.AMOUNT)
   */
  static sumMoneyEq(
    filterColOrExpr: string | SqlExpr,
    matchValue: string | number | boolean,
    valueColOrExpr: string | SqlExpr,
    scale: number = DEFAULT_DECIMAL_SCALE,
  ): SqlExpr {
    this.assertValidScale(scale);
    const filterCol = this.resolveOperand(filterColOrExpr);
    const matchLit = this.escapeLiteral(matchValue);
    const valSql = this.resolveOperand(valueColOrExpr);
    return new SqlExpr(
      `CAST(ROUND(CAST(COALESCE(SUM(CASE WHEN ${filterCol} = ${matchLit} THEN ${valSql} ELSE 0 END), 0) AS NUMERIC), ${scale}) AS DOUBLE PRECISION)`,
    );
  }

  /**
   * 受信任复杂原生表达式兜底（警告：严禁拼入未经校验的用户输入）
   */
  static raw(trustedSql: string): SqlExpr {
    if (!trustedSql || trustedSql.trim() === '') {
      throw new Error('SqlExpr.raw received empty SQL expression');
    }
    return new SqlExpr(trustedSql);
  }
}
