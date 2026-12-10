import { PageResult } from '../../common/response/PageResponse';
import {
  CreateOrderCommand,
  CustomerShopOrderStats,
  CustomerShopStatsQuery,
  OrderListItem,
  OrderPageQuery,
  OrderSummary,
  OrderSummaryFilter,
  ShipOrderCommand,
  UpdateOrderCommand,
} from '../model/OrderModel';

export const IOrderServiceToken = Symbol('IOrderService');

export interface IOrderService {
  getOrderPage(query: OrderPageQuery): Promise<PageResult<OrderListItem>>;

  getOrderSummary(filter: OrderSummaryFilter): Promise<OrderSummary>;

  getCustomerShopStatsPage(
    query: CustomerShopStatsQuery,
  ): Promise<PageResult<CustomerShopOrderStats>>;

  createOrder(command: CreateOrderCommand): Promise<number>;

  updateOrder(command: UpdateOrderCommand): Promise<boolean>;

  shipOrder(command: ShipOrderCommand): Promise<boolean>;

  deleteOrder(tenantId: string, id: number): Promise<boolean>;
}
