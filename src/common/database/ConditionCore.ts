import { ObjectLiteral } from 'typeorm';
import { SqlExpr } from './SqlExprHelper';

export type SqlCompareOperator = '=' | '!=' | '>' | '>=' | '<' | '<=';

/**
 * 绑定在单个 QueryBuilder 实例上的全局递增参数计数器：
 * 确保同一 qb 多次调用 QueryHelper.where(qb) / groupBy(qb) / 多表 JOIN 时，参数名绝不冲突覆盖。
 */
const qbParamCounters = new WeakMap<object, number>();

export function nextQbParamIndex(qbKey: object): number {
  const current = qbParamCounters.get(qbKey) ?? 0;
  qbParamCounters.set(qbKey, current + 1);
  return current;
}

/**
 * 校验过滤值是否有效：
 * - 若传入 NaN / Infinity / -Infinity，无论读写模式一律立即抛错阻断（防止 PostgreSQL NUMERIC 将 NaN 视为大于一切数值导致异常全匹配）
 * - undefined / null / 纯空白字符串视为无过滤值
 */
export function hasFilterValue(val: unknown, targetLabel = 'unknown'): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'number' && !Number.isFinite(val)) {
    throw new Error(
      `[ConditionCore] Non-finite numeric value (${String(val)}) is forbidden for condition "${targetLabel}".`,
    );
  }
  if (typeof val === 'string' && val.trim() === '') return false;
  return true;
}

/**
 * 统一转义 PostgreSQL LIKE / ILIKE 模式中的通配符（\、%、_），不篡改非空输入自身的首尾空格
 */
