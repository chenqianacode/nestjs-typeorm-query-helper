import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { COMMON_DB_COLUMNS } from '../../common/constants';
import { defineTable } from '../../common/database/table';
import { DeleteFlag } from '../../common/enums';

export const ShopTable = defineTable('t_shop', {
  ID: COMMON_DB_COLUMNS.ID,
  TENANT_ID: COMMON_DB_COLUMNS.TENANT_ID,
  SHOP_NAME: 'shop_name',
  IS_DELETED: COMMON_DB_COLUMNS.IS_DELETED,
});

@Entity(ShopTable.$table)
export class ShopEntity {
  @PrimaryGeneratedColumn({ name: ShopTable.cols.ID })
  id: number;

  @Column({ name: ShopTable.cols.TENANT_ID })
  tenantId: string;

  @Column({ name: ShopTable.cols.SHOP_NAME })
  shopName: string;

  @Column({
    name: ShopTable.cols.IS_DELETED,
    type: 'int',
    default: DeleteFlag.NOT_DELETED,
  })
  isDeleted: DeleteFlag;
}
