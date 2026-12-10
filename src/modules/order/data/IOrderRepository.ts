import { OrderQueryRepositoryVo, OrderRepositoryVo } from './repositoryvo/order.repository-vo';

export const IOrderRepositoryToken = Symbol('IOrderRepository');

export interface IOrderRepository {
  findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]>;
}
