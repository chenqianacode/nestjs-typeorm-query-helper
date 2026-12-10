import { BasePageParam } from '../../../../common/request/base-page.request';

// ==================== 1. 列表查询 VO ====================

export interface OrderQueryRepositoryVo extends BasePageParam {
  tenantId?: string;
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

export interface OrderRepositoryVo {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: number;
  customerName: string;
  shopName?: string;
  createdAtStr: string;
}

// ==================== 2. 单表集计 & 多表集计 VO ====================

/** 单表全量汇总集计结果 VO（如列表顶部总计卡片） */
export interface OrderSummaryRepositoryVo {
  totalCount: number;
  totalNum: number;
  totalAmount: number;
  avgAmount: number;
  paidAmount: number;
  refundCount: number;
}

/** 多表分组集计查询入参 VO（按客户 + 店铺维度集计，支持 HAVING 过滤与集计列置顶排序） */
export interface OrderCustomerShopStatsQueryRepositoryVo extends BasePageParam {
  tenantId?: string;
  startTime?: string;
  endTime?: string;
  minTotalAmount?: number;
  minOrderCount?: number;
}

/** 多表分组集计结果 VO */
export interface OrderCustomerShopStatsRepositoryVo {
  customerId: number;
  customerName: string;
  shopId: number;
  shopName: string;
  orderCount: number;
  totalNum: number;
  totalAmount: number;
  refundCount: number;
}

// ==================== 3. 新增 / 修改 VO ====================

export interface CreateOrderRepositoryVo {
  tenantId: string;
  orderNo: string;
  customerId?: number;
  shopId?: number;
  priority?: number;
  num: number;
  amount: number;
  status?: number;
}

export interface UpdateOrderRepositoryVo {
  priority?: number;
  num?: number;
  amount?: number;
  status?: number;
  refundAmount?: number;
  refundTime?: Date | null;
}
