import { Injectable } from '@nestjs/common';

@Injectable()
export class CustomerRepository {
  static readonly TABLE_NAME = 't_customer';
  static readonly ALIAS = 'cust';

  static readonly COL_ID = 'id';
  static readonly COL_TENANT_ID = 'tenant_id';
  static readonly COL_NAME = 'name';
  static readonly COL_IS_DELETED = 'is_deleted';
}
