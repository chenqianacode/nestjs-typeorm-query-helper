import { Injectable } from '@nestjs/common';

/**
 * 关联表 Repository：通过 static readonly 统一维护表名与物理字段名常量
 */
@Injectable()
export class ShopRepository {
  static readonly TABLE_NAME = 't_shop';
  static readonly ALIAS = 's';

  static readonly COL_ID = 'id';
  static readonly COL_SHOP_NAME = 'shop_name';
  static readonly COL_IS_DELETED = 'is_deleted';

  static col(column: string, alias: string = ShopRepository.ALIAS): string {
    return `${alias}.${column}`;
  }
}
