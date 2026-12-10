import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('t_shop')
export class ShopEntity {
  @PrimaryGeneratedColumn({ name: 'id' })
  id: number;

  @Column({ name: 'tenant_id' })
  tenantId: string;

  @Column({ name: 'shop_name' })
  shopName: string;

  @Column({ name: 'is_deleted', type: 'int', default: 0 })
  isDeleted: number;
}
