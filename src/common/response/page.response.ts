import { ApiProperty } from '@nestjs/swagger';

/**
 * 纯净通用分页结果接口（供 Service 层与 Repository 层跨层返回，不污染下层）
 */
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Controller 层统一分页响应类（带 Swagger 注解）
 */
export class PageResponse<T> implements PageResult<T> {
  @ApiProperty({ description: '当前页数据列表', isArray: true })
  items: T[];

  @ApiProperty({ description: '总记录数', example: 125 })
  total: number;

  @ApiProperty({ description: '当前页码', example: 1 })
  page: number;

  @ApiProperty({ description: '每页条数', example: 20 })
  pageSize: number;

  constructor(items: T[], total: number, page: number, pageSize: number) {
    this.items = items;
    this.total = total;
    this.page = page;
    this.pageSize = pageSize;
  }
}
