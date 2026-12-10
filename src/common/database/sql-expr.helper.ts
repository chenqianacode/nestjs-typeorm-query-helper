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
 * SELECT 基础 SQL 函数表达式包装器（针对 PostgreSQL + TypeORM 0.2.45 优化，支持函数嵌套组合）
 * 用于配合 JoinSelectBuilder.selectColumnsAs<RepositoryVo>({ ... }) 安全输出计算列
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

  /** 解析入参：支持传入带别名的字段名（如 'ord.amount'）或嵌套的 SqlExpr */
  private static resolveOperand(colOrExpr: string | SqlExpr): string {
    if (colOrExpr instanceof SqlExpr) {
      return colOrExpr.toSql();
    }
    this.assertValidIdentifier(colOrExpr);
    return colOrExpr;
  }

  /** 安全转义 SQL 字面量（仅用于固定默认值，如 COALESCE 兜底常量或格式化模板） */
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

  /**
   * PostgreSQL 时间格式化 (TO_CHAR)
   * @param colOrExpr 字段或表达式，如 col(O.ALIAS, O.COL_CREATED_AT)
   * @param format 格式模板，默认 'YYYY-MM-DD HH24:MI:SS'（可使用 DateFormat 常量）
   * @param timeZone 可选时区转换，如 'Asia/Tokyo' 或 'Asia/Shanghai'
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

  // ==================== 2. 类型转换 (解决 PG getRawMany 数字变 string 痛点) ====================

  /** 通用白名单类型转换 CAST(col AS TYPE) */
  static cast(colOrExpr: string | SqlExpr, targetType: AllowedSqlCastType): SqlExpr {
    if (!ALLOWED_CAST_TYPES.has(targetType)) {
      throw new Error(`Unsupported SQL CAST target type: ${targetType}`);
    }
    const target = this.resolveOperand(colOrExpr);
    return new SqlExpr(`CAST(${target} AS ${targetType})`);
  }

  /** 转为整数 INTEGER（解决 PG bigint / count 在 getRawMany 中返回 string 的问题） */
  static toInt(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'INTEGER');
  }

  /** 转为浮点数 DOUBLE PRECISION（解决 PG numeric / decimal 金额在 getRawMany 中返回 string 的问题） */
  static toFloat(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'DOUBLE PRECISION');
  }

  /** 转为字符串 TEXT */
  static toText(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'TEXT');
  }

  /** 转为布尔值 BOOLEAN */
  static toBoolean(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'BOOLEAN');
  }

  /** 转为日期 DATE */
  static toDate(colOrExpr: string | SqlExpr): SqlExpr {
    return this.cast(colOrExpr, 'DATE');
  }

  // ==================== 3. 空值处理与数值/字符串函数 ====================

  /**
   * 空值默认值兜底：COALESCE(col, fallbackLiteral)
   * 支持与类型转换嵌套：SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0))
   */
  static coalesce(
    colOrExpr: string | SqlExpr,
    fallbackValue: string | number | boolean,
  ): SqlExpr {
    const target = this.resolveOperand(colOrExpr);
    const fallback = this.escapeLiteral(fallbackValue);
    return new SqlExpr(`COALESCE(${target}, ${fallback})`);
  }

  /** 多列顺次非空取值：COALESCE(col1, col2, ...) */
  static coalesceCols(...colsOrExprs: Array<string | SqlExpr>): SqlExpr {
    if (colsOrExprs.length === 0) {
      throw new Error('coalesceCols requires at least one column');
    }
    const args = colsOrExprs.map((item) => this.resolveOperand(item)).join(', ');
    return new SqlExpr(`COALESCE(${args})`);
  }

  /**
   * 多列带分隔符安全拼接：CONCAT_WS(sep, col1, col2, ...)
   * 在 PostgreSQL 中会自动跳过 NULL 列，避免 `||` 拼接遇到 NULL 整列变 NULL
   */
  static concatWs(separator: string, ...colsOrExprs: Array<string | SqlExpr>): SqlExpr {
    if (colsOrExprs.length === 0) {
      throw new Error('concatWs requires at least one column');
    }
    const safeSep = this.escapeLiteral(separator);
    const args = colsOrExprs.map((item) => this.resolveOperand(item)).join(', ');
    return new SqlExpr(`CONCAT_WS(${safeSep}, ${args})`);
  }

  /** 四舍五入保留小数位：ROUND(CAST(col AS NUMERIC), scale) */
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

  // ==================== 4. 聚合函数与自定义原生表达式兜底 ====================

  static count(column = '*', distinct = false): SqlExpr {
    if (column !== '*') {
      this.assertValidIdentifier(column);
    }
    const inner = distinct && column !== '*' ? `DISTINCT ${column}` : column;
    return new SqlExpr(`COUNT(${inner})`);
  }

  static sum(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`SUM(${this.resolveOperand(colOrExpr)})`);
  }

  static max(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`MAX(${this.resolveOperand(colOrExpr)})`);
  }

  static min(colOrExpr: string | SqlExpr): SqlExpr {
    return new SqlExpr(`MIN(${this.resolveOperand(colOrExpr)})`);
  }

  /**
   * 复杂受信任原生表达式兜底（如 CASE WHEN ... END）
   * 警告：严禁将未经校验的前端用户输入直接拼入 raw 字符串！
   */
  static raw(trustedSql: string): SqlExpr {
    return new SqlExpr(trustedSql);
  }
}
