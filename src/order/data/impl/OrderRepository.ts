import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { BaseRepository } from '../../../common/database/BaseRepository';
import { QueryHelper, SortConfig } from '../../../common/database/QueryHelper';
import { DateFormat, SqlExpr } from '../../../common/database/SqlExprHelper';
import { WritePartialEntity } from '../../../common/database/WriteHelper';
import { DeleteFlag, SortType } from '../../../common/enums';
import { PageResult } from '../../../common/response/PageResponse';
import { CustomerTable, OrderEntity, OrderTable, ShopTable } from '../../entity';
import { OrderStatus } from '../../enums/OrderEnum';
import {
  CustomerShopOrderStats,
  CustomerShopStatsQuery,
  NewOrderRecord,
  OrderListItem,
  OrderPageQuery,
  OrderSummary,
  OrderSummaryFilter,
  OrderUpdatePatch,
} from '../../model/OrderModel';
import { IOrderRepository } from '../IOrderRepository';

export const ORDER_SORT_KEYS = {
  PRIORITY: 'priority',
  AMOUNT: 'amount',
  NUM: 'num',
  STATUS: 'status',
  CREATED_AT: 'createdAt',
  CUSTOMER_NAME: 'customerName',
  SHOP_NAME: 'shopName',
  TOTAL_AMOUNT: 'totalAmount',
  ORDER_COUNT: 'orderCount',
  TOTAL_NUM: 'totalNum',
} as const;

const ORD = OrderTable.as();
const CUST = CustomerTable.as();
const SHOP = ShopTable.as();

