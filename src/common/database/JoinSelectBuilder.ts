import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { JoinOnBuilder } from './JoinOnBuilder';
import { SqlExpr } from './SqlExprHelper';
import { TableRef } from './table';

export type SelectColumnOrExpr = string | SqlExpr;
export type JoinConditionFn = (on: JoinOnBuilder) => void;

/**
 * 链式 SELECT 列投影与多表 JOIN / 预集计子查询构造器
 */
export class JoinSelectBuilder<T = any> {
  constructor(private readonly qb: SelectQueryBuilder<T>) {}

  private resolveSelectEntries(mapping: ObjectLiteral): string[] {
    const selections: string[] = [];
    for (const [aliasKey, colOrExpr] of Object.entries(mapping)) {
      if (!colOrExpr) continue;
      const exprSql =
        colOrExpr instanceof SqlExpr ? colOrExpr.toSql() : String(colOrExpr);
      const escapedAlias = this.qb.connection.driver.escape(aliasKey);
      selections.push(`${exprSql} AS ${escapedAlias}`);
    }
    return selections;
  }

  private isDefaultMainEntitySelectionOnly(): boolean {
    const selects = this.qb.expressionMap.selects;
    const mainAliasName = this.qb.expressionMap.mainAlias?.name;
    return (
      Array.isArray(selects) &&
      selects.length === 1 &&
      Boolean(mainAliasName) &&
      selects[0].selection === mainAliasName &&
      !selects[0].aliasName
    );
  }

  private buildOn(onFn: JoinConditionFn): {
    condition?: string;
    parameters?: ObjectLiteral;
  } {
    const onBuilder = new JoinOnBuilder(this.qb);
    onFn(onBuilder);
    return onBuilder.build();
  }

  /**
   * 将多表物理列或 SqlExpr 表达式投影为目标结果属性别名：
   * - 首次调用自动替换 createQueryBuilder 默认整表实体选择；
   * - 同一 qb 二次调用自动追加投影列（addSelect），不会覆盖前一次已声明的列。
   */
  selectColumnsAs<TResult = ObjectLiteral>(
    mapping: { [K in keyof TResult]?: SelectColumnOrExpr },
  ): this {
    const selections = this.resolveSelectEntries(mapping as ObjectLiteral);
    if (selections.length === 0) {
      return this;
    }
    if (
      this.qb.expressionMap.selects.length === 0 ||
      this.isDefaultMainEntitySelectionOnly()
    ) {
      this.qb.select(selections);
    } else {
      this.qb.addSelect(selections);
    }
    return this;
  }

  /**
   * LEFT JOIN 数据表（传入 TableDef.as() 表引用对象）
   */
  leftJoinTable(tableRef: TableRef, onFn: JoinConditionFn): this {
    const resolved = this.buildOn(onFn);
    this.qb.leftJoin(
      tableRef.$table,
      tableRef.$alias,
      resolved.condition,
      resolved.parameters,
    );
    return this;
  }

  /**
   * INNER JOIN 数据表（传入 TableDef.as() 表引用对象）
   */
  innerJoinTable(tableRef: TableRef, onFn: JoinConditionFn): this {
    const resolved = this.buildOn(onFn);
    this.qb.innerJoin(
      tableRef.$table,
      tableRef.$alias,
      resolved.condition,
      resolved.parameters,
    );
    return this;
  }

  /**
   * LEFT JOIN 预集计子查询（防止关联多张一对多子表时产生笛卡尔积导致 SUM/COUNT 翻倍）
   */
  leftJoinSubQuery(
    subQueryFactory: (subQb: SelectQueryBuilder<any>) => SelectQueryBuilder<any>,
    alias: string,
    onFn: JoinConditionFn,
  ): this {
    const resolved = this.buildOn(onFn);
    this.qb.leftJoin(subQueryFactory, alias, resolved.condition, resolved.parameters);
    return this;
  }

  /**
   * INNER JOIN 预集计子查询
   */
  innerJoinSubQuery(
    subQueryFactory: (subQb: SelectQueryBuilder<any>) => SelectQueryBuilder<any>,
    alias: string,
    onFn: JoinConditionFn,
  ): this {
    const resolved = this.buildOn(onFn);
    this.qb.innerJoin(subQueryFactory, alias, resolved.condition, resolved.parameters);
    return this;
  }
}
