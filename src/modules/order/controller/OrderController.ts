import { Controller, Get, Inject, Query } from '@nestjs/common';
import { PageResponse } from '../../../common/response/page.response';
import { IOrderService, IOrderServiceToken } from '../service/IOrderService';
import { OrderQueryRequest } from './request/orderRequest';
import { OrderResponse } from './reponse/orderReponse';

@Controller('orders')
export class OrderController {
  constructor(
    @Inject(IOrderServiceToken)
    private readonly orderService: IOrderService,
  ) {}

  @Get()
  async getOrderPage(
    @Query() req: OrderQueryRequest,
  ): Promise<PageResponse<OrderResponse>> {
    return this.orderService.getOrderPage(req);
  }
}
