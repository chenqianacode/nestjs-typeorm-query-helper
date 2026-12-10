import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { BasePageRequest } from '../../../../common/request/base-page.request';

/** 1. 订单列表 & 单表集计筛选入参 */
export class OrderQueryRequest extends BasePageRequest {
  @ApiPropertyOptional({ description: '订单编号（右模糊前缀匹配）', example: 'ORD2026' })
  @IsOptional()
  @IsString()
  orderNo?: string;

  @ApiPropertyOptional({
    description: '订单状态（0:待支付 1:已支付 2:已发货 3:已退款）',
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;

  @ApiPropertyOptional({ description: '客户姓名（ILIKE 模糊匹配）', example: '张三' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({ description: '店铺名称（ILIKE 模糊匹配）', example: '旗舰店' })
  @IsOptional()
  @IsString()
  shopName?: string;

  @ApiPropertyOptional({ description: '最低退款金额（仅 status = 3 时生效）', example: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minRefundAmount?: number;

  @ApiPropertyOptional({ description: '是否仅查询部分发货订单', example: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  onlyPartialShipped?: boolean;

  @ApiPropertyOptional({ description: '创建开始时间 (ISO8601)', example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ description: '创建结束时间 (ISO8601)', example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  endTime?: string;

  @ApiPropertyOptional({ description: '综合搜索关键字（匹配订单号或客户姓名）', example: 'ORD' })
  @IsOptional()
  @IsString()
  keyword?: string;
}

/** 2. 多表分组集计查询入参 */
export class OrderCustomerShopStatsRequest extends BasePageRequest {
  @ApiPropertyOptional({ description: '统计开始时间 (ISO8601)', example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ description: '统计结束时间 (ISO8601)', example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  endTime?: string;

  @ApiPropertyOptional({ description: 'HAVING 过滤：分组最低累计金额', example: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minTotalAmount?: number;

  @ApiPropertyOptional({ description: 'HAVING 过滤：分组最少订单笔数', example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  minOrderCount?: number;
}

/** 3. 新增订单入参 */
export class CreateOrderRequest {
  @ApiProperty({ description: '订单编号', example: 'ORD20261210001' })
  @IsNotEmpty()
  @IsString()
  orderNo: string;

  @ApiPropertyOptional({ description: '客户ID', example: 101 })
  @IsOptional()
  @IsInt()
  customerId?: number;

  @ApiPropertyOptional({ description: '店铺ID', example: 201 })
  @IsOptional()
  @IsInt()
  shopId?: number;

  @ApiPropertyOptional({ description: '优先级', example: 10 })
  @IsOptional()
  @IsInt()
  priority?: number;

  @ApiProperty({ description: '商品数量', example: 3 })
  @IsInt()
  @Min(1)
  num: number;

  @ApiProperty({ description: '订单金额', example: 299.5 })
  @IsNumber()
  @Min(0)
  amount: number;
}

/** 4. 修改订单入参 */
export class UpdateOrderRequest {
  @ApiPropertyOptional({ description: '优先级', example: 20 })
  @IsOptional()
  @IsInt()
  priority?: number;

  @ApiPropertyOptional({ description: '商品数量', example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  num?: number;

  @ApiPropertyOptional({ description: '订单金额', example: 499.0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ description: '订单状态', example: 1 })
  @IsOptional()
  @IsInt()
  status?: number;
}
