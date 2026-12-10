import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryHelper, SortRule } from '../../../../common/database/query.helper';
import { SortType } from '../../../../common/request/base-page.request';
import { OrderEntity } from '../entities/order.entity';
import { IOrderRepository } from '../IOrderRepository';
import { OrderQueryRepositoryVo, OrderRepositoryVo } from '../repositoryvo/order.repository-vo';
import { CustomerRepository } from './CustomerRepository';
import { ShopRepository } from './ShopRepository';

@Injectable()
export class OrderRepository implements IOrderRepository {
  // ==================== 1. 表名与物理列名常量 (static readonly) ====================
  static readonly TABLE_NAME = 't_order';
  static readonly ALIAS = 'o';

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

  /** 自动拼装 `别名.物理列名`，彻底消灭 SQL 魔法字符串 */
  static col(column: string, alias: string = OrderRepository.ALIAS): string {
    return `${alias}.${column}`;
  }

  // ==================== 2. 默认 5 项降序规则（全引用 static readonly） ====================
  // 若前端传 sortKey='num', sortType='desc'，
  // 实际 SQL 排序自动重排为：o.num DESC -> o.priority DESC -> o.amount DESC -> o.status DESC -> o.created_at DESC
  private static readonly DEFAULT_SORTS: SortRule[] = [
    {
      key: 'priority',
      column: OrderRepository.col(OrderRepository.COL_PRIORITY),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'amount',
      column: OrderRepository.col(OrderRepository.COL_AMOUNT),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'num',
      column: OrderRepository.col(OrderRepository.COL_NUM),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'status',
      column: OrderRepository.col(OrderRepository.COL_STATUS),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'createdAt',
      column: OrderRepository.col(OrderRepository.COL_CREATED_AT),
      defaultOrder: SortType.DESC,
    },
  ];

  constructor(
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  // ==================== 3. 标准四步查询流水线 ====================
  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;

    const qb = this.repo.createQueryBuilder(O.ALIAS);

    // Step 1: SELECT & JOIN（全常量投影至 OrderRepositoryVo，支持常驻连表与按需动态连表）
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: O.col(O.COL_ID),
        orderNo: O.col(O.COL_ORDER_NO),
        num: O.col(O.COL_NUM),
        amount: O.col(O.COL_AMOUNT),
        status: O.col(O.COL_STATUS),
        createdAt: O.col(O.COL_CREATED_AT),
        customerName: C.col(C.COL_NAME),
        shopName: S.col(S.COL_SHOP_NAME),
      })
      .leftJoinTable(
        C.TABLE_NAME,
        C.ALIAS,
        `${C.col(C.COL_ID)} = ${O.col(O.COL_CUSTOMER_ID)}`,
      )
      .leftJoinTable(
        S.TABLE_NAME,
        S.ALIAS,
        `${S.col(S.COL_ID)} = ${O.col(O.COL_SHOP_ID)} AND ${S.col(S.COL_IS_DELETED)} = :isDel`,
        { isDel: 0 },
      );

    // Step 2: 动态 WHERE（空值自动跳过，0/false 保留，支持 status === 3 等条件分支）
    QueryHelper.where(qb)
      .likeRight(O.col(O.COL_ORDER_NO), vo.orderNo)
      .like(C.col(C.COL_NAME), vo.customerName)
      .like(S.col(S.COL_SHOP_NAME), vo.shopName)
      .eq(O.col(O.COL_STATUS), vo.status)
      // 前置业务条件：当 status === 3（已退款）时，才拼接退款时间与最低退款金额过滤
      .when(vo.status === 3, (w) => {
        w.isNotNull(O.col(O.COL_REFUND_TIME))
          .gte(O.col(O.COL_REFUND_AMOUNT), vo.minRefundAmount);
      })
      // 跨列原生条件：仅当 onlyPartialShipped 为 true 时拼接
      .rawWhen(
        vo.onlyPartialShipped,
        `${O.col(O.COL_SHIPPED_NUM)} < ${O.col(O.COL_NUM)}`,
      )
      .between(O.col(O.COL_CREATED_AT), vo.startTime, vo.endTime)
      .keyword([O.col(O.COL_ORDER_NO), C.col(C.COL_NAME)], vo.keyword);

    // Step 3: 优先级动态排序（同时开放关联表字段参与置顶排序）
    QueryHelper.applyPrioritySort(qb, vo, O.DEFAULT_SORTS, {
      customerName: C.col(C.COL_NAME),
      shopName: S.col(S.COL_SHOP_NAME),
    });

    // Step 4: 执行平铺投影分页，直接输出 [OrderRepositoryVo[], total]
    return QueryHelper.paginateRaw<OrderRepositoryVo>(qb, vo);
  }
}
