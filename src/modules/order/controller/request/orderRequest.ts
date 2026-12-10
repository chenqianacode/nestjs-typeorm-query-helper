import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString } from 'class-validator';
import { BasePageRequest } from '../../../../common/request/base-page.request';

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

  @ApiPropertyOptional({ description: '客户姓名（模糊匹配）', example: '张三' })
  @IsOptional()
  @IsString()
  customerName?: string;

  @ApiPropertyOptional({ description: '店铺名称（按需动态连表筛选）', example: '旗舰店' })
  @IsOptional()
  @IsString()
  shopName?: string;

  @ApiPropertyOptional({
    description: '最低退款金额（仅在 status = 3 已退款状态下生效）',
    example: 50,
  })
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
