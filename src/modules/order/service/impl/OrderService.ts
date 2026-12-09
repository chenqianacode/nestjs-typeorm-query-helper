import { Inject, Injectable } from '@nestjs/common';
import { PageResponse } from '../../../../common/response/page.response';
import { OrderQueryRequest } from '../../controller/request/orderRequest';
import { OrderResponse } from '../../controller/reponse/orderReponse';
import { IOrderRepository, IOrderRepositoryToken } from '../../data/IOrderRepository';
import { IOrderService } from '../IOrderService';

@Injectable()
export class OrderService implements IOrderService {
  constructor(
    @Inject(IOrderRepositoryToken)
    private readonly orderRepository: IOrderRepository,
  ) {}

  async getOrderPage(req: OrderQueryRequest): Promise<PageResponse<OrderResponse>> {
    const [entities, total] = await this.orderRepository.findPage(req);

    // Entity -> Response DTO 映射，避免直接暴露数据库实体结构
    const items: OrderResponse[] = entities.map((entity) => ({
      id: entity.id,
      orderNo: entity.orderNo,
      num: entity.num,
      amount: entity.amount,
      status: entity.status,
      customerName: entity.customer?.name ?? '',
      itemCount: entity.items?.length ?? 0,
      createdAt: entity.createdAt,
    }));

    return new PageResponse(items, total, req.page, req.pageSize);
  }
}
