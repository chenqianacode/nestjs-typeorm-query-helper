import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/ApiPaginatedResponseDecorator';
import { TenantId } from '../../common/decorators/TenantIdDecorator';
import { PageResponse } from '../../common/response/PageResponse';
import { IOrderService, IOrderServiceToken } from '../service/IOrderService';
import {
  CreateOrderRequest,
  CustomerShopStatsQueryRequest,
  OrderListQueryRequest,
  OrderSummaryQueryRequest,
  ShipOrderRequest,
  UpdateOrderRequest,
} from './request/OrderRequest';
import {
  CustomerShopOrderStatsResponse,
  OrderListItemResponse,
  OrderSummaryResponse,
} from './response/OrderResponse';

@ApiTags('订单管理')
@Controller('orders')
export class OrderController {
  constructor(
    @Inject(IOrderServiceToken)
    private readonly orderService: IOrderService,
  ) {}

  @Get()
  @ApiOperation({ summary: '1. 分页查询订单列表（支持白名单排序置顶与确定性兜底排序）' })
  @ApiPaginatedResponse(OrderListItemResponse)
  async getOrderPage(
    @TenantId() tenantId: string,
    @Query() req: OrderListQueryRequest,
  ): Promise<PageResponse<OrderListItemResponse>> {
    const pageResult = await this.orderService.getOrderPage({
      tenantId,
      page: req.page,
      pageSize: req.pageSize,
      sortKey: req.sortKey,
      sortType: req.sortType,
      orderNo: req.orderNo,
      status: req.status,
      customerName: req.customerName,
      shopName: req.shopName,
      minRefundAmount: req.minRefundAmount,
      onlyPartialShipped: req.onlyPartialShipped,
      startTime: req.startTime,
      endTime: req.endTime,
      keyword: req.keyword,
    });
    return PageResponse.from(pageResult, OrderListItemResponse.from);
  }

  @Get('summary')
  @ApiOperation({ summary: '2. 单表集計：按筛选条件汇总订单总笔数、总金额与各状态指标' })
  @ApiOkResponse({ type: OrderSummaryResponse })
  async getOrderSummary(
    @TenantId() tenantId: string,
    @Query() req: OrderSummaryQueryRequest,
  ): Promise<OrderSummaryResponse> {
    const summary = await this.orderService.getOrderSummary({
      tenantId,
      orderNo: req.orderNo,
      status: req.status,
      minRefundAmount: req.minRefundAmount,
      onlyPartialShipped: req.onlyPartialShipped,
      startTime: req.startTime,
      endTime: req.endTime,
    });
    return OrderSummaryResponse.from(summary);
  }

  @Get('stats/customer-shop')
  @ApiOperation({ summary: '3. 多表分组集計：按客户+店铺维度聚合统计（含 HAVING 过滤与集计列排序）' })
  @ApiPaginatedResponse(CustomerShopOrderStatsResponse)
  async getCustomerShopStatsPage(
    @TenantId() tenantId: string,
    @Query() req: CustomerShopStatsQueryRequest,
  ): Promise<PageResponse<CustomerShopOrderStatsResponse>> {
    const pageResult = await this.orderService.getCustomerShopStatsPage({
      tenantId,
      page: req.page,
      pageSize: req.pageSize,
      sortKey: req.sortKey,
      sortType: req.sortType,
      startTime: req.startTime,
      endTime: req.endTime,
      minTotalAmount: req.minTotalAmount,
      minOrderCount: req.minOrderCount,
    });
    return PageResponse.from(pageResult, CustomerShopOrderStatsResponse.from);
  }

  @Post()
  @ApiOperation({ summary: '4. 新增订单' })
  async createOrder(
    @TenantId() tenantId: string,
    @Body() req: CreateOrderRequest,
  ): Promise<{ id: number }> {
    const id = await this.orderService.createOrder({
      tenantId,
      orderNo: req.orderNo,
      customerId: req.customerId,
      shopId: req.shopId,
      priority: req.priority,
      num: req.num,
      amount: req.amount,
    });
    return { id };
  }

  @Patch(':id')
  @ApiOperation({ summary: '5. 修改订单（自动忽略未传的 undefined 字段）' })
  async updateOrder(
    @TenantId() tenantId: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() req: UpdateOrderRequest,
  ): Promise<{ success: boolean }> {
    const success = await this.orderService.updateOrder({
      tenantId,
      id,
      priority: req.priority,
      num: req.num,
      amount: req.amount,
      status: req.status,
      refundAmount: req.refundAmount,
    });
    return { success };
  }

  @Post(':id/ship')
  @ApiOperation({ summary: '6. 原子累加订单发货数量（并发防超发）' })
  async shipOrder(
    @TenantId() tenantId: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() req: ShipOrderRequest,
  ): Promise<{ success: boolean }> {
    const success = await this.orderService.shipOrder({
      tenantId,
      id,
      shippedDelta: req.shippedDelta,
    });
    return { success };
  }

  @Delete(':id')
  @ApiOperation({ summary: '7. 逻辑软删除订单' })
  async deleteOrder(
    @TenantId() tenantId: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ success: boolean }> {
    const success = await this.orderService.deleteOrder(tenantId, id);
    return { success };
  }
}
