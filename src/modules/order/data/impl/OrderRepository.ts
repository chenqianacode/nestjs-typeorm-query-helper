import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { QueryHelper, SortRule } from '../../../../common/database/query.helper';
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
  // 若前端传 sortKey='num', sortType='desc'，
  // 实际 SQL 排序自动重排为：ord.num DESC -> ord.priority DESC -> ord.amount DESC -> ord.status DESC -> ord.created_at DESC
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
    // [LaKeel Cloud 2.1.* 接入点]：
    // 若工程既有 Repository 继承了 @lakeel/* 框架基类或通过框架上下文服务获取 EntityManager / Repository，
    // 请保留框架原生的继承与构造注入方式，不要自定义 BaseRepository 覆盖框架上下文！
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  /**
   * 统一从框架上下文获取 SelectQueryBuilder，确保保留 LaKeel Cloud 的事务传播与多租户 Schema 上下文
   */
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

    // Step 1: SELECT & JOIN（PostgreSQL 自动双引号转义驼峰别名投影至 OrderRepositoryVo）
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: col(O.ALIAS, O.COL_ID),
        orderNo: col(O.ALIAS, O.COL_ORDER_NO),
        num: col(O.ALIAS, O.COL_NUM),
        amount: col(O.ALIAS, O.COL_AMOUNT),
        status: col(O.ALIAS, O.COL_STATUS),
        createdAt: col(O.ALIAS, O.COL_CREATED_AT),
        customerName: col(C.ALIAS, C.COL_NAME),
        shopName: col(S.ALIAS, S.COL_SHOP_NAME),
      })
      .leftJoinTable(
        C.TABLE_NAME,
        C.ALIAS,
        `${col(C.ALIAS, C.COL_ID)} = ${col(O.ALIAS, O.COL_CUSTOMER_ID)}`,
      )
      .leftJoinTable(
        S.TABLE_NAME,
        S.ALIAS,
        `${col(S.ALIAS, S.COL_ID)} = ${col(O.ALIAS, O.COL_SHOP_ID)} AND ${col(S.ALIAS, S.COL_IS_DELETED)} = :isDel`,
        { isDel: 0 },
      );

    // Step 2: 动态 WHERE（支持 PostgreSQL 大小写不敏感 ilike、前置业务条件分支 when 与跨列原生比较 rawWhen）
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
