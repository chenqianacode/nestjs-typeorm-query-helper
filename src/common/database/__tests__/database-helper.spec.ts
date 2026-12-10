import 'reflect-metadata';
import * as assert from 'assert';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Connection } from 'typeorm';
import { PostgresDriver } from 'typeorm/driver/postgres/PostgresDriver';
import { Broadcaster } from 'typeorm/subscriber/Broadcaster';
import {
  CustomerShopStatsQueryRequest,
  OrderListQueryRequest,
  UpdateOrderRequest,
} from '../../../order/controller/request/OrderRequest';
import { OrderListItemResponse } from '../../../order/controller/response/OrderResponse';
import { OrderRepository } from '../../../order/data/impl/OrderRepository';
import {
  CustomerEntity,
  CustomerTable,
  OrderEntity,
  OrderTable,
  ShopEntity,
  ShopTable,
} from '../../../order/entity';
import { OrderStatus } from '../../../order/enums/OrderEnum';
import { OrderService } from '../../../order/service/impl/OrderService';
import { DeleteFlag, SortType } from '../../enums';
import { normalizePagination, QueryHelper } from '../QueryHelper';
import { SqlExpr } from '../SqlExprHelper';
import { defineTable } from '../table';
import { WriteHelper } from '../WriteHelper';

interface RecordedQuery {
  sql: string;
  parameters?: unknown[];
}

/**
 * 构建基于真实 TypeORM 0.2.45 + PostgresDriver + EntityMetadata 的离线测试连接：
 * 无需外部 PostgreSQL 进程即可完整运行真实的 Select/Insert/Update/DeleteQueryBuilder SQL 编译、参数展开与查询拦截。
 */
