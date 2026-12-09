import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryHelper, SortRule } from '../../../../common/database/query.helper';
import { SortType } from '../../../../common/request/base-page.request';
import { OrderQueryRequest } from '../../controller/request/orderRequest';
import { OrderEntity } from '../entities/order.entity';
import { IOrderRepository } from '../IOrderRepository';

// 默认 5 项降序规则。若前端传 sortKey='num', sortType='desc'，
// 实际排序顺序自动变为：num -> priority -> amount -> status -> createdAt
const ORDER_DEFAULT_SORTS: SortRule[] = [
  { key: 'priority', column: 'order.priority', defaultOrder: SortType.DESC },
  { key: 'amount', column: 'order.amount', defaultOrder: SortType.DESC },
  { key: 'num', column: 'order.num', defaultOrder: SortType.DESC },
  { key: 'status', column: 'order.status', defaultOrder: SortType.DESC },
  { key: 'createdAt', column: 'order.createdAt', defaultOrder: SortType.DESC },
];

@Injectable()
export class OrderRepository implements IOrderRepository {
  constructor(
    @InjectRepository(OrderEntity)
    private readonly repo: Repository<OrderEntity>,
  ) {}

  async findPage(req: OrderQueryRequest): Promise<[OrderEntity[], number]> {
    const qb = this.repo.createQueryBuilder('order');

    // 1. JOIN 关联表
    qb.leftJoinAndSelect('order.customer', 'customer')
      .leftJoinAndSelect('order.items', 'items');

    // 2. 链式拼接动态 WHERE
    QueryHelper.where(qb)
      .likeRight('order.orderNo', req.orderNo)
      .like('customer.name', req.customerName)
      .eq('order.status', req.status)
      // 前置条件示例：当 status === 3 时才附加额外筛选条件
      .when(req.status === 3, (w) => {
        w.isNotNull('order.refundTime')
          .gte('order.refundAmount', req.minRefundAmount);
      })
      // 原生条件示例：特定条件下进行跨列比较
      .rawWhen(req.onlyPartialShipped, 'order.shippedNum < order.num')
      .between('order.createdAt', req.startTime, req.endTime)
      .keyword(['order.orderNo', 'customer.name'], req.keyword);

    // 3. 优先级动态排序（同时可开放关联表字段参与排序）
    QueryHelper.applyPrioritySort(qb, req, ORDER_DEFAULT_SORTS, {
      customerName: 'customer.name',
    });

    // 4. 执行分页
    return QueryHelper.paginate(qb, req);
  }
}
