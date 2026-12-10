/**
 * 订单状态枚举（归属订单业务领域，避免污染全局 common 基础包）
 */
export enum OrderStatus {
  /** 待支付 */
  PENDING_PAYMENT = 0,
  /** 已支付 */
  PAID = 1,
  /** 已发货 */
  SHIPPED = 2,
  /** 已退款 */
  REFUNDED = 3,
}
