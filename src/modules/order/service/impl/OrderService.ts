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
    // 1. 业务规则转换：ServiceVO -> RepositoryVO（如虚拟状态拆解、数据权限注入等在此完成）
    const repoQueryVo: OrderQueryRepositoryVo = {
      ...vo,
    };

    // 2. 调用数据层执行多表查询与分页
    const [repoItems, total] = await this.orderRepository.findPage(repoQueryVo);

    // 3. RepositoryVO -> ServiceVO（如需调其他微服务补齐字段、计算业务衍生属性，在此聚合）
    const items: OrderServiceVo[] = repoItems.map((row) => ({
      id: Number(row.id),
      orderNo: row.orderNo,
      num: Number(row.num),
      amount: Number(row.amount),
      status: Number(row.status),
      customerName: row.customerName ?? '',
      shopName: row.shopName ?? undefined,
      createdAt: row.createdAt,
    }));

    return {
      items,
      total,
      page: vo.page,
      pageSize: vo.pageSize,
    };
  }
}
