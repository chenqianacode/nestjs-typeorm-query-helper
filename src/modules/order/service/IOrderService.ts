import { PageResult } from '../../../common/response/page.response';
import { OrderQueryServiceVo, OrderServiceVo } from './servicevo/order.service-vo';

export const IOrderServiceToken = Symbol('IOrderService');

export interface IOrderService {
  getOrderPage(vo: OrderQueryServiceVo): Promise<PageResult<OrderServiceVo>>;
}
