import { BasePageParam } from '../../../../common/request/base-page.request';

export interface OrderQueryServiceVo extends BasePageParam {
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