export function escapeLikeValue(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

export function resolveSqlOperand(colOrExpr: string | SqlExpr): string {
  return colOrExpr instanceof SqlExpr ? colOrExpr.toSql() : colOrExpr;
}

export type ConditionSink = (sql: string, params?: ObjectLiteral) => void;

export interface ConditionCoreOptions {
  strict?: boolean;
  /** 可选列名归一化钩子（如 WriteHelper 用于校验并剥离主表前缀、记录受约束物理列） */
  normalizeColumn?: (column: string) => { sqlColumn: string; rawColumnName?: string };
}

/**
 * 通用比较条件构造核心
 * - strict = false（默认，读查询）：入参为 undefined / null / '' 时自动跳过；
 * - strict = true（写操作 WHERE）：入参为空时直接抛错阻断，并精确记录已绑定的物理列名供多租户安全校验。
 */
export class ConditionCore {
  readonly constrainedColumns = new Set<string>();
  private readonly strict: boolean;
  private readonly normalizeColumn?: ConditionCoreOptions['normalizeColumn'];

  constructor(
    readonly qbKey: object,
    readonly prefix: string,
    private readonly sink: ConditionSink,
    options: ConditionCoreOptions = {},
  ) {
    this.strict = options.strict ?? false;
    this.normalizeColumn = options.normalizeColumn;
  }

  get isStrict(): boolean {
    return this.strict;
  }

  allocParam(label = 'p'): string {
    const clean = label.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'p';
    return `${this.prefix}_${clean}_${nextQbParamIndex(this.qbKey)}`;
  }

  resolveTarget(target: string | SqlExpr): string {
    if (target instanceof SqlExpr) {
      return target.toSql();
    }
    if (this.normalizeColumn) {
      const normalized = this.normalizeColumn(target);
      if (normalized.rawColumnName) {
        this.constrainedColumns.add(normalized.rawColumnName);
      }
      return normalized.sqlColumn;
    }
    return target;
  }

  checkValue(targetDisplay: string, val: unknown): boolean {
    if (hasFilterValue(val, targetDisplay)) {
      return true;
    }
    if (this.strict) {
      throw new Error(
        `[WriteHelper] Strict WHERE condition "${targetDisplay}" received empty value (${String(val)}).`,
      );
    }
    return false;
  }

  emitRaw(sql: string, params?: ObjectLiteral): void {
    this.sink(sql, params);
  }

  compare(target: string | SqlExpr, op: SqlCompareOperator, val: unknown): void {
    const rawLabel = resolveSqlOperand(target);
    if (!this.checkValue(rawLabel, val)) return;
    const expr = this.resolveTarget(target);
    const param = this.allocParam(typeof target === 'string' ? target : 'expr');
    this.sink(`${expr} ${op} :${param}`, { [param]: val });
  }

  inList(target: string | SqlExpr, vals: unknown[] | undefined, negated = false): void {
    const rawLabel = resolveSqlOperand(target);
    if (!Array.isArray(vals) || vals.length === 0) {
      if (this.strict) {
        throw new Error(
          `[WriteHelper] Strict WHERE IN condition "${rawLabel}" received empty array.`,
        );
      }
      return;
    }
    for (const item of vals) {
      if (item === undefined || item === null) {
        throw new Error(
          `[ConditionCore] IN list for "${rawLabel}" cannot contain null or undefined elements.`,
        );
      }
      if (typeof item === 'number' && !Number.isFinite(item)) {
        throw new Error(
          `[ConditionCore] IN list for "${rawLabel}" cannot contain non-finite number (${String(item)}).`,
        );
      }
    }
    const expr = this.resolveTarget(target);
    const param = this.allocParam(typeof target === 'string' ? target : 'in');
    const keyword = negated ? 'NOT IN' : 'IN';
    this.sink(`${expr} ${keyword} (:...${param})`, { [param]: vals });
  }

  nullCheck(target: string | SqlExpr, negated: boolean): void {
    const expr = this.resolveTarget(target);
    this.sink(`${expr} IS ${negated ? 'NOT NULL' : 'NULL'}`);
  }

  likePattern(
    column: string,
    val: string | undefined,
    mode: 'contains' | 'right',
    caseInsensitive: boolean,
  ): void {
    if (!this.checkValue(column, val)) return;
    const expr = this.resolveTarget(column);
    const param = this.allocParam(column);
    const escaped = escapeLikeValue(val!.trim());
    const pattern = mode === 'contains' ? `%${escaped}%` : `${escaped}%`;
    const op = caseInsensitive ? 'ILIKE' : 'LIKE';
    this.sink(`${expr} ${op} :${param} ESCAPE '\\'`, { [param]: pattern });
  }
}

/**
 * 公共条件链式构造抽象基类（由 WhereBuilder / JoinOnBuilder / HavingBuilder 统一继承，彻底消除三处方法转发重复）
 */
export abstract class BaseConditionBuilder<TTarget extends string | SqlExpr = string> {
  protected constructor(protected readonly core: ConditionCore) {}

  eq(target: TTarget, val: unknown): this {
    this.core.compare(target, '=', val);
    return this;
  }

  ne(target: TTarget, val: unknown): this {
    this.core.compare(target, '!=', val);
    return this;
  }

  gt(target: TTarget, val: unknown): this {
    this.core.compare(target, '>', val);
    return this;
  }

  gte(target: TTarget, val: unknown): this {
    this.core.compare(target, '>=', val);
    return this;
  }

  lt(target: TTarget, val: unknown): this {
    this.core.compare(target, '<', val);
    return this;
  }

  lte(target: TTarget, val: unknown): this {
    this.core.compare(target, '<=', val);
    return this;
  }

  between(target: TTarget, min?: unknown, max?: unknown): this {
    return this.gte(target, min).lte(target, max);
  }

  in(target: TTarget, vals?: unknown[]): this {
    this.core.inList(target, vals, false);
    return this;
  }

  notIn(target: TTarget, vals?: unknown[]): this {
    this.core.inList(target, vals, true);
    return this;
  }

  isNull(target: TTarget): this {
    this.core.nullCheck(target, false);
    return this;
  }

  isNotNull(target: TTarget): this {
    this.core.nullCheck(target, true);
    return this;
  }

  when(
    condition: boolean | undefined | null,
    onTrue: (b: this) => void,
    onFalse?: (b: this) => void,
  ): this {
    if (condition) {
      onTrue(this);
    } else if (onFalse) {
      onFalse(this);
    }
    return this;
  }

  /**
   * 受信任原生条件片段（自动外包圆括号 `(...)`，防止内部含 OR 时因运算符优先级污染外层 AND 逻辑）
   */
  rawWhen(
    condition: boolean | undefined | null,
    trustedSql: string,
    params?: ObjectLiteral,
  ): this {
    if (condition) {
      const trimmed = trustedSql?.trim();
      if (!trimmed) {
        throw new Error('[ConditionCore] rawWhen received empty SQL expression.');
      }
      this.core.emitRaw(`(${trimmed})`, params);
    }
    return this;
  }
}
