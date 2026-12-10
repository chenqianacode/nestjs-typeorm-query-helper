import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { COMMON_DB_COLUMNS } from '../../common/constants';
import { defineTable } from '../../common/database/table';
import { DeleteFlag } from '../../common/enums';
import { OrderStatus } from '../enums/OrderEnum';

export const OrderTable = defineTable('t_order', {
  ID: COMMON_DB_COLUMNS.ID,
  TENANT_ID: COMMON_DB_COLUMNS.TENANT_ID,
  ORDER_NO: 'order_no',
  CUSTOMER_ID: 'customer_id',
  SHOP_ID: 'shop_id',
  PRIORITY: 'priority',
  NUM: 'num',
  SHIPPED_NUM: 'shipped_num',
  AMOUNT: 'amount',
  STATUS: 'status',
  REFUND_AMOUNT: 'refund_amount',
  REFUND_TIME: 'refund_time',
  IS_DELETED: COMMON_DB_COLUMNS.IS_DELETED,
  CREATED_AT: COMMON_DB_COLUMNS.CREATED_AT,
  UPDATED_AT: COMMON_DB_COLUMNS.UPDATED_AT,
});

@Entity(OrderTable.$table)
@Index(['tenantId', 'orderNo'], { unique: true })
export class OrderEntity {
  @PrimaryGeneratedColumn({ name: OrderTable.cols.ID })
  id: number;

  @Column({ name: OrderTable.cols.TENANT_ID })
  tenantId: string;

  @Column({ name: OrderTable.cols.ORDER_NO })
  orderNo: string;

  @Column({ name: OrderTable.cols.CUSTOMER_ID, type: 'int', nullable: true })
  customerId?: number | null;

  @Column({ name: OrderTable.cols.SHOP_ID, type: 'int', nullable: true })
  shopId?: number | null;

  @Column({ name: OrderTable.cols.PRIORITY, type: 'int', default: 0 })
  priority: number;

  @Column({ name: OrderTable.cols.NUM, type: 'int', default: 1 })
  num: number;

  @Column({ name: OrderTable.cols.SHIPPED_NUM, type: 'int', default: 0 })
  shippedNum: number;

  @Column({
    name: OrderTable.cols.AMOUNT,
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
  })
  amount: string;

  @Column({
    name: OrderTable.cols.STATUS,
    type: 'int',
    default: OrderStatus.PENDING_PAYMENT,
  })
  status: OrderStatus;

  @Column({
    name: OrderTable.cols.REFUND_AMOUNT,
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  refundAmount?: string | null;

  @Column({
    name: OrderTable.cols.REFUND_TIME,
    type: 'timestamptz',
    nullable: true,
  })
  refundTime?: Date | null;

  @Column({
    name: OrderTable.cols.IS_DELETED,
    type: 'int',
    default: DeleteFlag.NOT_DELETED,
  })
  isDeleted: DeleteFlag;

  @CreateDateColumn({ name: OrderTable.cols.CREATED_AT, type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: OrderTable.cols.UPDATED_AT, type: 'timestamptz' })
  updatedAt: Date;
}
