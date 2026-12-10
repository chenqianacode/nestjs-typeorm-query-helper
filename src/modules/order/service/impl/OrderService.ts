import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PageResult } from '../../../../common/response/page.response';
import { IOrderRepository, IOrderRepositoryToken } from '../../data/IOrderRepository';
import { IOrderService } from '../IOrderService';
import {
  CreateOrderServiceVo,
  OrderCustomerShopStatsQueryServiceVo,
  OrderCustomerShopStatsServiceVo,
  OrderQueryServiceVo,
  OrderServiceVo,
  OrderSummaryServiceVo,
  UpdateOrderServiceVo,
} from '../servicevo/order.service-vo';

@Injectable()
export class OrderService implements IOrderService {
  constructor(
    @Inject(IOrderRepositoryToken)
    private readonly orderRepository: IOrderRepository,
  ) {}

  async getOrderPage(vo: OrderQueryServiceVo): Promise<PageResult<OrderServiceVo>> {
    const [repoItems, total] = await this.orderRepository.findPage({ ...vo });

    const items: OrderServiceVo[] = repoItems.map((row) => ({
      id: row.id,
      orderNo: row.orderNo,
      num: row.num,
      amount: row.amount,
      status: row.status,
      customerName: row.customerName,
      shopName: row.shopName ?? undefined,
      createdAtStr: row.createdAtStr,
    }));

    return { items, total, page: vo.page, pageSize: vo.pageSize };
  }

  async getOrderSummary(vo: OrderQueryServiceVo): Promise<OrderSummaryServiceVo> {
    return this.orderRepository.getSingleTableSummary({ ...vo });
  }

  async getCustomerShopStatsPage(
    vo: OrderCustomerShopStatsQueryServiceVo,
  ): Promise<PageResult<OrderCustomerShopStatsServiceVo>> {
    const [items, total] = await this.orderRepository.findCustomerShopStatsPage({
      ...vo,
    });
    return { items, total, page: vo.page, pageSize: vo.pageSize };
  }

  /**
   * [LaKeel Cloud 2.1.* 事务提示]：
   * 写操作涉及多表联动时，在 Service 方法上挂载工程既有的框架事务注解（或传入事务 EntityManager）
   */
  async createOrder(vo: CreateOrderServiceVo): Promise<number> {
    return this.orderRepository.insertOne({
      tenantId: vo.tenantId,
      orderNo: vo.orderNo,
      customerId: vo.customerId,
      shopId: vo.shopId,
      priority: vo.priority ?? 0,
      num: vo.num,
      amount: vo.amount,
      status: 0,
    });
  }

  async updateOrder(vo: UpdateOrderServiceVo): Promise<boolean> {
    const affected = await this.orderRepository.updateById(vo.tenantId, vo.id, {
      priority: vo.priority,
      num: vo.num,
      amount: vo.amount,
      status: vo.status,
    });
    if (affected === 0) {
      throw new NotFoundException(`Order ${vo.id} not found or already deleted`);
    }
    return true;
  }

  async deleteOrder(tenantId: string, id: number): Promise<boolean> {
    const affected = await this.orderRepository.softDeleteById(tenantId, id);
    if (affected === 0) {
      throw new NotFoundException(`Order ${id} not found or already deleted`);
    }
    return true;
  }
}
