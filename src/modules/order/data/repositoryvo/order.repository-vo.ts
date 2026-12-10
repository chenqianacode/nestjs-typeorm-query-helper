import { BasePageParam } from '../../../../common/request/base-page.request';

/**
 * Repository 层查询入参 VO（纯面向持久化查询的物理过滤参数）
 * 当字段与 Service 层一致时可直接继承或扩展物理层专用字段，避免重复手抄
 */
export interface OrderQueryRepositoryVo extends BasePageParam {
  orderNo?: string;
  status?: number;
  customerName?: string;
  shopName?: string;
  minRefundAmount?: number;
  onlyPartialShipped?: boolean;
  startTime?: string;
  endTime?: string;
  keyword?: string;
}

/**
 * Repository 层多表 JOIN 平铺投影出参 VO
 * 承接多表关联查询结果，既保持 Entity 纯洁性，又避免 Repository 反向依赖上层 Service/Controller
 */
export interface OrderRepositoryVo {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: number;
  customerName?: string;
  shopName?: string;
  createdAt: Date;
}
