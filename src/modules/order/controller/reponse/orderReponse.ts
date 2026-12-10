import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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
