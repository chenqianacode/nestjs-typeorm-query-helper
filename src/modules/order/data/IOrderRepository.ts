import { OrderQueryRequest } from '../controller/request/orderRequest';
import { OrderEntity } from './entities/order.entity';

export const IOrderRepositoryToken = Symbol('IOrderRepository');

export interface IOrderRepository {
  findPage(req: OrderQueryRequest): Promise<[OrderEntity[], number]>;
}
