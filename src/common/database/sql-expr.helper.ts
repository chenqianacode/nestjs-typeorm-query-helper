/**
 * PostgreSQL / 标准 SQL 常用日期格式化模板常量（兼容 LaKeel Cloud 日系/通用企业项目格式）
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

/** 允许通过 CAST 转换的安全 SQL 类型白名单（防止通过类型参数注入 SQL） */
export type AllowedSqlCastType =
  | 'INTEGER'
  | 'BIGINT'
  | 'NUMERIC'
  | 'DOUBLE PRECISION'
  | 'TEXT'
  | 'VARCHAR'
  | 'BOOLEAN'
  | 'DATE'
  | 'TIMESTAMP';

const ALLOWED_CAST_TYPES = new Set<string>([
  'INTEGER',
  'BIGINT',
  'NUMERIC',
  'DOUBLE PRECISION',
  'TEXT',
  'VARCHAR',
  'BOOLEAN',
  'DATE',
  'TIMESTAMP',
]);

/**
 * SELECT 基础 SQL 函数与集計（聚合）表达式包装器（针对 PostgreSQL + TypeORM 0.2.45 优化，支持函数嵌套组合）
 */
export class SqlExpr {
  private constructor(private readonly expression: string) {}

  toSql(): string {
    return this.expression;
  }

