import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('t_order')
export class OrderEntity {
  @PrimaryGeneratedColumn({ name: 'id' })
  id: number;

  @Column({ name: 'tenant_id' })
  tenantId: string;

  @Column({ name: 'order_no', unique: true })
  orderNo: string;

  @Column({ name: 'customer_id', type: 'int', nullable: true })
  customerId?: number;

  @Column({ name: 'shop_id', type: 'int', nullable: true })
  shopId?: number;

  @Column({ name: 'priority', type: 'int', default: 0 })
  priority: number;

  @Column({ name: 'num', type: 'int', default: 1 })
  num: number;

  @Column({ name: 'shipped_num', type: 'int', default: 0 })
  shippedNum: number;

  @Column({ name: 'amount', type: 'decimal', precision: 10, scale: 2, default: 0 })
  amount: number;

  @Column({ name: 'status', type: 'int', default: 0 })
  status: number;

  @Column({ name: 'refund_amount', type: 'decimal', precision: 10, scale: 2, nullable: true })
  refundAmount?: number;

  @Column({ name: 'refund_time', type: 'timestamp', nullable: true })
  refundTime?: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