async function createRealPostgresTestEnv(
  queryResponder?: (sql: string, params?: unknown[]) => unknown,
) {
  (PostgresDriver.prototype as unknown as { loadDependencies: () => void }).loadDependencies =
    function () {
      // 离线测试无需加载底层 pg socket 依赖
    };

  const recordedQueries: RecordedQuery[] = [];
  let transactionCount = 0;

  const connection = new Connection({
    type: 'postgres',
    entities: [OrderEntity, CustomerEntity, ShopEntity],
  });
  await (connection as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();

  const makeFakeRunner = () => {
    const runner: any = {
      connection,
      isReleased: false,
      isTransactionActive: false,
      data: {},
      async connect() {
        return {};
      },
      async startTransaction() {
        transactionCount += 1;
        runner.isTransactionActive = true;
      },
      async commitTransaction() {
        runner.isTransactionActive = false;
      },
      async rollbackTransaction() {
        runner.isTransactionActive = false;
      },
      async release() {
        runner.isReleased = true;
      },
      async query(sql: string, parameters?: unknown[], useStructuredResult?: boolean) {
        recordedQueries.push({ sql, parameters });
        const raw = queryResponder ? queryResponder(sql, parameters) : [];
        if (useStructuredResult) {
          if (raw && typeof raw === 'object' && 'records' in (raw as any)) {
            return raw;
          }
          return {
            records: Array.isArray(raw) ? raw : [],
            affected: 1,
            raw,
          };
        }
        return raw;
      },
    };
    runner.broadcaster = new Broadcaster(runner);
    runner.manager = connection.createEntityManager(runner);
    return runner;
  };

  connection.createQueryRunner = () => makeFakeRunner();
  connection.query = async (sql: string, parameters?: unknown[]) => {
    recordedQueries.push({ sql, parameters });
    return (queryResponder ? queryResponder(sql, parameters) : []) as any;
  };

  return {
    connection,
    orderRepo: connection.getRepository(OrderEntity),
    recordedQueries,
    getTransactionCount: () => transactionCount,
  };
}

async function runTests(): Promise<void> {
  // 1. 验证真实 TypeORM 0.2.45 下 defineTable 双引号转义（驼峰别名防折叠）、selectColumnsAs 多次叠加与参数隔离
  {
    const { orderRepo } = await createRealPostgresTestEnv();
    const qb = orderRepo.createQueryBuilder('t_order');
    const ORD = OrderTable.as();
    const SUB_CUST = CustomerTable.as('subCustomer');
    const SHOP = ShopTable.as();

    QueryHelper.select(qb)
      .selectColumnsAs({ id: SqlExpr.toInt(ORD.ID) })
      .selectColumnsAs({ customerName: SUB_CUST.NAME })
      .leftJoinTable(SUB_CUST, (on) =>
        on
          .eqCol(SUB_CUST.ID, ORD.CUSTOMER_ID)
          .eq(SUB_CUST.IS_DELETED, DeleteFlag.NOT_DELETED),
      );

    QueryHelper.where(qb).eq(ORD.STATUS, OrderStatus.PAID);
    QueryHelper.where(qb).eq(ORD.STATUS, OrderStatus.SHIPPED);

    QueryHelper.groupBy(qb).fields(ORD.ID).gte(SqlExpr.count(ORD.ID), 1);
    QueryHelper.groupBy(qb).fields(SHOP.ID).gte(SqlExpr.sum(ORD.AMOUNT), 100);

    const [sql, params] = qb.getQueryAndParameters();
    assert.ok(
      sql.includes('CAST("t_order"."id" AS INTEGER) AS "id", "subCustomer"."name" AS "customerName"'),
      `Second selectColumnsAs must append columns instead of overwriting: ${sql}`,
    );
    assert.ok(
      sql.includes('LEFT JOIN "t_customer" "subCustomer" ON "subCustomer"."id" = "t_order"."customer_id"'),
      `CamelCase table alias must be double-quoted to prevent PostgreSQL lowercase folding: ${sql}`,
    );
    assert.ok(
      sql.includes('GROUP BY "t_order"."id", "t_shop"."id"'),
      `Second groupBy.fields() must append instead of clearing: ${sql}`,
    );
    assert.deepStrictEqual(params, [
      DeleteFlag.NOT_DELETED,
      OrderStatus.PAID,
      OrderStatus.SHIPPED,
      1,
      100,
    ]);

    assert.throws(
      () => defineTable('bad-table', { ID: 'id' }),
      /Invalid SQL table name/,
    );
  }

  // 2. 验证 LIKE 安全转义（ESCAPE '\'）、anyOf OR 括号分组及 rawWhen 运算符优先级括号保护
  {
    const { orderRepo } = await createRealPostgresTestEnv();
    const qb = orderRepo.createQueryBuilder('t_order');
    const ORD = OrderTable.as();
    const CUST = CustomerTable.as();

    QueryHelper.select(qb).leftJoinTable(CUST, (on) =>
      on
        .eqCol(CUST.ID, ORD.CUSTOMER_ID)
        .rawWhen(true, `${CUST.IS_DELETED} = 0 OR ${CUST.IS_DELETED} = 2`),
    );

    QueryHelper.where(qb)
      .ilike(ORD.ORDER_NO, '100%_a\\b')
      .anyOf([
        (b) => b.eq(ORD.STATUS, OrderStatus.PAID).gte(ORD.AMOUNT, 100),
        (b) => b.eq(ORD.STATUS, OrderStatus.SHIPPED),
      ])
      .rawWhen(true, `${ORD.PRIORITY} = 1 OR ${ORD.PRIORITY} = 9`);

    const [sql, params] = qb.getQueryAndParameters();
    assert.ok(
      sql.includes('ON "t_customer"."id" = "t_order"."customer_id" AND ("t_customer"."is_deleted" = 0 OR "t_customer"."is_deleted" = 2)'),
      `JoinOnBuilder.rawWhen must wrap OR expression in parentheses: ${sql}`,
    );
    assert.ok(
      sql.includes(`ESCAPE '\\'`),
      `ILIKE must include explicit ESCAPE clause: ${sql}`,
    );
    assert.ok(
      sql.includes('(("t_order"."status" = $2 AND "t_order"."amount" >= $3) OR "t_order"."status" = $4)'),
      `WhereBuilder.anyOf must wrap multi-condition OR branches in parentheses: ${sql}`,
    );
    assert.ok(
      sql.includes('AND ("t_order"."priority" = 1 OR "t_order"."priority" = 9)'),
      `WhereBuilder.rawWhen must wrap OR expression in parentheses: ${sql}`,
    );
    assert.strictEqual(params[0], '%100\\%\\_a\\\\b%');
  }

  // 3. 验证 QueryHelper.applySort 解耦白名单与确定性精简兜底排序（消除 5 列全排，且自动去重）
  {
    const { orderRepo } = await createRealPostgresTestEnv();
    const qbDefault = orderRepo.createQueryBuilder('t_order');
    QueryHelper.applySort(qbDefault, {}, OrderRepository.LIST_SORT_CONFIG);
    const [defaultSql] = qbDefault.getQueryAndParameters();
    assert.ok(
      defaultSql.endsWith('ORDER BY "t_order"."created_at" DESC, "t_order"."id" DESC'),
      `Default sort must only apply concise index-friendly tie-breakers: ${defaultSql}`,
    );

    const qbDedup = orderRepo.createQueryBuilder('t_order');
    QueryHelper.applySort(
      qbDedup,
      { sortKey: 'createdAt', sortType: SortType.ASC },
      OrderRepository.LIST_SORT_CONFIG,
    );
    const [dedupSql] = qbDedup.getQueryAndParameters();
    assert.ok(
      dedupSql.endsWith('ORDER BY "t_order"."created_at" ASC, "t_order"."id" DESC'),
      `Explicit sort on fallback column must deduplicate column while keeping id tie-breaker: ${dedupSql}`,
    );
  }

  // 4. 验证 QueryHelper.paginateRaw：GROUP BY 子查询 SELECT 1 精简计数 + 空结果短路跳过第二次查询
  {
    const { orderRepo, recordedQueries } = await createRealPostgresTestEnv((sql) => {
      if (sql.includes('SELECT COUNT(*) AS "cnt"')) {
        return [{ cnt: '0' }];
      }
      return [];
    });

    const ORD = OrderTable.as();
    const qb = orderRepo.createQueryBuilder('t_order');
    QueryHelper.select(qb).selectColumnsAs({
      status: ORD.STATUS,
      totalAmount: SqlExpr.sumMoney(ORD.AMOUNT),
    });
    QueryHelper.where(qb).eq(ORD.TENANT_ID, 'tenant_1');
    QueryHelper.groupBy(qb).fields(ORD.STATUS);

    const emptyPage = await QueryHelper.paginateRaw(qb, {
      page: -5,
      pageSize: 9999,
    });

    assert.strictEqual(emptyPage.page, 1);
    assert.strictEqual(emptyPage.pageSize, 100);
    assert.strictEqual(emptyPage.total, 0);
    assert.deepStrictEqual(emptyPage.items, []);
    assert.strictEqual(
      recordedQueries.length,
      1,
      'When total === 0, paginateRaw must short-circuit and skip the second data query',
    );
    assert.ok(
      recordedQueries[0].sql.includes('SELECT COUNT(*) AS "cnt" FROM (SELECT 1 FROM "t_order"'),
      `GROUP BY count subquery must strip expensive aggregate projections to SELECT 1: ${recordedQueries[0].sql}`,
    );
  }

  // 5. 验证 WriteHelper 安全铁闸：拦截空值、拦截 NaN、拦截漏传 tenant_id、兼容带表前缀列、自动补齐 updated_at 与多分片事务包裹
  {
    const { orderRepo, recordedQueries, getTransactionCount } =
      await createRealPostgresTestEnv((sql) => {
        if (sql.startsWith('INSERT INTO')) {
          return { records: [{ id: 1001 }], affected: 1 };
        }
        return [];
      });

    const writer = new WriteHelper(orderRepo);
    const C = OrderTable.cols;
    const ORD = OrderTable.as();
    const CUST = CustomerTable.as();

    // 5.1 严格模式拦截空值（即使带有 is_deleted = 0）
    await assert.rejects(
      () =>
        writer.updateWhere({ num: 5 }, (w) => {
          w.eq(C.TENANT_ID, 'tenant_a')
            .eq(C.ID, undefined)
            .eq(C.IS_DELETED, DeleteFlag.NOT_DELETED);
        }),
      /Strict WHERE condition "id" received empty value/,
    );

    // 5.2 拦截 NaN（防 PostgreSQL NUMERIC 列 <= NaN 恒真事故）
    await assert.rejects(
      () =>
        writer.deleteWhere((w) => {
          w.eq(C.TENANT_ID, 'tenant_a').lte(C.AMOUNT, Number('not-a-number'));
        }),
      /Non-finite numeric value \(NaN\) is forbidden/,
    );

    // 5.3 拦截漏传 tenant_id 的跨租户全表误改/误删（仅传 is_deleted = 0 必须报错！）
    await assert.rejects(
      () =>
        writer.deleteWhere((w) => {
          w.eq(C.IS_DELETED, DeleteFlag.NOT_DELETED);
        }),
      /Unsafe cross-tenant DELETE on "t_order" blocked: missing required "tenant_id"/,
    );

    // 5.4 拦截误传其他关联表的列名
    await assert.rejects(
      () =>
        writer.updateWhere({ num: 2 }, (w) => {
          w.eq(C.TENANT_ID, 'tenant_a').eq(CUST.ID, 1);
        }),
      /belongs to "t_customer"/,
    );

    // 5.5 兼容传入 ORD.TENANT_ID（带主表前缀）与原子自增 SQL 生成
    recordedQueries.length = 0;
    await writer.incrementWhere('shippedNum', 3, (w) => {
      w.eq(ORD.TENANT_ID, 'tenant_a').eq(ORD.ID, 99);
    });
    assert.strictEqual(recordedQueries.length, 1);
    assert.ok(
      recordedQueries[0].sql.includes('UPDATE "t_order" SET "shipped_num" = "shipped_num" + $1, "updated_at" = CURRENT_TIMESTAMP WHERE "tenant_id" = $2 AND "id" = $3'),
      `Unexpected incrementWhere SQL: ${recordedQueries[0].sql}`,
    );

    // 5.6 验证 upsertByConflict 自动刷新 updated_at 且跨分片自动开启事务
    recordedQueries.length = 0;
    const beforeTx = getTransactionCount();
    await writer.upsertByConflict(
      [
        { tenantId: 't1', orderNo: 'O1', num: 1, amount: '10.00' },
        { tenantId: 't1', orderNo: 'O2', num: 2, amount: '20.00' },
        { tenantId: 't1', orderNo: 'O3', num: 3, amount: '30.00' },
      ],
      [C.TENANT_ID, C.ORDER_NO],
      [C.AMOUNT, C.NUM],
      2, // 强制按每批 2 条切成 2 个分片
    );
    assert.strictEqual(
      getTransactionCount() - beforeTx,
      1,
      'Multi-chunk upsert without external manager must automatically wrap in 1 transaction',
    );
    assert.strictEqual(recordedQueries.length, 2);
    assert.ok(
      recordedQueries[0].sql.includes('"updated_at" = EXCLUDED."updated_at"'),
      `upsertByConflict must auto-include @UpdateDateColumn in DO UPDATE SET: ${recordedQueries[0].sql}`,
    );
  }

  // 6. 验证 DTO 转换与校验缺陷回归（空查询串不强转 0、false 不强转 0、非空列拒绝 null、可空列允许 null、时间跨度校验）
  {
    const emptyQueryDto = plainToInstance(OrderListQueryRequest, {
      page: '',
      pageSize: '   ',
      status: '',
      minRefundAmount: '',
      onlyPartialShipped: 'false',
      sortKey: '  ',
      sortType: 'asc',
    });
    const emptyQueryErrors = validateSync(emptyQueryDto);
    assert.strictEqual(emptyQueryErrors.length, 0);
    assert.strictEqual(emptyQueryDto.page, 1);
    assert.strictEqual(emptyQueryDto.pageSize, 20);
    assert.strictEqual(emptyQueryDto.status, undefined);
    assert.strictEqual(emptyQueryDto.minRefundAmount, undefined);
    assert.strictEqual(emptyQueryDto.onlyPartialShipped, false);
    assert.strictEqual(emptyQueryDto.sortKey, undefined);
    assert.strictEqual(emptyQueryDto.sortType, SortType.ASC);

    // 结束时间早于开始时间必须拦截
    const invalidTimeRangeDto = plainToInstance(CustomerShopStatsQueryRequest, {
      startTime: '2026-12-31T00:00:00Z',
      endTime: '2026-12-01T00:00:00Z',
    });
    assert.ok(validateSync(invalidTimeRangeDto).length > 0);

    // PATCH 更新 Body：布尔值 false 不可静默转为 status = 0；NOT NULL 列传 null 必须拦截
    const badPatchFalse = plainToInstance(UpdateOrderRequest, { status: false });
    assert.ok(
      validateSync(badPatchFalse).length > 0,
      'Boolean false in status must fail validation instead of coercing to 0',
    );

    const badPatchNull = plainToInstance(UpdateOrderRequest, {
      num: null,
      amount: null,
    });
    assert.strictEqual(
      validateSync(badPatchNull).length,
      2,
      'Explicit null on NOT NULL columns (num, amount) must fail DTO validation with 400',
    );

    // PATCH 更新 Body：可空列 refundAmount 显式传 null 允许通过以清空数据库列
    const validClearRefund = plainToInstance(UpdateOrderRequest, {
      refundAmount: null,
    });
    assert.strictEqual(validateSync(validClearRefund).length, 0);
    assert.strictEqual(validClearRefund.refundAmount, null);
  }

  // 7. 验证 OrderRepository 列表与汇总筛选口径一致、OrderService 业务规则与 Response 白名单隔离
  {
    const { orderRepo, recordedQueries } = await createRealPostgresTestEnv((sql) => {
      if (sql.includes('COUNT(1)') || sql.includes('COUNT(DISTINCT')) {
        return [{ cnt: '1' }];
      }
      return [
        {
          id: 1,
          orderNo: 'ORD001',
          num: 2,
          amount: 199.5,
          status: OrderStatus.REFUNDED,
          customerName: '张三',
          createdAtStr: '2026/12/10 10:00:00',
          totalCount: 1,
          totalNum: 2,
          totalAmount: 199.5,
          avgAmount: 199.5,
          paidAmount: 0,
          refundCount: 1,
        },
      ];
    });

    const repository = new OrderRepository(orderRepo);
    await repository.findPage({
      tenantId: 'tenant_1',
      page: 1,
      pageSize: 20,
      status: OrderStatus.REFUNDED,
    });
    const listDataSql = recordedQueries[recordedQueries.length - 1].sql;

    recordedQueries.length = 0;
    await repository.getSummary({
      tenantId: 'tenant_1',
      status: OrderStatus.REFUNDED,
    });
    const summarySql = recordedQueries[0].sql;

    assert.ok(
      listDataSql.includes('"t_order"."refund_time" IS NOT NULL') &&
        summarySql.includes('"t_order"."refund_time" IS NOT NULL'),
      'List query and summary query must share identical REFUNDED filter semantics',
    );

    // 验证 OrderService 退款时间自动衍生、空更新拦截与超发冲突异常
    let capturedPatch: any;
    const fakeOrderRepo: any = {
      updateById: async (_t: string, _id: number, patch: any) => {
        capturedPatch = patch;
        return 1;
      },
      incrementShippedNum: async () => 0,
    };
    const service = new OrderService(fakeOrderRepo);

    await assert.rejects(
      () => service.updateOrder({ tenantId: 't1', id: 1 }),
      BadRequestException,
    );

    await service.updateOrder({
      tenantId: 't1',
      id: 1,
      status: OrderStatus.REFUNDED,
      refundAmount: 50,
    });
    assert.ok(
      capturedPatch.refundTime instanceof Date,
      'Marking order REFUNDED must populate refundTime automatically',
    );

    await assert.rejects(
      () => service.shipOrder({ tenantId: 't1', id: 1, shippedDelta: 10 }),
      ConflictException,
    );

    // 验证 Response.from 显式字段映射不会泄漏底层意外附加属性
    const rawWithInternalSecret: any = {
      id: 1,
      orderNo: 'ORD001',
      num: 2,
      amount: 99.9,
      status: OrderStatus.PAID,
      customerName: '李四',
      createdAtStr: '2026/12/10 12:00:00',
      internalTenantSecret: 'DO_NOT_LEAK',
    };
    const mappedResp = OrderListItemResponse.from(rawWithInternalSecret);
    assert.strictEqual((mappedResp as any).internalTenantSecret, undefined);
    assert.strictEqual(normalizePagination({ page: 2, pageSize: 15 }).offset, 15);
  }

  console.log('✅ All 7 real TypeORM 0.2.45 SQL, security gate, DTO & domain test suites passed!');
}

void runTests().catch((err) => {
  console.error('❌ Test suite failed:', err);
  process.exit(1);
});
