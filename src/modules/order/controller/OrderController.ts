import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../../common/decorators/api-paginated-response.decorator';
import { PageResponse } from '../../../common/response/page.response';
import { IOrderService, IOrderServiceToken } from '../service/IOrderService';
import { OrderResponse } from './reponse/orderReponse';
import { OrderQueryRequest } from './request/orderRequest';

@ApiTags('订单管理')
@Controller('orders')
export class OrderController {
  constructor(
    @Inject(IOrderServiceToken)
    private readonly orderService: IOrderService,
  ) {}

  @Get()
  @ApiOperation({ summary: '分页查询订单列表（支持指定排序置顶与其余默认项顺延）' })
  @ApiPaginatedResponse(OrderResponse)
  async getOrderPage(
    @Query() req: OrderQueryRequest,
  ): Promise<PageResponse<OrderResponse>> {
    const pageResult = await this.orderService.getOrderPage({ ...req });

    const items: OrderResponse[] = pageResult.items.map((vo) => ({
      id: vo.id,
      orderNo: vo.orderNo,
      num: vo.num,
      amount: vo.amount,
      status: vo.status,
      customerName: vo.customerName,
      shopName: vo.shopName,
      createdAtStr: vo.createdAtStr,
    }));

    return new PageResponse(items, pageResult.total, pageResult.page, pageResult.pageSize);
  }
}
