import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  IsEndTimeAfterStart,
  IsOptionalNonNull,
  IsOptionalNullable,
  ToQueryBoolean,
  ToQueryNumber,
} from '../../../common/decorators/TransformDecorators';
import { BasePageRequest } from '../../../common/request/BasePageRequest';
import { OrderStatus } from '../../enums/OrderEnum';

/** 1. 单表订单汇总查询入参（仅声明单表汇总真实生效的筛选参数，不含无效分页与连表字段） */
export class OrderSummaryQueryRequest {
  @ApiPropertyOptional({ description: '订单编号（右模糊前缀匹配）', example: 'ORD2026' })
  @IsOptional()
  @IsString()
  orderNo?: string;

  @ApiPropertyOptional({
    description: '订单状态（0:待支付 1:已支付 2:已发货 3:已退款）',
    enum: OrderStatus,
    example: OrderStatus.PAID,
  })
  @IsOptional()
  @ToQueryNumber()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({ description: '最低退款金额', example: 50 })
  @IsOptional()
  @ToQueryNumber()
  @IsNumber()
  @Min(0)
  minRefundAmount?: number;

  @ApiPropertyOptional({ description: '是否仅查询部分发货订单', example: false })
  @IsOptional()
  @ToQueryBoolean()
  @IsBoolean()
  onlyPartialShipped?: boolean;

  @ApiPropertyOptional({ description: '创建开始时间 (ISO8601)', example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ description: '创建结束时间 (ISO8601)', example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  @IsEndTimeAfterStart('startTime')
  endTime?: string;
}

/** 2. 订单列表分页查询入参 */
export class OrderListQueryRequest extends BasePageRequest {
  @ApiPropertyOptional({ description: '订单编号（右模糊前缀匹配）', example: 'ORD2026' })
  @IsOptional()
  @IsString()
  orderNo?: string;

  @ApiPropertyOptional({
    description: '订单状态（0:待支付 1:已支付 2:已发货 3:已退款）',
    enum: OrderStatus,
    example: OrderStatus.PAID,
  })
  @IsOptional()
  @ToQueryNumber()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({ description: '客户姓名（ILIKE 模糊匹配）', example: '张三' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({ description: '店铺名称（ILIKE 模糊匹配）', example: '旗舰店' })
  @IsOptional()
  @IsString()
  shopName?: string;

  @ApiPropertyOptional({ description: '最低退款金额', example: 50 })
  @IsOptional()
  @ToQueryNumber()
  @IsNumber()
  @Min(0)
  minRefundAmount?: number;

  @ApiPropertyOptional({ description: '是否仅查询部分发货订单', example: false })
  @IsOptional()
  @ToQueryBoolean()
  @IsBoolean()
  onlyPartialShipped?: boolean;

  @ApiPropertyOptional({ description: '创建开始时间 (ISO8601)', example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ description: '创建结束时间 (ISO8601)', example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  @IsEndTimeAfterStart('startTime')
  endTime?: string;

  @ApiPropertyOptional({ description: '综合搜索关键字（匹配订单号或客户姓名）', example: 'ORD' })
  @IsOptional()
  @IsString()
  keyword?: string;
}

/** 3. 客户 + 店铺维度分组统计查询入参 */
export class CustomerShopStatsQueryRequest extends BasePageRequest {
  @ApiPropertyOptional({ description: '统计开始时间 (ISO8601)', example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ description: '统计结束时间 (ISO8601)', example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsDateString()
  @IsEndTimeAfterStart('startTime')
  endTime?: string;

  @ApiPropertyOptional({ description: 'HAVING 过滤：分组最低累计金额', example: 1000 })
  @IsOptional()
  @ToQueryNumber()
  @IsNumber()
  @Min(0)
  minTotalAmount?: number;

  @ApiPropertyOptional({ description: 'HAVING 过滤：分组最少订单笔数', example: 2 })
  @IsOptional()
  @ToQueryNumber()
  @IsInt()
  @Min(0)
  minOrderCount?: number;
}

/** 4. 新增订单入参（JSON Body 严格数值校验，不做隐式字符串/布尔强转） */
export class CreateOrderRequest {
  @ApiProperty({ description: '订单编号', example: 'ORD20261210001' })
  @IsNotEmpty()
  @IsString()
  orderNo: string;

  @ApiPropertyOptional({ description: '客户ID', example: 101 })
  @IsOptionalNonNull()
  @IsInt()
  @Min(1)
  customerId?: number;

  @ApiPropertyOptional({ description: '店铺ID', example: 201 })
  @IsOptionalNonNull()
  @IsInt()
  @Min(1)
  shopId?: number;

  @ApiPropertyOptional({ description: '优先级', example: 10 })
  @IsOptionalNonNull()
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

/** 5. 修改订单入参（区分数据库 NOT NULL 可选更新列与可显式传 null 置空列） */
export class UpdateOrderRequest {
  @ApiPropertyOptional({ description: '优先级（不可为 null）', example: 20 })
  @IsOptionalNonNull()
  @IsInt()
  priority?: number;

  @ApiPropertyOptional({ description: '商品数量（不可为 null）', example: 5 })
  @IsOptionalNonNull()
  @IsInt()
  @Min(1)
  num?: number;

  @ApiPropertyOptional({ description: '订单金额（不可为 null）', example: 499.0 })
  @IsOptionalNonNull()
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({
    description: '订单状态（不可为 null）',
    enum: OrderStatus,
    example: OrderStatus.PAID,
  })
  @IsOptionalNonNull()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({
    description: '退款金额（传 null 显式清空退款信息）',
    example: 100.0,
    nullable: true,
  })
  @IsOptionalNullable()
  @IsNumber()
  @Min(0)
  refundAmount?: number | null;
}

/** 6. 订单原子发货入参 */
export class ShipOrderRequest {
  @ApiProperty({ description: '本次发货商品件数（正整数）', example: 2 })
  @IsInt()
  @Min(1)
  shippedDelta: number;
}
