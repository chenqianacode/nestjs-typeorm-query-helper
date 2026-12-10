const SQL_IDENTIFIER_RE = /^[a-zA-Z0-9_]+$/;

export function assertValidSqlIdentifier(name: string, kind = 'identifier'): void {
  if (!SQL_IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid SQL ${kind}: "${name}"`);
  }
}

export function quoteSqlIdentifier(name: string, kind = 'identifier'): string {
  assertValidSqlIdentifier(name, kind);
  return `"${name}"`;
}

export interface TableRef {
  readonly $table: string;
  readonly $alias: string;
}

/**
 * 强类型数据表与物理列定义器（单一事实来源，供 Entity @Column 与 QueryHelper / WriteHelper 共用）
 */
export interface TableDef<
  TName extends string,
  TCols extends Record<string, string>,
> {
  readonly $table: TName;
  /** 无表别名的原始物理列名（供 @Column({ name })、upsert 冲突列与 WriteHelper 使用） */
  readonly cols: Readonly<TCols>;
  /**
   * 派生经双引号安全转义、带 SQL 别名的列引用对象（防止驼峰别名大小写折叠与 SQL 保留字冲突）：
   * - 默认别名：OrderTable.as() => { $table: 't_order', $alias: 't_order', ID: '"t_order"."id"', ... }
   * - 自定义别名：OrderTable.as('subOrd') => { $table: 't_order', $alias: 'subOrd', ID: '"subOrd"."id"', ... }
   */
  as<A extends string = TName>(
    alias?: A,
  ): TableRef & { readonly [K in keyof TCols]: `"${A}"."${TCols[K]}"` };
}

export function defineTable<
  TName extends string,
  TCols extends Record<string, string>,
>(tableName: TName, cols: TCols): TableDef<TName, TCols> {
  assertValidSqlIdentifier(tableName, 'table name');
  for (const col of Object.values(cols)) {
    assertValidSqlIdentifier(col, `column name on table "${tableName}"`);
  }
  const frozenCols = Object.freeze({ ...cols });

  return Object.freeze({
    $table: tableName,
    cols: frozenCols,
    as<A extends string = TName>(alias?: A) {
      const resolvedAlias = (alias ?? tableName) as A;
      const quotedAlias = quoteSqlIdentifier(resolvedAlias, 'table alias');
      const mapped: Record<string, string> = {
        $table: tableName,
        $alias: resolvedAlias,
      };
      for (const [k, col] of Object.entries(frozenCols)) {
        mapped[k] = `${quotedAlias}."${col}"`;
      }
      return Object.freeze(mapped) as TableRef & {
        readonly [K in keyof TCols]: `"${A}"."${TCols[K]}"`;
      };
    },
  });
}
