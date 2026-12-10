import { PageQuery } from '../../common/request/BasePageRequest';
import { OrderStatus } from '../enums/OrderEnum';

// ==================== 1. 查询与筛选契约（Filter & Query） ====================

/**
 * 订单主表基础筛选条件（单表汇总与多表列表共用同一筛选口径）
 */
export interface OrderSummaryFilter {
  tenantId: string;
  orderNo?: string;
  status?: OrderStatus;
  minRefundAmount?: number;
  onlyPartialShipped?: boolean;
  startTime?: string;
  endTime?: string;
}

/**
 * 订单列表多表关联筛选条件（在主表条件基础上扩展客户/店铺关联过滤）
 */
export interface OrderListFilter extends OrderSummaryFilter {
  customerName?: string;
  shopName?: string;
  keyword?: string;
}

/**
 * 订单分页列表查询参数
 */
export interface OrderPageQuery extends OrderListFilter, PageQuery {}

/**
 * 客户 + 店铺维度分组统计分页查询参数
 */
export interface CustomerShopStatsQuery extends PageQuery {
  tenantId: string;
  startTime?: string;
  endTime?: string;
  minTotalAmount?: number;
  minOrderCount?: number;
}

// ==================== 2. 只读投影与统计结果模型（Read Models） ====================

/**
 * 订单列表单行读模型
 */
export interface OrderListItem {
  id: number;
  orderNo: string;
  num: number;
  amount: number;
  status: OrderStatus;
  customerName: string;
  shopName?: string;
  createdAtStr: string;
}

/**
 * 订单单表汇总统计指标
 */
export interface OrderSummary {
  totalCount: number;
  totalNum: number;
  totalAmount: number;
  avgAmount: number;
  paidAmount: number;
  refundCount: number;
}

/**
 * 客户 + 店铺维度分组聚合统计项
 */
export interface CustomerShopOrderStats {
  customerId: number;
  customerName: string;
  shopId: number;
  shopName: string;
  orderCount: number;
  totalNum: number;
  totalAmount: number;
  refundCount: number;
}

// ==================== 3. 业务写命令与持久化载荷（Command / Record / Patch） ====================

/**
 * Service 层创建订单命令
 */
export interface CreateOrderCommand {
  tenantId: string;
  orderNo: string;
  customerId?: number;
  shopId?: number;
  priority?: number;
  num: number;
  amount: number;
}

/**
 * Repository 层新增订单持久化记录
 */
export interface NewOrderRecord extends CreateOrderCommand {
  status?: OrderStatus;
}

/**
 * Service 层修改订单命令（含目标定位与业务可改字段）
 */
export interface UpdateOrderCommand {
  tenantId: string;
  id: number;
  priority?: number;
  num?: number;
  amount?: number;
  status?: OrderStatus;
  refundAmount?: number | null;
}

/**
 * Repository 层订单局部更新持久化补丁（由 Service 计算衍生状态字段如 refundTime）
 */
export interface OrderUpdatePatch {
  priority?: number;
  num?: number;
  amount?: number;
  status?: OrderStatus;
  refundAmount?: number | null;
  refundTime?: Date | null;
}

/**
 * Service 层订单发货数量累加命令
 */
export interface ShipOrderCommand {
  tenantId: string;
  id: number;
  shippedDelta: number;
}
