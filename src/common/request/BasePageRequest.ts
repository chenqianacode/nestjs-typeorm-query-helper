import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PAGINATION_DEFAULT } from '../constants';
import { ToQueryNumber } from '../decorators/TransformDecorators';
import { SortType } from '../enums';

/**
 * 纯净分页与排序查询契约（零 Swagger / Validator 装饰器污染，供 Service 与 Repository 层复用）
 */
export interface PageQuery {
  page: number;
  pageSize: number;
  sortKey?: string;
  sortType?: SortType;
}

/**
 * Controller 层公共分页查询入参基类（承载 Swagger 文档注解与安全 Query 参数转换校验）
 */
export class BasePageRequest implements PageQuery {
  @ApiPropertyOptional({
    description: `页码（从 ${PAGINATION_DEFAULT.MIN_PAGE} 开始）`,
    default: PAGINATION_DEFAULT.PAGE,
    example: PAGINATION_DEFAULT.PAGE,
  })
  @IsOptional()
  @ToQueryNumber(PAGINATION_DEFAULT.PAGE)
  @IsInt()
  @Min(PAGINATION_DEFAULT.MIN_PAGE)
  page: number = PAGINATION_DEFAULT.PAGE;

  @ApiPropertyOptional({
    description: `每页条数（最大 ${PAGINATION_DEFAULT.MAX_PAGE_SIZE}）`,
    default: PAGINATION_DEFAULT.PAGE_SIZE,
    example: PAGINATION_DEFAULT.PAGE_SIZE,
  })
  @IsOptional()
  @ToQueryNumber(PAGINATION_DEFAULT.PAGE_SIZE)
  @IsInt()
  @Min(PAGINATION_DEFAULT.MIN_PAGE_SIZE)
  @Max(PAGINATION_DEFAULT.MAX_PAGE_SIZE)
  pageSize: number = PAGINATION_DEFAULT.PAGE_SIZE;

  @ApiPropertyOptional({
    description: '排序字段名（匹配白名单后置顶为第一排序列，后接确定性兜底排序）',
    example: 'num',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsString()
  sortKey?: string;

  /** 兼容前端传 'desc' / 'DESC' / 'asc' / 'ASC'，空串自动回退为 undefined */
  @ApiPropertyOptional({
    description: '排序方向（兼容大小写 asc/desc）',
    enum: SortType,
    example: SortType.DESC,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed.toUpperCase();
  })
  @IsEnum(SortType)
  sortType?: SortType;
}
