import { BasePageParam } from '../../../../common/request/base-page.request';

// ==================== 1. 列表查询 ServiceVO ====================

export interface OrderQueryServiceVo extends BasePageParam {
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

export interface OrderServiceVo {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: number;
  customerName: string;
  shopName?: string;
  createdAtStr: string;
}

// ==================== 2. 单表集计 & 多表分组集计 ServiceVO ====================

export interface OrderSummaryServiceVo {
  totalCount: number;
  totalNum: number;
  totalAmount: number;
  avgAmount: number;
  paidAmount: number;
  refundCount: number;
}

export interface OrderCustomerShopStatsQueryServiceVo extends BasePageParam {
  tenantId?: string;
  startTime?: string;
  endTime?: string;
  minTotalAmount?: number;
  minOrderCount?: number;
}

export interface OrderCustomerShopStatsServiceVo {
  customerId: number;
  customerName: string;
  shopId: number;
  shopName: string;
  orderCount: number;
  totalNum: number;
  totalAmount: number;
  refundCount: number;
}

// ==================== 3. 新增 / 修改 ServiceVO ====================

export interface CreateOrderServiceVo {
  tenantId: string;
  orderNo: string;
  customerId?: number;
  shopId?: number;
  priority?: number;
  num: number;
  amount: number;
}

export interface UpdateOrderServiceVo {
  tenantId: string;
  id: number;
  priority?: number;
  num?: number;
  amount?: number;
  status?: number;
}
