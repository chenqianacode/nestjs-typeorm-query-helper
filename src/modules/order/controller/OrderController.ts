import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../../common/decorators/api-paginated-response.decorator';
import { PageResponse } from '../../../common/response/page.response';
import { IOrderService, IOrderServiceToken } from '../service/IOrderService';
import {
  OrderCustomerShopStatsResponse,
  OrderResponse,
  OrderSummaryResponse,
} from './reponse/orderReponse';
import {
  CreateOrderRequest,
  OrderCustomerShopStatsRequest,
  OrderQueryRequest,
  UpdateOrderRequest,
} from './request/orderRequest';

@ApiTags('订单管理')
@Controller('orders')
export class OrderController {
  constructor(
    @Inject(IOrderServiceToken)
    private readonly orderService: IOrderService,
  ) {}

  @Get()
  @ApiOperation({ summary: '1. 分页查询订单列表（支持指定排序置顶与其余默认项顺延）' })
  @ApiPaginatedResponse(OrderResponse)
  async getOrderPage(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Query() req: OrderQueryRequest,
  ): Promise<PageResponse<OrderResponse>> {
    const pageResult = await this.orderService.getOrderPage({ ...req, tenantId });
    return new PageResponse(
      pageResult.items,
      pageResult.total,
      pageResult.page,
      pageResult.pageSize,
    );
  }

  @Get('summary')
  @ApiOperation({ summary: '2. 单表集計：按筛选条件汇总订单总笔数、总金额与各状态指标' })
  @ApiOkResponse({ type: OrderSummaryResponse })
  async getOrderSummary(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Query() req: OrderQueryRequest,
  ): Promise<OrderSummaryResponse> {
    return this.orderService.getOrderSummary({ ...req, tenantId });
  }

  @Get('stats/customer-shop')
  @ApiOperation({ summary: '3. 多表分组集計：按客户+店铺维度聚合统计（含 HAVING 过滤与集计列置顶排序）' })
  @ApiPaginatedResponse(OrderCustomerShopStatsResponse)
  async getCustomerShopStatsPage(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Query() req: OrderCustomerShopStatsRequest,
  ): Promise<PageResponse<OrderCustomerShopStatsResponse>> {
    const pageResult = await this.orderService.getCustomerShopStatsPage({
      ...req,
      tenantId,
    });
    return new PageResponse(
      pageResult.items,
      pageResult.total,
      pageResult.page,
      pageResult.pageSize,
    );
  }

  @Post()
  @ApiOperation({ summary: '4. 新增订单' })
  async createOrder(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Body() req: CreateOrderRequest,
  ): Promise<{ id: number }> {
    const id = await this.orderService.createOrder({ ...req, tenantId });
    return { id };
  }

  @Patch(':id')
  @ApiOperation({ summary: '5. 修改订单（自动忽略未传的 undefined 字段）' })
  async updateOrder(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Param('id', ParseIntPipe) id: number,
    @Body() req: UpdateOrderRequest,
  ): Promise<{ success: boolean }> {
    const success = await this.orderService.updateOrder({ ...req, tenantId, id });
    return { success };
  }

  @Delete(':id')
  @ApiOperation({ summary: '6. 逻辑软删除订单' })
  async deleteOrder(
    @Headers('x-tenant-id') tenantId = 'default_tenant',
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ success: boolean }> {
    const success = await this.orderService.deleteOrder(tenantId, id);
    return { success };
  }
}
