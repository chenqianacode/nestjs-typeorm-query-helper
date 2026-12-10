import { EntityManager } from 'typeorm';
import {
  CreateOrderRepositoryVo,
  OrderCustomerShopStatsQueryRepositoryVo,
  OrderCustomerShopStatsRepositoryVo,
  OrderQueryRepositoryVo,
  OrderRepositoryVo,
  OrderSummaryRepositoryVo,
  UpdateOrderRepositoryVo,
} from './repositoryvo/order.repository-vo';

export const IOrderRepositoryToken = Symbol('IOrderRepository');

export interface IOrderRepository {
  /** 1. 多表分页查询（带置顶优先级排序） */
  findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]>;

  /** 2. 单表集计：按筛选条件一条 SQL 汇总多状态笔数与金额 */
  getSingleTableSummary(vo: OrderQueryRepositoryVo): Promise<OrderSummaryRepositoryVo>;

  /** 3. 多表分组集计：按客户+店铺维度分组统计 + HAVING 过滤 + 分页 */
  findCustomerShopStatsPage(
    vo: OrderCustomerShopStatsQueryRepositoryVo,
  ): Promise<[OrderCustomerShopStatsRepositoryVo[], number]>;

  /** 4. 单条新增（返回生成主键 ID） */
  insertOne(vo: CreateOrderRepositoryVo, manager?: EntityManager): Promise<number>;

  /** 5. 批量分片新增（返回插入总条数） */
  insertBatch(list: CreateOrderRepositoryVo[], manager?: EntityManager): Promise<number>;

  /** 6. 按条件安全局部更新（自动忽略 undefined，返回影响行数） */
  updateById(
    tenantId: string,
    id: number,
    vo: UpdateOrderRepositoryVo,
    manager?: EntityManager,
  ): Promise<number>;

  /** 7. 原子累加发货数量（并发安全，防超发） */
  incrementShippedNum(
    tenantId: string,
    id: number,
    deltaNum: number,
    manager?: EntityManager,
  ): Promise<number>;

  /** 8. 逻辑软删除 */
  softDeleteById(tenantId: string, id: number, manager?: EntityManager): Promise<number>;

  /** 9. 物理硬删除 */
  hardDeleteById(tenantId: string, id: number, manager?: EntityManager): Promise<number>;
}
