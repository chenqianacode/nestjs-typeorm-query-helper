import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('t_customer')
export class CustomerEntity {
  @PrimaryGeneratedColumn({ name: 'id' })
  id: number;

  @Column({ name: 'tenant_id' })
  tenantId: string;

  @Column({ name: 'name' })
  name: string;

  @Column({ name: 'is_deleted', type: 'int', default: 0 })
  isDeleted: number;
}
