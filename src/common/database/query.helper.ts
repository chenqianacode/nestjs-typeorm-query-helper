import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { BasePageRequest, SortType } from '../request/base-page.request';
import { WhereBuilder } from './where.builder';

export interface SortRule {
  key: string;          // 前端传入的 sortKey 名称，例如 'num'
  column: string;       // 数据库真实查询别名+字段，例如 'order.num' 或 'customer.name'
  defaultOrder: SortType;
}

export class QueryHelper {
  /** 1. 开启链式动态 WHERE 构造 */
  static where<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>): WhereBuilder<T> {
    return new WhereBuilder(qb);
  }

  /**
   * 2. 优先级重排：
   * 若前端传了合法的 sortKey + sortType，则将其置顶为第一排序项；
   * 默认规则列表中的其余字段保持原有顺序依次追加在后方。
   */
  static applyPrioritySort<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    req: BasePageRequest,
    defaultRules: SortRule[],
    extraAllowedColumns: Record<string, string> = {},
  ): SelectQueryBuilder<T> {
    const columnMap = new Map<string, string>();
    defaultRules.forEach((r) => columnMap.set(r.key, r.column));
    Object.entries(extraAllowedColumns).forEach(([k, col]) => columnMap.set(k, col));

    const finalSorts: Array<{ column: string; order: SortType }> = [];

    const normalizedOrder =
      req.sortType?.toUpperCase() === SortType.ASC ? SortType.ASC : SortType.DESC;

    // 前端指定排序字段置顶
    if (req.sortKey && columnMap.has(req.sortKey)) {
      finalSorts.push({
        column: columnMap.get(req.sortKey)!,
        order: req.sortType ? normalizedOrder : SortType.DESC,
      });
    }

    // 其余默认排序项按原顺序顺延
    for (const rule of defaultRules) {
      if (rule.key !== req.sortKey) {
        finalSorts.push({
          column: rule.column,
          order: rule.defaultOrder,
        });
      }
    }

    finalSorts.forEach((item, index) => {
      if (index === 0) {
        qb.orderBy(item.column, item.order);
      } else {
        qb.addOrderBy(item.column, item.order);
      }
    });

    return qb;
  }

  /** 3. 安全分页查询（兼容一对多 leftJoinAndSelect） */
  static async paginate<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    req: BasePageRequest,
  ): Promise<[T[], number]> {
    const page = Number(req.page) > 0 ? Number(req.page) : 1;
    const pageSize = Number(req.pageSize) > 0 ? Number(req.pageSize) : 20;
    const skip = (page - 1) * pageSize;

    qb.skip(skip).take(pageSize);
    return qb.getManyAndCount();
  }
}
