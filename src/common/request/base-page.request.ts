import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export enum SortType {
  ASC = 'ASC',
  DESC = 'DESC',
}

/**
 * 纯净分页与排序入参接口（零 Swagger / Validator 装饰器污染）
 * 供 Service 层 (ServiceVO) 与 Repository 层 (RepositoryVO) 继承使用
 */
export interface BasePageParam {
  page: number;
  pageSize: number;
  sortKey?: string;
  sortType?: SortType;
}

/**
 * Controller 层公共分页入参基类（承载 Swagger 文档注解与 class-validator 校验）
 */
export class BasePageRequest implements BasePageParam {
  @ApiPropertyOptional({ description: '页码（从 1 开始）', default: 1, example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ description: '每页条数（最大 100）', default: 20, example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;

  @ApiPropertyOptional({
    description: '优先排序字段名（传入后置顶为第一排序优先级，其余默认排序顺延）',
    example: 'num',
  })
  @IsOptional()
  @IsString()
  sortKey?: string;

  /** 兼容前端传 'desc' / 'DESC' / 'asc' / 'ASC' */
  @ApiPropertyOptional({
    description: '排序方向（兼容大小写 asc/desc）',
    enum: SortType,
    example: SortType.DESC,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsEnum(SortType)
  sortType?: SortType;
}
