import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString } from 'class-validator';
import { BasePageRequest } from '../../../../common/request/base-page.request';

export class OrderQueryRequest extends BasePageRequest {
  @IsOptional()
  @IsString()
  orderNo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  status?: number;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minRefundAmount?: number;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  onlyPartialShipped?: boolean;

  @IsOptional()
  @IsDateString()
  startTime?: string;

  @IsOptional()
  @IsDateString()
  endTime?: string;

  @IsOptional()
  @IsString()
  keyword?: string;
}
