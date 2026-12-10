import { Inject, Injectable } from '@nestjs/common';
import { PageResult } from '../../../../common/response/page.response';
import { IOrderRepository, IOrderRepositoryToken } from '../../data/IOrderRepository';
import { OrderQueryRepositoryVo } from '../../data/repositoryvo/order.repository-vo';
import { IOrderService } from '../IOrderService';
import { OrderQueryServiceVo, OrderServiceVo } from '../servicevo/order.service-vo';

@Injectable()
export class OrderService implements IOrderService {
  constructor(
    @Inject(IOrderRepositoryToken)
    private readonly orderRepository: IOrderRepository,
  ) {}

  async getOrderPage(vo: OrderQueryServiceVo): Promise<PageResult<OrderServiceVo>> {
    const repoQueryVo: OrderQueryRepositoryVo = {
      ...vo,
    };

    const [repoItems, total] = await this.orderRepository.findPage(repoQueryVo);

    // 由于 Repository 已通过 SqlExpr.toInt / toFloat / coalesce / formatDate 完成数据库层类型转换与格式化，
    // Service 层拿到的直接就是干净准确的强类型数据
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

    return {
      items,
      total,
      page: vo.page,
      pageSize: vo.pageSize,
    };
  }
}
