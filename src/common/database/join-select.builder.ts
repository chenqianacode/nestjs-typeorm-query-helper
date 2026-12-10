import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { JoinOnBuilder } from './join-on.builder';
import { SqlExpr } from './sql-expr.helper';

/** 兼容 TypeORM 0.2.45 的实体类或物理表名类型 */
export type JoinTarget = Function | string;

/** SELECT 列支持纯字段常量字符串或 SqlExpr 函数表达式 */
export type SelectColumnOrExpr = string | SqlExpr;

/** JOIN ON 支持传统字符串条件，或支持多条件链式构造的 (on: JoinOnBuilder) => void 回调 */
export type JoinConditionInput = string | ((on: JoinOnBuilder) => void);

export class JoinSelectBuilder<T = any> {
  /** 跨多个 JOIN 共享的参数自增序号，确保不同关联表绑定同名过滤字段时参数名绝不冲突 */
  private joinParamIndex = 0;

  constructor(
    private readonly qb: SelectQueryBuilder<T>,
    private readonly rootAlias: string,
  ) {}

  private assertValidIdentifier(name: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(name)) {
      throw new Error(`Invalid SQL identifier: ${name}`);
    }
  }

  private resolveSelectEntries(mapping: ObjectLiteral): string[] {
    const selections: string[] = [];
    for (const [voKey, colOrExpr] of Object.entries(mapping)) {
      if (!colOrExpr) continue;
      this.assertValidIdentifier(voKey);

      let exprSql: string;
      if (colOrExpr instanceof SqlExpr) {
        exprSql = colOrExpr.toSql();
      } else {
        this.assertValidIdentifier(String(colOrExpr));
        exprSql = String(colOrExpr);
      }

      const escapedAlias = this.qb.connection.driver.escape(voKey);
      selections.push(`${exprSql} AS ${escapedAlias}`);
    }
    return selections;
  }

  private resolveJoinCondition(
    conditionOrFactory?: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): { condition?: string; parameters?: ObjectLiteral } {
    if (typeof conditionOrFactory === 'function') {
      const onBuilder = new JoinOnBuilder(() => this.joinParamIndex++);
      conditionOrFactory(onBuilder);
      return onBuilder.build();
    }
    return { condition: conditionOrFactory, parameters };
  }

  /**
   * 1. 【LaKeel Cloud + PostgreSQL + TypeORM 0.2.45 推荐模式】
   * 将多表物理列或 SqlExpr 函数表达式（时间格式化、CAST 类型转换、COALESCE、集计函数等）投影为 RepositoryVO 属性别名
   */
  selectColumnsAs<Vo = ObjectLiteral>(
    mapping: { [K in keyof Vo]?: SelectColumnOrExpr },
  ): this {
    const selections = this.resolveSelectEntries(mapping as ObjectLiteral);
    if (selections.length > 0) {
      this.qb.select(selections);
    }
    return this;
  }

  /**
   * 2. 增量追加投影列（常配合 joinWhen 按需动态连表或子查询集计时追加计算列）
   */
  addSelectColumnsAs<Vo = ObjectLiteral>(
    mapping: { [K in keyof Vo]?: SelectColumnOrExpr },
  ): this {
    const selections = this.resolveSelectEntries(mapping as ObjectLiteral);
    if (selections.length > 0) {
      this.qb.addSelect(selections);
    }
    return this;
  }

  /**
   * 3. 自定义原生投影表达式数组
   */
  selectRaw(selections: string[]): this {
    if (selections.length > 0) {
      this.qb.select(selections);
    }
    return this;
  }

  /**
   * 4. 实体映射模式：主表按需查部分属性（务必包含主表主键如 'id'）
   */
  selectRoot(fields: string[]): this {
    if (fields.length > 0) {
      this.assertValidIdentifier(this.rootAlias);
      fields.forEach((f) => this.assertValidIdentifier(f));
      this.qb.select(fields.map((f) => `${this.rootAlias}.${f}`));
    }
    return this;
  }

  /**
   * 5. 有 @ManyToOne / @OneToMany 装饰器：LEFT JOIN 并只取关联表指定字段
   */
  leftJoinFields(
    relation: string,
    alias: string,
    fields: string[],
    condition?: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(relation);
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.leftJoin(relation, alias, resolved.condition, resolved.parameters);
    if (fields.length > 0) {
      fields.forEach((f) => this.assertValidIdentifier(f));
      this.qb.addSelect(fields.map((f) => `${alias}.${f}`));
    }
    return this;
  }

  /**
   * 6. 有装饰器：INNER JOIN 并只取关联表指定字段
   */
  innerJoinFields(
    relation: string,
    alias: string,
    fields: string[],
    condition?: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(relation);
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.innerJoin(relation, alias, resolved.condition, resolved.parameters);
    if (fields.length > 0) {
      fields.forEach((f) => this.assertValidIdentifier(f));
      this.qb.addSelect(fields.map((f) => `${alias}.${f}`));
    }
    return this;
  }

  /**
   * 7. 【无装饰器 / static readonly 表名模式】LEFT JOIN（支持多条件 on 回调）
   */
  leftJoinTable(
    entityOrTableName: JoinTarget,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.leftJoin(entityOrTableName as any, alias, resolved.condition, resolved.parameters);
    return this;
  }

  /**
   * 8. 【无装饰器 / static readonly 表名模式】INNER JOIN（支持多条件 on 回调）
   */
  innerJoinTable(
    entityOrTableName: JoinTarget,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.innerJoin(entityOrTableName as any, alias, resolved.condition, resolved.parameters);
    return this;
  }

  /**
   * 9. 【多表集计防笛卡尔积膨胀神器】LEFT JOIN 预集计子查询
   * 当主表需关联一对多明细表并计算 SUM/COUNT（尤其同时连多张子表）时，先在子查询内按外键 GROUP BY 预集计，
   * 再 1:1 LEFT JOIN 回主表，彻底杜绝一对多行展开导致金额/数量翻倍！
   */
  leftJoinSubQuery(
    subQueryFactory: (subQb: SelectQueryBuilder<any>) => SelectQueryBuilder<any>,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.leftJoin(subQueryFactory, alias, resolved.condition, resolved.parameters);
    return this;
  }

  /**
   * 10. INNER JOIN 预集计子查询
   */
  innerJoinSubQuery(
    subQueryFactory: (subQb: SelectQueryBuilder<any>) => SelectQueryBuilder<any>,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.innerJoin(subQueryFactory, alias, resolved.condition, resolved.parameters);
    return this;
  }

  /**
   * 11. 【无装饰器实体映射】多对一 / 一对一：手写 ON 条件并将关联实体映射到主表属性
   */
  leftJoinMapOne(
    mapToProperty: string,
    entity: JoinTarget,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(mapToProperty);
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.leftJoinAndMapOne(
      mapToProperty,
      entity as any,
      alias,
      resolved.condition!,
      resolved.parameters,
    );
    return this;
  }

  /**
   * 12. 【无装饰器实体映射】一对多：手写 ON 条件并将关联实体数组映射到主表属性
   */
  leftJoinMapMany(
    mapToProperty: string,
    entity: JoinTarget,
    alias: string,
    condition: JoinConditionInput,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(mapToProperty);
    this.assertValidIdentifier(alias);
    const resolved = this.resolveJoinCondition(condition, parameters);
    this.qb.leftJoinAndMapMany(
      mapToProperty,
      entity as any,
      alias,
      resolved.condition!,
      resolved.parameters,
    );
    return this;
  }

  /**
   * 13. 按需动态 JOIN（性能优化）：只有满足前置条件时才执行连表
   */
  joinWhen(
    condition: boolean | undefined | null,
    onTrue: (jsb: this, qb: SelectQueryBuilder<T>) => void,
    onFalse?: (jsb: this, qb: SelectQueryBuilder<T>) => void,
  ): this {
    if (Boolean(condition)) {
      onTrue(this, this.qb);
    } else if (onFalse) {
      onFalse(this, this.qb);
    }
    return this;
  }
}