@Injectable()
export class OrderRepository
  extends BaseRepository<OrderEntity>
  implements IOrderRepository
{
  /**
   * 列表查询排序配置：
   * - allowed 仅声明允许前端传的排序字段白名单及各自默认方向；
   * - defaultSorts 仅保留 [created_at DESC, id DESC] 两列，既可命中复合索引，又通过唯一主键消除同时间翻页重行/漏行。
   */
  static readonly LIST_SORT_CONFIG: SortConfig = {
    allowed: {
      [ORDER_SORT_KEYS.PRIORITY]: { column: ORD.PRIORITY, defaultOrder: SortType.DESC },
      [ORDER_SORT_KEYS.AMOUNT]: { column: ORD.AMOUNT, defaultOrder: SortType.DESC },
      [ORDER_SORT_KEYS.NUM]: { column: ORD.NUM, defaultOrder: SortType.DESC },
      [ORDER_SORT_KEYS.STATUS]: { column: ORD.STATUS, defaultOrder: SortType.ASC },
      [ORDER_SORT_KEYS.CREATED_AT]: { column: ORD.CREATED_AT, defaultOrder: SortType.DESC },
      [ORDER_SORT_KEYS.CUSTOMER_NAME]: { column: CUST.NAME, defaultOrder: SortType.ASC },
      [ORDER_SORT_KEYS.SHOP_NAME]: { column: SHOP.SHOP_NAME, defaultOrder: SortType.ASC },
    },
    defaultSorts: [
      { column: ORD.CREATED_AT, order: SortType.DESC },
      { column: ORD.ID, order: SortType.DESC },
    ],
  };

  /**
   * 客户+店铺分组集计排序配置：以分组键 (customer_id, shop_id) 作为确定性唯一兜底排序
   */
  static readonly STATS_SORT_CONFIG: SortConfig = {
    allowed: {
      [ORDER_SORT_KEYS.TOTAL_AMOUNT]: {
        column: SqlExpr.sumMoney(ORD.AMOUNT),
        defaultOrder: SortType.DESC,
      },
      [ORDER_SORT_KEYS.ORDER_COUNT]: {
        column: SqlExpr.countInt(ORD.ID),
        defaultOrder: SortType.DESC,
      },
      [ORDER_SORT_KEYS.TOTAL_NUM]: {
        column: SqlExpr.sumInt(ORD.NUM),
        defaultOrder: SortType.DESC,
      },
      [ORDER_SORT_KEYS.CUSTOMER_NAME]: { column: CUST.NAME, defaultOrder: SortType.ASC },
      [ORDER_SORT_KEYS.SHOP_NAME]: { column: SHOP.SHOP_NAME, defaultOrder: SortType.ASC },
    },
    defaultSorts: [
      { column: SqlExpr.sumMoney(ORD.AMOUNT), order: SortType.DESC },
      { column: CUST.ID, order: SortType.ASC },
      { column: SHOP.ID, order: SortType.ASC },
    ],
  };

  constructor(
    @InjectRepository(OrderEntity)
    repo: Repository<OrderEntity>,
  ) {
    super(repo, ORD.$alias);
  }

  private assertRequiredTenant(tenantId: string): void {
    if (typeof tenantId !== 'string' || tenantId.trim() === '') {
      throw new Error('[OrderRepository] tenantId is required for tenant isolation.');
    }
  }

  private formatDecimal(val: number): string {
    if (!Number.isFinite(val)) {
      throw new Error(`[OrderRepository] Invalid decimal amount: ${String(val)}`);
    }
    return val.toFixed(2);
  }

  private toInsertRow(record: NewOrderRecord): WritePartialEntity<OrderEntity> {
    this.assertRequiredTenant(record.tenantId);
    return {
      tenantId: record.tenantId,
      orderNo: record.orderNo,
      customerId: record.customerId,
      shopId: record.shopId,
      priority: record.priority,
      num: record.num,
      amount: this.formatDecimal(record.amount),
      status: record.status,
    };
  }

  /**
   * 订单主表统一筛选条件（确保列表分页与单表汇总过滤口径 100% 一致）
   */
  private applyBaseOrderFilters(
    qb: SelectQueryBuilder<OrderEntity>,
    filter: OrderSummaryFilter,
  ): void {
    this.assertRequiredTenant(filter.tenantId);
    QueryHelper.where(qb)
      .eq(ORD.IS_DELETED, DeleteFlag.NOT_DELETED)
      .eq(ORD.TENANT_ID, filter.tenantId)
      .likeRight(ORD.ORDER_NO, filter.orderNo)
      .eq(ORD.STATUS, filter.status)
      .gte(ORD.REFUND_AMOUNT, filter.minRefundAmount)
      .when(filter.status === OrderStatus.REFUNDED, (w) => {
        w.isNotNull(ORD.REFUND_TIME);
      })
      .rawWhen(filter.onlyPartialShipped, `${ORD.SHIPPED_NUM} < ${ORD.NUM}`)
      .between(ORD.CREATED_AT, filter.startTime, filter.endTime);
  }

  // ==================== 1. 多表列表分页查询 ====================

  async findPage(query: OrderPageQuery): Promise<PageResult<OrderListItem>> {
    const qb = this.createQB();

    QueryHelper.select(qb)
      .selectColumnsAs<OrderListItem>({
        id: SqlExpr.toInt(ORD.ID),
        orderNo: ORD.ORDER_NO,
        num: SqlExpr.toInt(ORD.NUM),
        amount: SqlExpr.toMoney(ORD.AMOUNT),
        status: SqlExpr.toInt(ORD.STATUS),
        customerName: SqlExpr.coalesce(CUST.NAME, ''),
        shopName: SHOP.SHOP_NAME,
        createdAtStr: SqlExpr.formatDate(ORD.CREATED_AT, DateFormat.DATETIME_SLASH),
      })
      .leftJoinTable(CUST, (on) => {
        on.eqCol(CUST.ID, ORD.CUSTOMER_ID)
          .eqCol(CUST.TENANT_ID, ORD.TENANT_ID)
          .eq(CUST.IS_DELETED, DeleteFlag.NOT_DELETED);
      })
      .leftJoinTable(SHOP, (on) => {
        on.eqCol(SHOP.ID, ORD.SHOP_ID)
          .eqCol(SHOP.TENANT_ID, ORD.TENANT_ID)
          .eq(SHOP.IS_DELETED, DeleteFlag.NOT_DELETED);
      });

    this.applyBaseOrderFilters(qb, query);
    QueryHelper.where(qb)
      .ilike(CUST.NAME, query.customerName)
      .ilike(SHOP.SHOP_NAME, query.shopName)
      .keyword([ORD.ORDER_NO, CUST.NAME], query.keyword);

    QueryHelper.applySort(qb, query, OrderRepository.LIST_SORT_CONFIG);

    return QueryHelper.paginateRaw<OrderListItem>(qb, query);
  }

  // ==================== 2. 单表集計（全量/条件汇总，一条 SQL 算出多状态指标） ====================

  async getSummary(filter: OrderSummaryFilter): Promise<OrderSummary> {
    const qb = this.createQB();

    QueryHelper.select(qb).selectColumnsAs<OrderSummary>({
      totalCount: SqlExpr.countInt(ORD.ID),
      totalNum: SqlExpr.sumInt(ORD.NUM),
      totalAmount: SqlExpr.sumMoney(ORD.AMOUNT),
      avgAmount: SqlExpr.avgMoney(ORD.AMOUNT, 2),
      paidAmount: SqlExpr.sumMoneyEq(ORD.STATUS, OrderStatus.PAID, ORD.AMOUNT),
      refundCount: SqlExpr.countIntEq(ORD.STATUS, OrderStatus.REFUNDED),
    });

    this.applyBaseOrderFilters(qb, filter);

    const row = await QueryHelper.getRawOne<OrderSummary>(qb);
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

  // ==================== 3. 多表分组集計（JOIN + GROUP BY + HAVING + 分组分页） ====================

  async findCustomerShopStatsPage(
    query: CustomerShopStatsQuery,
  ): Promise<PageResult<CustomerShopOrderStats>> {
    this.assertRequiredTenant(query.tenantId);
    const qb = this.createQB();

    QueryHelper.select(qb)
      .selectColumnsAs<CustomerShopOrderStats>({
        customerId: SqlExpr.toInt(CUST.ID),
        customerName: SqlExpr.coalesce(CUST.NAME, ''),
        shopId: SqlExpr.toInt(SHOP.ID),
        shopName: SqlExpr.coalesce(SHOP.SHOP_NAME, ''),
        orderCount: SqlExpr.countInt(ORD.ID),
        totalNum: SqlExpr.sumInt(ORD.NUM),
        totalAmount: SqlExpr.sumMoney(ORD.AMOUNT),
        refundCount: SqlExpr.countIntEq(ORD.STATUS, OrderStatus.REFUNDED),
      })
      .innerJoinTable(CUST, (on) => {
        on.eqCol(CUST.ID, ORD.CUSTOMER_ID)
          .eqCol(CUST.TENANT_ID, ORD.TENANT_ID)
          .eq(CUST.IS_DELETED, DeleteFlag.NOT_DELETED);
      })
      .innerJoinTable(SHOP, (on) => {
        on.eqCol(SHOP.ID, ORD.SHOP_ID)
          .eqCol(SHOP.TENANT_ID, ORD.TENANT_ID)
          .eq(SHOP.IS_DELETED, DeleteFlag.NOT_DELETED);
      });

    QueryHelper.where(qb)
      .eq(ORD.IS_DELETED, DeleteFlag.NOT_DELETED)
      .eq(ORD.TENANT_ID, query.tenantId)
      .between(ORD.CREATED_AT, query.startTime, query.endTime);

    QueryHelper.groupBy(qb)
      .fields(CUST.ID, CUST.NAME, SHOP.ID, SHOP.SHOP_NAME)
      .gte(SqlExpr.sum(ORD.AMOUNT), query.minTotalAmount)
      .gte(SqlExpr.count(ORD.ID), query.minOrderCount);

    QueryHelper.applySort(qb, query, OrderRepository.STATS_SORT_CONFIG);

    return QueryHelper.paginateRaw<CustomerShopOrderStats>(qb, query);
  }

  // ==================== 4. 安全新增 / 修改 / 原子发货累加 / 软删除 ====================

  async insertOne(record: NewOrderRecord, manager?: EntityManager): Promise<number> {
    return this.write(manager).insertOneAndGetId(this.toInsertRow(record));
  }

  async insertBatch(
    records: NewOrderRecord[],
    manager?: EntityManager,
  ): Promise<number> {
    return this.write(manager).insertBatch(
      records.map((rec) => this.toInsertRow(rec)),
    );
  }

  async updateById(
    tenantId: string,
    id: number,
    patch: OrderUpdatePatch,
    manager?: EntityManager,
  ): Promise<number> {
    const C = OrderTable.cols;
    return this.write(manager).updateWhere(
      {
        priority: patch.priority,
        num: patch.num,
        amount:
          typeof patch.amount === 'number'
            ? this.formatDecimal(patch.amount)
            : undefined,
        status: patch.status,
        refundAmount:
          patch.refundAmount === null
            ? null
            : typeof patch.refundAmount === 'number'
              ? this.formatDecimal(patch.refundAmount)
              : undefined,
        refundTime: patch.refundTime,
      },
      (w) => {
        w.eq(C.TENANT_ID, tenantId)
          .eq(C.ID, id)
          .eq(C.IS_DELETED, DeleteFlag.NOT_DELETED);
      },
    );
  }

  async incrementShippedNum(
    tenantId: string,
    id: number,
    deltaNum: number,
    manager?: EntityManager,
  ): Promise<number> {
    const C = OrderTable.cols;
    return this.write(manager).incrementWhere('shippedNum', deltaNum, (w) => {
      w.eq(C.TENANT_ID, tenantId)
        .eq(C.ID, id)
        .eq(C.IS_DELETED, DeleteFlag.NOT_DELETED)
        .rawWhen(
          deltaNum > 0,
          `"${C.SHIPPED_NUM}" + :checkDelta <= "${C.NUM}"`,
          { checkDelta: deltaNum },
        );
    });
  }

  async softDeleteById(
    tenantId: string,
    id: number,
    manager?: EntityManager,
  ): Promise<number> {
    const C = OrderTable.cols;
    return this.write(manager).updateWhere(
      { isDeleted: DeleteFlag.DELETED },
      (w) => {
        w.eq(C.TENANT_ID, tenantId)
          .eq(C.ID, id)
          .eq(C.IS_DELETED, DeleteFlag.NOT_DELETED);
      },
    );
  }
}
