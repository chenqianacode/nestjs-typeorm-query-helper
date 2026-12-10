import { EntityManager } from 'typeorm';
import { PageResult } from '../../common/response/PageResponse';
import {
  CustomerShopOrderStats,
  CustomerShopStatsQuery,
  NewOrderRecord,
  OrderListItem,
  OrderPageQuery,
  OrderSummary,
  OrderSummaryFilter,
  OrderUpdatePatch,
} from '../model/OrderModel';

export const IOrderRepositoryToken = Symbol('IOrderRepository');

export interface IOrderRepository {
  /** 1. 多表分页查询（带白名单排序与唯一键确定性兜底排序） */
  findPage(query: OrderPageQuery): Promise<PageResult<OrderListItem>>;

  /** 2. 单表集计：按统一主表筛选条件汇总多状态笔数与金额 */
  getSummary(filter: OrderSummaryFilter): Promise<OrderSummary>;

  /** 3. 多表分组集计：按客户+店铺维度分组统计 + HAVING 过滤 + 分页 */
  findCustomerShopStatsPage(
    query: CustomerShopStatsQuery,
  ): Promise<PageResult<CustomerShopOrderStats>>;

  /** 4. 单条新增（返回生成主键 ID） */
  insertOne(record: NewOrderRecord, manager?: EntityManager): Promise<number>;

  /** 5. 批量分片新增（跨分片自动事务保护，返回插入总条数） */
  insertBatch(records: NewOrderRecord[], manager?: EntityManager): Promise<number>;

  /** 6. 按条件安全局部更新（自动忽略 undefined，严格校验 tenantId + id 非空） */
  updateById(
    tenantId: string,
    id: number,
    patch: OrderUpdatePatch,
    manager?: EntityManager,
  ): Promise<number>;

  /** 7. 原子累加发货数量（并发安全，数据库级防超发） */
  incrementShippedNum(
    tenantId: string,
    id: number,
    deltaNum: number,
    manager?: EntityManager,
  ): Promise<number>;

  /** 8. 逻辑软删除 */
  softDeleteById(tenantId: string, id: number, manager?: EntityManager): Promise<number>;
}
