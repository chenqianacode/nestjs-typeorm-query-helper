import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import {
  DateFormat,
  QueryHelper,
  SortRule,
  SqlExpr,
} from '../../../../common/database/query.helper';
import { SortType } from '../../../../common/request/base-page.request';
import { OrderEntity } from '../entities/order.entity';
import { IOrderRepository } from '../IOrderRepository';
import { OrderQueryRepositoryVo, OrderRepositoryVo } from '../repositoryvo/order.repository-vo';
import { CustomerRepository } from './CustomerRepository';
import { ShopRepository } from './ShopRepository';

@Injectable()
export class OrderRepository implements IOrderRepository {
  // ==================== 1. 表名、语义化别名与物理列名常量 (static readonly) ====================
  static readonly TABLE_NAME = 't_order';
  static readonly ALIAS = 'ord';

  static readonly COL_ID = 'id';
  static readonly COL_TENANT_ID = 'tenant_id';
  static readonly COL_ORDER_NO = 'order_no';
  static readonly COL_CUSTOMER_ID = 'customer_id';
  static readonly COL_SHOP_ID = 'shop_id';
  static readonly COL_PRIORITY = 'priority';
  static readonly COL_NUM = 'num';
  static readonly COL_SHIPPED_NUM = 'shipped_num';
  static readonly COL_AMOUNT = 'amount';
  static readonly COL_STATUS = 'status';
  static readonly COL_REFUND_AMOUNT = 'refund_amount';
  static readonly COL_REFUND_TIME = 'refund_time';
  static readonly COL_CREATED_AT = 'created_at';

  // ==================== 2. 默认 5 项降序规则（全引用 static readonly + QueryHelper.col） ====================
  private static readonly DEFAULT_SORTS: SortRule[] = [
    {
      key: 'priority',
      column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_PRIORITY),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'amount',
      column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_AMOUNT),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'num',
      column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_NUM),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'status',
      column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_STATUS),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'createdAt',
      column: QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_CREATED_AT),
      defaultOrder: SortType.DESC,
    },
  ];

  constructor(
    // [LaKeel Cloud 2.1.* 接入点]：保留工程既有的框架基类继承或 Repository / EntityManager 注入方式
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  private createOrderQB(): SelectQueryBuilder<OrderEntity> {
    return this.repo.createQueryBuilder(OrderRepository.ALIAS);
  }

  // ==================== 3. 标准四步无侵入查询流水线 ====================
  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;
    const col = QueryHelper.col;

    const qb = this.createOrderQB();

    // Step 1: SELECT（含 SqlExpr 时间格式化、类型转换、空值兜底） & 多条件 JOIN
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: SqlExpr.toInt(col(O.ALIAS, O.COL_ID)),
        orderNo: col(O.ALIAS, O.COL_ORDER_NO),
        num: SqlExpr.toInt(col(O.ALIAS, O.COL_NUM)),
        // PostgreSQL decimal/numeric 在 getRawMany 中默认返回 string，用 SqlExpr.toFloat 直接转为 number
        amount: SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0)),
        status: SqlExpr.toInt(col(O.ALIAS, O.COL_STATUS)),
        // 空值转空串兜底：COALESCE(cust.name, '')
        customerName: SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), ''),
        shopName: col(S.ALIAS, S.COL_SHOP_NAME),
        // 时间格式化：TO_CHAR(ord.created_at, 'YYYY/MM/DD HH24:MI:SS')
        createdAtStr: SqlExpr.formatDate(
          col(O.ALIAS, O.COL_CREATED_AT),
          DateFormat.DATETIME_SLASH,
        ),
      })
      // 多条件 LEFT JOIN 1：主键匹配 + 多租户 ID 匹配 + 关联表未删除（自动生成唯一参数 :jp_cust_is_deleted_0）
      .leftJoinTable(C.TABLE_NAME, C.ALIAS, (on) => {
        on.eqCol(col(C.ALIAS, C.COL_ID), col(O.ALIAS, O.COL_CUSTOMER_ID))
          .eqCol(col(C.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(C.ALIAS, C.COL_IS_DELETED), 0);
      })
      // 多条件 LEFT JOIN 2：同样判断 is_deleted = 0，自动生成 :jp_shop_is_deleted_1，与上一张表绝不冲突！
      .leftJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
        on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))
          .eqCol(col(S.ALIAS, S.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(S.ALIAS, S.COL_IS_DELETED), 0);
      });

    // Step 2: 动态 WHERE（支持 PostgreSQL 大小写不敏感 ilike、前置条件分支 when 与跨列原生比较 rawWhen）
    QueryHelper.where(qb)
      .likeRight(col(O.ALIAS, O.COL_ORDER_NO), vo.orderNo)
      .ilike(col(C.ALIAS, C.COL_NAME), vo.customerName)
      .ilike(col(S.ALIAS, S.COL_SHOP_NAME), vo.shopName)
      .eq(col(O.ALIAS, O.COL_STATUS), vo.status)
      // 前置业务条件：当 status === 3（已退款）时，才拼接退款时间与最低退款金额过滤
      .when(vo.status === 3, (w) => {
        w.isNotNull(col(O.ALIAS, O.COL_REFUND_TIME))
          .gte(col(O.ALIAS, O.COL_REFUND_AMOUNT), vo.minRefundAmount);
      })
      // 跨列原生条件：仅当 onlyPartialShipped 为 true 时拼接
      .rawWhen(
        vo.onlyPartialShipped,
        `${col(O.ALIAS, O.COL_SHIPPED_NUM)} < ${col(O.ALIAS, O.COL_NUM)}`,
      )
      .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime)
      .keyword([col(O.ALIAS, O.COL_ORDER_NO), col(C.ALIAS, C.COL_NAME)], vo.keyword, true);

    // Step 3: 优先级动态排序（同时开放关联表字段参与置顶排序）
    QueryHelper.applyPrioritySort(qb, vo, O.DEFAULT_SORTS, {
      customerName: col(C.ALIAS, C.COL_NAME),
      shopName: col(S.ALIAS, S.COL_SHOP_NAME),
    });

    // Step 4: 执行平铺投影分页，直接输出 [OrderRepositoryVo[], total]
    return QueryHelper.paginateRaw<OrderRepositoryVo>(qb, vo);
  }
}
