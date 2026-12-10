import { ApiProperty } from '@nestjs/swagger';
import { PAGINATION_DEFAULT } from '../constants';

/**
 * 纯净通用分页结果接口（由 QueryHelper.paginateRaw 直接产出并跨 Repository / Service 层返回）
 */
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Controller 层统一分页响应 DTO（带 Swagger 注解与静态映射工厂）
 */
export class PageResponse<T> implements PageResult<T> {
  @ApiProperty({ description: '当前页数据列表', isArray: true })
  items: T[];

  @ApiProperty({ description: '总记录数', example: 125 })
  total: number;

  @ApiProperty({ description: '当前页码', example: PAGINATION_DEFAULT.PAGE })
  page: number;

  @ApiProperty({ description: '每页条数', example: PAGINATION_DEFAULT.PAGE_SIZE })
  pageSize: number;

  constructor(items: T[], total: number, page: number, pageSize: number) {
    this.items = items;
    this.total = total;
    this.page = page;
    this.pageSize = pageSize;
  }

  static from<TSource, TTarget = TSource>(
    result: PageResult<TSource>,
    mapItem?: (item: TSource) => TTarget,
  ): PageResponse<TTarget> {
    const mapped = mapItem
      ? result.items.map(mapItem)
      : (result.items as unknown as TTarget[]);
    return new PageResponse<TTarget>(
      mapped,
      result.total,
      result.page,
      result.pageSize,
    );
  }
}
