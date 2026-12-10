import { Injectable } from '@nestjs/common';

/**
 * 关联表 Repository：通过 static readonly 统一维护表名与物理字段名常量
 */
@Injectable()
export class CustomerRepository {
  static readonly TABLE_NAME = 't_customer';
  static readonly ALIAS = 'c';

  static readonly COL_ID = 'id';
  static readonly COL_NAME = 'name';

  static col(column: string, alias: string = CustomerRepository.ALIAS): string {
    return `${alias}.${column}`;
  }
}
