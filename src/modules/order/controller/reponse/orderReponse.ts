import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** 1. 订单列表项响应 */
export class OrderResponse {
  @ApiProperty({ description: '订单ID', example: 1001 })
  id: number;

  @ApiProperty({ description: '订单编号', example: 'ORD20261210001' })
  orderNo: string;

  @ApiProperty({ description: '商品总数量', example: 5 })
  num: number;

  @ApiProperty({ description: '订单总金额', example: 299.0 })
  amount: number;

  @ApiProperty({ description: '订单状态', example: 1 })
  status: number;

  @ApiProperty({ description: '客户姓名', example: '张三' })
  customerName: string;

  @ApiPropertyOptional({ description: '店铺名称', example: '官方旗舰店' })
  shopName?: string;

  @ApiProperty({ description: '格式化后的创建时间', example: '2026/12/10 10:00:00' })
  createdAtStr: string;
}

/** 2. 单表集计汇总响应 */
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
}

/** 3. 多表客户+店铺维度分组集计响应 */
export class OrderCustomerShopStatsResponse {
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
}
