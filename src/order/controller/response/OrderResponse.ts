import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '../../enums/OrderEnum';
import {
  CustomerShopOrderStats,
  OrderListItem,
  OrderSummary,
} from '../../model/OrderModel';

/** 1. 订单列表项 HTTP 响应 DTO（显式字段白名单映射，杜绝底层查询内部列泄漏） */
export class OrderListItemResponse {
  @ApiProperty({ description: '订单ID', example: 1001 })
  id: number;

  @ApiProperty({ description: '订单编号', example: 'ORD20261210001' })
  orderNo: string;

  @ApiProperty({ description: '商品总数量', example: 5 })
  num: number;

  @ApiProperty({ description: '订单总金额', example: 299.0 })
  amount: number;

  @ApiProperty({ description: '订单状态', enum: OrderStatus, example: OrderStatus.PAID })
  status: OrderStatus;

  @ApiProperty({ description: '客户姓名', example: '张三' })
  customerName: string;

  @ApiPropertyOptional({ description: '店铺名称', example: '官方旗舰店' })
  shopName?: string;

  @ApiProperty({ description: '格式化后的创建时间', example: '2026/12/10 10:00:00' })
  createdAtStr: string;

  static from(item: OrderListItem): OrderListItemResponse {
    const res = new OrderListItemResponse();
    res.id = item.id;
    res.orderNo = item.orderNo;
    res.num = item.num;
    res.amount = item.amount;
    res.status = item.status;
    res.customerName = item.customerName;
    if (item.shopName !== undefined && item.shopName !== null) {
      res.shopName = item.shopName;
    }
    res.createdAtStr = item.createdAtStr;
    return res;
  }
}

/** 2. 单表订单汇总 HTTP 响应 DTO */
export class OrderSummaryResponse {
  @ApiProperty({ description: '订单总笔数', example: 120 })
  totalCount: number;

  @ApiProperty({ description: '商品总件数', example: 360 })
  totalNum: number;

  @ApiProperty({ description: '订单总金额', example: 58900.5 })
  totalAmount: number;

  @ApiProperty({ description: '平均客单价', example: 490.84 })
  avgAmount: number;

  @ApiProperty({ description: '已支付总金额', example: 52000.0 })
  paidAmount: number;

  @ApiProperty({ description: '已退款订单笔数', example: 4 })
  refundCount: number;

  static from(summary: OrderSummary): OrderSummaryResponse {
    const res = new OrderSummaryResponse();
    res.totalCount = summary.totalCount;
    res.totalNum = summary.totalNum;
    res.totalAmount = summary.totalAmount;
    res.avgAmount = summary.avgAmount;
    res.paidAmount = summary.paidAmount;
    res.refundCount = summary.refundCount;
    return res;
  }
}

/** 3. 客户 + 店铺维度分组统计 HTTP 响应 DTO */
export class CustomerShopOrderStatsResponse {
  @ApiProperty({ description: '客户ID', example: 101 })
  customerId: number;

  @ApiProperty({ description: '客户姓名', example: '张三' })
  customerName: string;

  @ApiProperty({ description: '店铺ID', example: 201 })
  shopId: number;

  @ApiProperty({ description: '店铺名称', example: '官方旗舰店' })
  shopName: string;

  @ApiProperty({ description: '订单笔数', example: 12 })
  orderCount: number;

  @ApiProperty({ description: '累计商品件数', example: 35 })
  totalNum: number;

  @ApiProperty({ description: '累计订单金额', example: 6800.0 })
  totalAmount: number;

  @ApiProperty({ description: '退款笔数', example: 1 })
  refundCount: number;

  static from(stats: CustomerShopOrderStats): CustomerShopOrderStatsResponse {
    const res = new CustomerShopOrderStatsResponse();
    res.customerId = stats.customerId;
    res.customerName = stats.customerName;
    res.shopId = stats.shopId;
    res.shopName = stats.shopName;
    res.orderCount = stats.orderCount;
    res.totalNum = stats.totalNum;
    res.totalAmount = stats.totalAmount;
    res.refundCount = stats.refundCount;
    return res;
  }
}
