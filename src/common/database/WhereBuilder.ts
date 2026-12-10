import { Brackets, ObjectLiteral, QueryBuilder, SelectQueryBuilder } from 'typeorm';
import {
  BaseConditionBuilder,
  ConditionCore,
  ConditionCoreOptions,
  escapeLikeValue,
} from './ConditionCore';
import { SqlExpr } from './SqlExprHelper';

export interface WhereTarget {
  andWhere(where: string | Brackets, parameters?: ObjectLiteral): any;
}

export interface WhereBuilderOptions extends ConditionCoreOptions {
  prefix?: string;
  qbKey?: object;
}

export class WhereBuilder<T = any> extends BaseConditionBuilder<string | SqlExpr> {
  constructor(
    private readonly qb: (SelectQueryBuilder<T> | QueryBuilder<T>) & WhereTarget,
    options: WhereBuilderOptions = {},
  ) {
    super(
      new ConditionCore(
        options.qbKey ?? qb,
        options.prefix ?? 'w',
        (sql, params) => qb.andWhere(sql, params),
        {
          strict: options.strict,
          normalizeColumn: options.normalizeColumn,
        },
      ),
    );
  }

  get constrainedColumns(): ReadonlySet<string> {
    return this.core.constrainedColumns;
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

  /**
   * 多字段 OR 关键字模糊搜索：AND (col1 ILIKE %kw% OR col2 ILIKE %kw%)
   */
  keyword(columns: string[], kw?: string, caseInsensitive = true): this {
    if (columns.length === 0) {
      if (this.core.isStrict) {
        throw new Error('[WriteHelper] Strict WHERE keyword received empty columns.');
      }
      return this;
    }
    if (!this.core.checkValue(columns.join('|'), kw)) {
      return this;
    }

    const resolvedCols = columns.map((col) => this.core.resolveTarget(col));
    const param = this.core.allocParam('kw');
    const escaped = `%${escapeLikeValue(kw!.trim())}%`;
    const op = caseInsensitive ? 'ILIKE' : 'LIKE';

    this.qb.andWhere(
      new Brackets((subQb) => {
        resolvedCols.forEach((col, idx) => {
          const expr = `${col} ${op} :${param} ESCAPE '\\'`;
          if (idx === 0) {
            subQb.where(expr, { [param]: escaped });
          } else {
            subQb.orWhere(expr, { [param]: escaped });
          }
        });
      }),
    );
    return this;
  }

  /**
   * 组合 OR 条件分组：AND ( (branch1) OR (branch2) ... )
   * 每个分支内部的多项条件之间以 AND 连接，空分支自动忽略（严格模式下若最终无任何有效分支则抛错）。
   */
  anyOf(branches: Array<(branch: WhereBuilder<any>) => void>): this {
    const renderedBranches: string[] = [];
    const mergedParams: ObjectLiteral = {};

    for (const buildBranch of branches) {
      const branchParts: string[] = [];
      const fakeTarget: WhereTarget = {
        andWhere: (where: string | Brackets, params?: ObjectLiteral) => {
          if (typeof where === 'string') {
            branchParts.push(where);
            if (params) Object.assign(mergedParams, params);
          }
        },
      };
      const subBuilder = new WhereBuilder(fakeTarget as any, {
        qbKey: this.core.qbKey,
        prefix: this.core.prefix,
        strict: this.core.isStrict,
      });
      buildBranch(subBuilder);
      if (branchParts.length > 0) {
        renderedBranches.push(
          branchParts.length === 1 ? branchParts[0] : `(${branchParts.join(' AND ')})`,
        );
      }
    }

    if (renderedBranches.length === 0) {
      if (this.core.isStrict) {
        throw new Error('[WriteHelper] Strict WHERE anyOf produced no valid conditions.');
      }
      return this;
    }

    const combined =
      renderedBranches.length === 1
        ? renderedBranches[0]
        : `(${renderedBranches.join(' OR ')})`;
    this.core.emitRaw(combined, mergedParams);
    return this;
  }
}
