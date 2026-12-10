import { Injectable } from '@nestjs/common';

/**
 * 关联表 Repository：通过 static readonly 维护物理表名与字段名常量
 * 注意：采用语义化短别名 'cust' 而非单字母 'c'，防止多表 JOIN 别名冲突；
 * 不继承自定义 BaseRepository，避免与 LaKeel Cloud 2.1.* 框架基类冲突。
 */
@Injectable()
export class CustomerRepository {
  static readonly TABLE_NAME = 't_customer';
  static readonly ALIAS = 'cust';

  static readonly COL_ID = 'id';
  static readonly COL_NAME = 'name';
}
