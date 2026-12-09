import { PageResponse } from '../../../common/response/page.response';
import { OrderQueryRequest } from '../controller/request/orderRequest';
import { OrderResponse } from '../controller/reponse/orderReponse';

export const IOrderServiceToken = Symbol('IOrderService');

export interface IOrderService {
  getOrderPage(req: OrderQueryRequest): Promise<PageResponse<OrderResponse>>;
}
