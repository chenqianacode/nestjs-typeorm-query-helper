import { Injectable } from '@nestjs/common';

@Injectable()
export class ShopRepository {
  static readonly TABLE_NAME = 't_shop';
  static readonly ALIAS = 'shop';

  static readonly COL_ID = 'id';
  static readonly COL_TENANT_ID = 'tenant_id';
  static readonly COL_SHOP_NAME = 'shop_name';
  static readonly COL_IS_DELETED = 'is_deleted';
}