  private static assertValidIdentifier(name: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(name)) {
      throw new Error(`Invalid SQL column identifier: ${name}`);
    }
  }

  private static resolveOperand(colOrExpr: string | SqlExpr): string {
    if (colOrExpr instanceof SqlExpr) {
      return colOrExpr.toSql();
    }
    this.assertValidIdentifier(colOrExpr);
    return colOrExpr;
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

  // ==================== 1. 时间 / 日期格式化 ====================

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

  // ==================== 2. 类型转换 (解决 PG getRawMany 数字变 string 痛点) ====================

  static cast(colOrExpr: string | SqlExpr, targetType: AllowedSqlCastType): SqlExpr {
    if (!ALLOWED_CAST_TYPES.has(targetType)) {
      throw new Error(`Unsupported SQL CAST target type: ${targetType}`);
    }
    const target = this.resolveOperand(colOrExpr);
    return new SqlExpr(`CAST(${target} AS ${targetType})`);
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

  static toBoolean(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'BOOLEAN');
  }

  static toDate(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'DATE');
  }

  // ==================== 3. 空值处理与字符串/数值函数 ====================

  static coalesce(
    colOrExpr: string | SqlExpr,
    fallbackValue: string | number | boolean,
  ): SqlExpr {
    const target = this.resolveOperand(colOrExpr);
    const fallback = this.escapeLiteral(fallbackValue);
    return new SqlExpr(`COALESCE(${target}, ${fallback})`);
  }

  static coalesceCols(...colsOrExprs: Array<string | SqlExpr>): SqlExpr {
    if (colsOrExprs.length === 0) {
      throw new Error('coalesceCols requires at least one column');
    }
    const args = colsOrExprs.map((item) => this.resolveOperand(item)).join(', ');
    return new SqlExpr(`COALESCE(${args})`);
  }

  static concatWs(separator: string, ...colsOrExprs: Array<string | SqlExpr>): SqlExpr {
    if (colsOrExprs.length === 0) {
      throw new Error('concatWs requires at least one column');
    }
    const safeSep = this.escapeLiteral(separator);
    const args = colsOrExprs.map((item) => this.resolveOperand(item)).join(', ');
    return new SqlExpr(`CONCAT_WS(${safeSep}, ${args})`);
  }

  static round(colOrExpr: string | SqlExpr, scale = 2): SqlExpr {
    if (!Number.isInteger(scale) || scale < 0) {
      throw new Error(`Invalid ROUND scale: ${scale}`);
    }
    const target = this.resolveOperand(colOrExpr);
    return new SqlExpr(`ROUND(CAST(${target} AS NUMERIC), ${scale})`);
  }

  static upper(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`UPPER(${this.resolveOperand(colOrExpr)})`);
  }

  static lower(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`LOWER(${this.resolveOperand(colOrExpr)})`);
  }

  static trim(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`TRIM(${this.resolveOperand(colOrExpr)})`);
  }

  // ==================== 4. 集計（聚合）函数：单表集计 & 多表集计通用 ====================

  /** 原始 COUNT（注：PostgreSQL 下默认返回 bigint 字符串，通常更推荐直接用 countInt） */
  static count(column = '*', distinct = false): SqlExpr {
    if (column !== '*') {
      this.assertValidIdentifier(column);
    }
    const inner = distinct && column !== '*' ? `DISTINCT ${column}` : column;
    return new SqlExpr(`COUNT(${inner})`);
  }

  /** 【推荐】计数并自动转为 JS number：CAST(COUNT(...) AS INTEGER) */
  static countInt(column = '*', distinct = false): SqlExpr {
    return this.toInt(this.count(column, distinct));
  }

  /** 原始 SUM */
  static sum(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`SUM(${this.resolveOperand(colOrExpr)})`);
  }

  /** 【推荐】求和（空集自动兜底为 0 并转为 JS 整数 number）：CAST(COALESCE(SUM(col), 0) AS INTEGER) */
  static sumInt(colOrExpr: string | SqlExpr): SqlExpr {
    return this.toInt(this.coalesce(this.sum(colOrExpr), 0));
  }

  /** 【推荐】求和（空集自动兜底为 0 并转为 JS 浮点 number）：CAST(COALESCE(SUM(col), 0) AS DOUBLE PRECISION) */
  static sumFloat(colOrExpr: string | SqlExpr): SqlExpr {
    return this.toFloat(this.coalesce(this.sum(colOrExpr), 0));
  }

  /** 原始 AVG */
  static avg(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`AVG(${this.resolveOperand(colOrExpr)})`);
  }

  /** 【推荐】求平均值（保留指定小数位，空集兜底 0 并转为 JS number） */
  static avgFloat(colOrExpr: string | SqlExpr, scale = 2): SqlExpr {
    return this.toFloat(this.coalesce(this.round(this.avg(colOrExpr), scale), 0));
  }

  static max(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`MAX(${this.resolveOperand(colOrExpr)})`);
  }

  static min(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`MIN(${this.resolveOperand(colOrExpr)})`);
  }

  /**
   * 条件计数集计（一条 SQL 同时统计多种状态笔数，无需查多次数据库）
   * 示例：SqlExpr.countIntWhen(`${col(O.ALIAS, O.COL_STATUS)} = 3`) => 统计已退款订单笔数
   */
  static countIntWhen(trustedConditionSql: string): SqlExpr {
    return new SqlExpr(`CAST(COUNT(CASE WHEN ${trustedConditionSql} THEN 1 END) AS INTEGER)`);
  }

  /**
   * 条件金额/浮点求和集计（一条 SQL 同时统计特定状态下的金额合计）
   * 示例：SqlExpr.sumFloatWhen(`${col(O.ALIAS, O.COL_STATUS)} = 1`, col(O.ALIAS, O.COL_AMOUNT))
   */
  static sumFloatWhen(
    trustedConditionSql: string,
    valueColOrExpr: string | SqlExpr,
  ): SqlExpr {
    const valSql = this.resolveOperand(valueColOrExpr);
    return new SqlExpr(
      `CAST(COALESCE(SUM(CASE WHEN ${trustedConditionSql} THEN ${valSql} ELSE 0 END), 0) AS DOUBLE PRECISION)`,
    );
  }

  /**
   * 条件整数求和集计
   */
  static sumIntWhen(
    trustedConditionSql: string,
    valueColOrExpr: string | SqlExpr,
  ): SqlExpr {
    const valSql = this.resolveOperand(valueColOrExpr);
    return new SqlExpr(
      `CAST(COALESCE(SUM(CASE WHEN ${trustedConditionSql} THEN ${valSql} ELSE 0 END), 0) AS INTEGER)`,
    );
  }

  /**
   * PostgreSQL 多行文本合并集计：STRING_AGG(CAST(col AS TEXT), delimiter)
   */
  static stringAgg(
    colOrExpr: string | SqlExpr,
    delimiter = ',',
    distinct = false,
  ): SqlExpr {
    const target = this.resolveOperand(colOrExpr);
    const safeDelim = this.escapeLiteral(delimiter);
    const distinctPrefix = distinct ? 'DISTINCT ' : '';
    return new SqlExpr(`STRING_AGG(${distinctPrefix}CAST(${target} AS TEXT), ${safeDelim})`);
  }

  /**
   * 复杂受信任原生表达式兜底（如多层 CASE WHEN ... END）
   * 警告：严禁将未经校验的前端用户输入直接拼入 raw 字符串！
   */
  static raw(trustedSql: string): SqlExpr {
    return new SqlExpr(trustedSql);
  }
}
