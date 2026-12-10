import { PageResult } from '../../../common/response/page.response';
import {
  CreateOrderServiceVo,
  OrderCustomerShopStatsQueryServiceVo,
  OrderCustomerShopStatsServiceVo,
  OrderQueryServiceVo,
  OrderServiceVo,
  OrderSummaryServiceVo,
  UpdateOrderServiceVo,
} from './servicevo/order.service-vo';

export const IOrderServiceToken = Symbol('IOrderService');

export interface IOrderService {
  getOrderPage(vo: OrderQueryServiceVo): Promise<PageResult<OrderServiceVo>>;

  getOrderSummary(vo: OrderQueryServiceVo): Promise<OrderSummaryServiceVo>;

  getCustomerShopStatsPage(
    vo: OrderCustomerShopStatsQueryServiceVo,
  ): Promise<PageResult<OrderCustomerShopStatsServiceVo>>;

  createOrder(vo: CreateOrderServiceVo): Promise<number>;

  updateOrder(vo: UpdateOrderServiceVo): Promise<boolean>;

  deleteOrder(tenantId: string, id: number): Promise<boolean>;
}
