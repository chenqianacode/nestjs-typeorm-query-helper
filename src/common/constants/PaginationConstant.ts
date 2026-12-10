/**
 * 分页默认配置与边界常量
 */
export const PAGINATION_DEFAULT = {
  /** 默认页码（从 1 开始） */
  PAGE: 1,
  /** 默认每页条数 */
  PAGE_SIZE: 20,
  /** 最小页码 */
  MIN_PAGE: 1,
  /** 最小每页条数 */
  MIN_PAGE_SIZE: 1,
  /** 单页最大允许条数（防止深分页/大查询拖垮数据库） */
  MAX_PAGE_SIZE: 100,
} as const;
