import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { COMMON_DB_COLUMNS } from '../../common/constants';
import { defineTable } from '../../common/database/table';
import { DeleteFlag } from '../../common/enums';

export const CustomerTable = defineTable('t_customer', {
  ID: COMMON_DB_COLUMNS.ID,
  TENANT_ID: COMMON_DB_COLUMNS.TENANT_ID,
  NAME: 'name',
  IS_DELETED: COMMON_DB_COLUMNS.IS_DELETED,
});

@Entity(CustomerTable.$table)
export class CustomerEntity {
  @PrimaryGeneratedColumn({ name: CustomerTable.cols.ID })
  id: number;

  @Column({ name: CustomerTable.cols.TENANT_ID })
  tenantId: string;

  @Column({ name: CustomerTable.cols.NAME })
  name: string;

  @Column({
    name: CustomerTable.cols.IS_DELETED,
    type: 'int',
    default: DeleteFlag.NOT_DELETED,
  })
  isDeleted: DeleteFlag;
}
