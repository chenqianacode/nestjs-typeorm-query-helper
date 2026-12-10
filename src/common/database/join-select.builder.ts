import { EntityTarget, ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export class JoinSelectBuilder<T extends ObjectLiteral> {
  constructor(
    private readonly qb: SelectQueryBuilder<T>,
    private readonly rootAlias: string,
  ) {}

  private assertValidIdentifier(name: string): void {
    if (!/^[a-zA-Z0-9_.]+$/.test(name)) {
      throw new Error(`Invalid SQL identifier: ${name}`);
    }
  }

  /**
   * 1. 【推荐：配合 static readonly 字段常量 + paginateRaw 使用】
   * 将多表字段安全投影为 RepositoryVO 属性别名（自动调用当前数据库驱动的 escape，兼容 MySQL 反引号与 PG 双引号）
   * 示例：
   * .selectColumnsAs<OrderRepositoryVo>({
   *   id: O.col(O.COL_ID),
   *   orderNo: O.col(O.COL_ORDER_NO),
   *   customerName: C.col(C.COL_NAME),
   * })
   */
  selectColumnsAs<Vo extends Record<string, any> = Record<string, any>>(
    mapping: { [K in keyof Vo]?: string },
  ): this {
    const selections: string[] = [];
    for (const [voKey, sqlCol] of Object.entries(mapping)) {
      if (!sqlCol) continue;
      this.assertValidIdentifier(voKey);
      this.assertValidIdentifier(sqlCol);
      selections.push(`${sqlCol} AS ${this.qb.escape(voKey)}`);
    }
    if (selections.length > 0) {
      this.qb.select(selections);
    }
    return this;
  }

  /**
   * 2. 自定义原生投影表达式（支持聚合函数或复杂表达式，配合 paginateRaw 使用）
   * 示例：.selectRaw(['o.id AS "id"', 'COALESCE(o.amount, 0) AS "amount"'])
   */
  selectRaw(selections: string[]): this {
    if (selections.length > 0) {
      this.qb.select(selections);
    }
    return this;
  }

  /**
   * 3. 实体映射模式：主表按需查部分属性（务必包含主表主键如 'id'）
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
   * 4. 有 @ManyToOne / @OneToMany 装饰器：LEFT JOIN 并只取关联表指定字段（务必包含关联表主键如 'id'）
   */
  leftJoinFields(
    relation: string,
    alias: string,
    fields: string[],
    condition?: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(relation);
    this.assertValidIdentifier(alias);
    this.qb.leftJoin(relation, alias, condition, parameters);
    if (fields.length > 0) {
      fields.forEach((f) => this.assertValidIdentifier(f));
      this.qb.addSelect(fields.map((f) => `${alias}.${f}`));
    }
    return this;
  }

  /**
   * 5. 有装饰器：INNER JOIN 并只取关联表指定字段
   */
  innerJoinFields(
    relation: string,
    alias: string,
    fields: string[],
    condition?: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(relation);
    this.assertValidIdentifier(alias);
    this.qb.innerJoin(relation, alias, condition, parameters);
    if (fields.length > 0) {
      fields.forEach((f) => this.assertValidIdentifier(f));
      this.qb.addSelect(fields.map((f) => `${alias}.${f}`));
    }
    return this;
  }

  /**
   * 6. 【无装饰器 / static readonly 表名模式】LEFT JOIN（支持传 Entity 类或 static readonly TABLE_NAME 字符串）
   */
  leftJoinTable(
    entityOrTableName: EntityTarget<ObjectLiteral> | string,
    alias: string,
    condition: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    this.qb.leftJoin(entityOrTableName as any, alias, condition, parameters);
    return this;
  }

  /**
   * 7. 【无装饰器 / static readonly 表名模式】INNER JOIN
   */
  innerJoinTable(
    entityOrTableName: EntityTarget<ObjectLiteral> | string,
    alias: string,
    condition: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(alias);
    this.qb.innerJoin(entityOrTableName as any, alias, condition, parameters);
    return this;
  }

  /**
   * 8. 【无装饰器实体映射】多对一 / 一对一：手写 ON 条件并将关联实体映射到主表属性
   */
  leftJoinMapOne(
    mapToProperty: string,
    entity: EntityTarget<ObjectLiteral>,
    alias: string,
    condition: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(mapToProperty);
    this.assertValidIdentifier(alias);
    this.qb.leftJoinAndMapOne(mapToProperty, entity, alias, condition, parameters);
    return this;
  }

  /**
   * 9. 【无装饰器实体映射】一对多：手写 ON 条件并将关联实体数组映射到主表属性
   */
  leftJoinMapMany(
    mapToProperty: string,
    entity: EntityTarget<ObjectLiteral>,
    alias: string,
    condition: string,
    parameters?: ObjectLiteral,
  ): this {
    this.assertValidIdentifier(mapToProperty);
    this.assertValidIdentifier(alias);
    this.qb.leftJoinAndMapMany(mapToProperty, entity, alias, condition, parameters);
    return this;
  }

  /**
   * 10. 按需动态 JOIN（性能优化）：只有满足前置条件时才执行连表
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
