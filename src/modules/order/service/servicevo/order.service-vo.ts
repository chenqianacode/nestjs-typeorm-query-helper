import { BasePageParam } from '../../../../common/request/base-page.request';

/**
 * Service 层查询入参 VO（纯 TypeScript 接口，零 Swagger / ORM 装饰器污染，支持 HTTP / Cron / MQ 多入口复用）
 */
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

/**
 * Service 层业务出参 VO
 */
export interface OrderServiceVo {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: number;
  customerName: string;
  shopName?: string;
  createdAt: Date;
}
