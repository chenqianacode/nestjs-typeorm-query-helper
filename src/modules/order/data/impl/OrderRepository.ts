import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import {
  DateFormat,
  QueryHelper,
  SortRule,
  SqlExpr,
} from '../../../../common/database/query.helper';
import { WriteHelper } from '../../../../common/database/write.helper';
import { SortType } from '../../../../common/request/base-page.request';
import { OrderEntity } from '../entities/order.entity';
import { IOrderRepository } from '../IOrderRepository';
import {
  CreateOrderRepositoryVo,
  OrderCustomerShopStatsQueryRepositoryVo,
  OrderCustomerShopStatsRepositoryVo,
  OrderQueryRepositoryVo,
  OrderRepositoryVo,
  OrderSummaryRepositoryVo,
  UpdateOrderRepositoryVo,
} from '../repositoryvo/order.repository-vo';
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
  static readonly COL_IS_DELETED = 'is_deleted';
  static readonly COL_CREATED_AT = 'created_at';
  static readonly COL_UPDATED_AT = 'updated_at';

  // 列表默认 5 项降序规则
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

  // 多表分组集计报表默认排序规则（直接支持按集计表达式 SqlExpr 置顶重排！）
  private static readonly STATS_DEFAULT_SORTS: SortRule[] = [
    {
      key: 'totalAmount',
      column: SqlExpr.sumFloat(
        QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_AMOUNT),
      ),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'orderCount',
      column: SqlExpr.countInt(
        QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_ID),
      ),
      defaultOrder: SortType.DESC,
    },
    {
      key: 'totalNum',
      column: SqlExpr.sumInt(
        QueryHelper.col(OrderRepository.ALIAS, OrderRepository.COL_NUM),
      ),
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

  // ==================== 2. 多表列表分页查询 ====================

  async findPage(vo: OrderQueryRepositoryVo): Promise<[OrderRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;
    const col = QueryHelper.col;

    const qb = this.createOrderQB();

    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderRepositoryVo>({
        id: SqlExpr.toInt(col(O.ALIAS, O.COL_ID)),
        orderNo: col(O.ALIAS, O.COL_ORDER_NO),
        num: SqlExpr.toInt(col(O.ALIAS, O.COL_NUM)),
        amount: SqlExpr.toFloat(SqlExpr.coalesce(col(O.ALIAS, O.COL_AMOUNT), 0)),
        status: SqlExpr.toInt(col(O.ALIAS, O.COL_STATUS)),
        customerName: SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), ''),
        shopName: col(S.ALIAS, S.COL_SHOP_NAME),
        createdAtStr: SqlExpr.formatDate(
          col(O.ALIAS, O.COL_CREATED_AT),
          DateFormat.DATETIME_SLASH,
        ),
      })
      .leftJoinTable(C.TABLE_NAME, C.ALIAS, (on) => {
        on.eqCol(col(C.ALIAS, C.COL_ID), col(O.ALIAS, O.COL_CUSTOMER_ID))
          .eqCol(col(C.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(C.ALIAS, C.COL_IS_DELETED), 0);
      })
      .leftJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
        on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))
          .eqCol(col(S.ALIAS, S.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(S.ALIAS, S.COL_IS_DELETED), 0);
      });

    QueryHelper.where(qb)
      .eq(col(O.ALIAS, O.COL_IS_DELETED), 0)
      .eq(col(O.ALIAS, O.COL_TENANT_ID), vo.tenantId)
      .likeRight(col(O.ALIAS, O.COL_ORDER_NO), vo.orderNo)
      .ilike(col(C.ALIAS, C.COL_NAME), vo.customerName)
      .ilike(col(S.ALIAS, S.COL_SHOP_NAME), vo.shopName)
      .eq(col(O.ALIAS, O.COL_STATUS), vo.status)
      .when(vo.status === 3, (w) => {
        w.isNotNull(col(O.ALIAS, O.COL_REFUND_TIME))
          .gte(col(O.ALIAS, O.COL_REFUND_AMOUNT), vo.minRefundAmount);
      })
      .rawWhen(
        vo.onlyPartialShipped,
        `${col(O.ALIAS, O.COL_SHIPPED_NUM)} < ${col(O.ALIAS, O.COL_NUM)}`,
      )
      .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime)
      .keyword([col(O.ALIAS, O.COL_ORDER_NO), col(C.ALIAS, C.COL_NAME)], vo.keyword, true);

    QueryHelper.applyPrioritySort(qb, vo, O.DEFAULT_SORTS, {
      customerName: col(C.ALIAS, C.COL_NAME),
      shopName: col(S.ALIAS, S.COL_SHOP_NAME),
    });

    return QueryHelper.paginateRaw<OrderRepositoryVo>(qb, vo);
  }

  // ==================== 3. 单表集計（全量/条件汇总，一次 SQL 算出多状态指标） ====================

  async getSingleTableSummary(
    vo: OrderQueryRepositoryVo,
  ): Promise<OrderSummaryRepositoryVo> {
    const O = OrderRepository;
    const col = QueryHelper.col;
    const qb = this.createOrderQB();

    QueryHelper.joinSelect(qb, O.ALIAS).selectColumnsAs<OrderSummaryRepositoryVo>({
      totalCount: SqlExpr.countInt(col(O.ALIAS, O.COL_ID)),
      totalNum: SqlExpr.sumInt(col(O.ALIAS, O.COL_NUM)),
      totalAmount: SqlExpr.sumFloat(col(O.ALIAS, O.COL_AMOUNT)),
      avgAmount: SqlExpr.avgFloat(col(O.ALIAS, O.COL_AMOUNT), 2),
      // 条件集计：已支付 (status = 1) 的金额合计
      paidAmount: SqlExpr.sumFloatWhen(
        `${col(O.ALIAS, O.COL_STATUS)} = 1`,
        col(O.ALIAS, O.COL_AMOUNT),
      ),
      // 条件集计：已退款 (status = 3) 的订单笔数
      refundCount: SqlExpr.countIntWhen(`${col(O.ALIAS, O.COL_STATUS)} = 3`),
    });

    QueryHelper.where(qb)
      .eq(col(O.ALIAS, O.COL_IS_DELETED), 0)
      .eq(col(O.ALIAS, O.COL_TENANT_ID), vo.tenantId)
      .likeRight(col(O.ALIAS, O.COL_ORDER_NO), vo.orderNo)
      .eq(col(O.ALIAS, O.COL_STATUS), vo.status)
      .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime);

    const row = await QueryHelper.getRawOne<OrderSummaryRepositoryVo>(qb);
    return (
      row ?? {
        totalCount: 0,
        totalNum: 0,
        totalAmount: 0,
        avgAmount: 0,
        paidAmount: 0,
        refundCount: 0,
      }
    );
  }

  // ==================== 4. 多表分组集計（JOIN + GROUP BY + HAVING + 分组分页） ====================

  async findCustomerShopStatsPage(
    vo: OrderCustomerShopStatsQueryRepositoryVo,
  ): Promise<[OrderCustomerShopStatsRepositoryVo[], number]> {
    const O = OrderRepository;
    const C = CustomerRepository;
    const S = ShopRepository;
    const col = QueryHelper.col;

    const qb = this.createOrderQB();

    // (1) 多表关联与集计列投影
    QueryHelper.joinSelect(qb, O.ALIAS)
      .selectColumnsAs<OrderCustomerShopStatsRepositoryVo>({
        customerId: SqlExpr.toInt(col(C.ALIAS, C.COL_ID)),
        customerName: SqlExpr.coalesce(col(C.ALIAS, C.COL_NAME), ''),
        shopId: SqlExpr.toInt(col(S.ALIAS, S.COL_ID)),
        shopName: SqlExpr.coalesce(col(S.ALIAS, S.COL_SHOP_NAME), ''),
        orderCount: SqlExpr.countInt(col(O.ALIAS, O.COL_ID)),
        totalNum: SqlExpr.sumInt(col(O.ALIAS, O.COL_NUM)),
        totalAmount: SqlExpr.sumFloat(col(O.ALIAS, O.COL_AMOUNT)),
        refundCount: SqlExpr.countIntWhen(`${col(O.ALIAS, O.COL_STATUS)} = 3`),
      })
      .innerJoinTable(C.TABLE_NAME, C.ALIAS, (on) => {
        on.eqCol(col(C.ALIAS, C.COL_ID), col(O.ALIAS, O.COL_CUSTOMER_ID))
          .eqCol(col(C.ALIAS, C.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(C.ALIAS, C.COL_IS_DELETED), 0);
      })
      .innerJoinTable(S.TABLE_NAME, S.ALIAS, (on) => {
        on.eqCol(col(S.ALIAS, S.COL_ID), col(O.ALIAS, O.COL_SHOP_ID))
          .eqCol(col(S.ALIAS, S.COL_TENANT_ID), col(O.ALIAS, O.COL_TENANT_ID))
          .eq(col(S.ALIAS, S.COL_IS_DELETED), 0);
      });

    // (2) 分组前明细行过滤 (WHERE)
    QueryHelper.where(qb)
      .eq(col(O.ALIAS, O.COL_IS_DELETED), 0)
      .eq(col(O.ALIAS, O.COL_TENANT_ID), vo.tenantId)
      .between(col(O.ALIAS, O.COL_CREATED_AT), vo.startTime, vo.endTime);

    // (3) GROUP BY 分组维度与 HAVING 集计后过滤
    QueryHelper.groupBy(qb)
      .fields(
        col(C.ALIAS, C.COL_ID),
        col(C.ALIAS, C.COL_NAME),
        col(S.ALIAS, S.COL_ID),
        col(S.ALIAS, S.COL_SHOP_NAME),
      )
      .havingGte(SqlExpr.sum(col(O.ALIAS, O.COL_AMOUNT)), vo.minTotalAmount)
      .havingGte(SqlExpr.count(col(O.ALIAS, O.COL_ID)), vo.minOrderCount);

    // (4) 对集计结果进行优先级置顶排序
    QueryHelper.applyPrioritySort(qb, vo, O.STATS_DEFAULT_SORTS, {
      customerName: col(C.ALIAS, C.COL_NAME),
      shopName: col(S.ALIAS, S.COL_SHOP_NAME),
    });

    // (5) paginateRaw 会自动检测到 GROUP BY 并使用子查询精准统计分组总条数
    return QueryHelper.paginateRaw<OrderCustomerShopStatsRepositoryVo>(qb, vo);
  }

  // ==================== 5. 新增 / 修改 / 删除（全部内置防全表误改误删铁闸并兼容框架事务） ====================

  async insertOne(
    vo: CreateOrderRepositoryVo,
    manager?: EntityManager,
  ): Promise<number> {
    const inserted = await WriteHelper.from(this.repo, manager).insertOne({
      tenantId: vo.tenantId,
      orderNo: vo.orderNo,
      customerId: vo.customerId,
      shopId: vo.shopId,
      priority: vo.priority ?? 0,
      num: vo.num,
      amount: vo.amount,
      status: vo.status ?? 0,
      isDeleted: 0,
    });
    return Number(inserted.id);
  }

  async insertBatch(
    list: CreateOrderRepositoryVo[],
    manager?: EntityManager,
  ): Promise<number> {
    const rows = list.map((vo) => ({
      tenantId: vo.tenantId,
      orderNo: vo.orderNo,
      customerId: vo.customerId,
      shopId: vo.shopId,
      priority: vo.priority ?? 0,
      num: vo.num,
      amount: vo.amount,
      status: vo.status ?? 0,
      isDeleted: 0,
    }));
    // 自动按每批 500 条分片写入，防止触发 PostgreSQL 65535 绑定参数上限
    return WriteHelper.from(this.repo, manager).insertBatch(rows, 500);
  }

  async updateById(
    tenantId: string,
    id: number,
    vo: UpdateOrderRepositoryVo,
    manager?: EntityManager,
  ): Promise<number> {
    const O = OrderRepository;
    // updateWhere 自动剔除 vo 中值为 undefined 的属性；注意 UPDATE 的 WHERE 中直接传物理列名（无表别名）
    return WriteHelper.from(this.repo, manager).updateWhere(
      {
        priority: vo.priority,
        num: vo.num,
        amount: vo.amount,
        status: vo.status,
        refundAmount: vo.refundAmount,
        refundTime: vo.refundTime,
        updatedAt: new Date(),
      },
      (w) => {
        w.eq(O.COL_TENANT_ID, tenantId)
          .eq(O.COL_ID, id)
          .eq(O.COL_IS_DELETED, 0);
      },
    );
  }

  async incrementShippedNum(
    tenantId: string,
    id: number,
    deltaNum: number,
    manager?: EntityManager,
  ): Promise<number> {
    const O = OrderRepository;
    // 原子更新 shipped_num = shipped_num + :delta，同时在 WHERE 中校验 shipped_num + delta <= num 防并发超发
    return WriteHelper.from(this.repo, manager).incrementWhere(
      'shippedNum',
      O.COL_SHIPPED_NUM,
      deltaNum,
      (w) => {
        w.eq(O.COL_TENANT_ID, tenantId)
          .eq(O.COL_ID, id)
          .eq(O.COL_IS_DELETED, 0)
          .rawWhen(
            deltaNum > 0,
            `${O.COL_SHIPPED_NUM} + :checkDelta <= ${O.COL_NUM}`,
            { checkDelta: deltaNum },
          );
      },
      { updatedAt: new Date() },
    );
  }

  async softDeleteById(
    tenantId: string,
    id: number,
    manager?: EntityManager,
  ): Promise<number> {
    const O = OrderRepository;
    return WriteHelper.from(this.repo, manager).softDeleteWhere(
      { isDeleted: 1, updatedAt: new Date() },
      (w) => {
        w.eq(O.COL_TENANT_ID, tenantId)
          .eq(O.COL_ID, id)
          .eq(O.COL_IS_DELETED, 0);
      },
    );
  }

  async hardDeleteById(
    tenantId: string,
    id: number,
    manager?: EntityManager,
  ): Promise<number> {
    const O = OrderRepository;
    return WriteHelper.from(this.repo, manager).deleteWhere((w) => {
      w.eq(O.COL_TENANT_ID, tenantId).eq(O.COL_ID, id);
    });
  }
}
