import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PageResult } from '../../../common/response/PageResponse';
import { IOrderRepository, IOrderRepositoryToken } from '../../data/IOrderRepository';
import { OrderStatus } from '../../enums/OrderEnum';
import {
  CreateOrderCommand,
  CustomerShopOrderStats,
  CustomerShopStatsQuery,
  OrderListItem,
  OrderPageQuery,
  OrderSummary,
  OrderSummaryFilter,
  OrderUpdatePatch,
  ShipOrderCommand,
  UpdateOrderCommand,
} from '../../model/OrderModel';
import { IOrderService } from '../IOrderService';

@Injectable()
export class OrderService implements IOrderService {
  constructor(
    @Inject(IOrderRepositoryToken)
    private readonly orderRepository: IOrderRepository,
  ) {}

  async getOrderPage(query: OrderPageQuery): Promise<PageResult<OrderListItem>> {
    return this.orderRepository.findPage(query);
  }

  async getOrderSummary(filter: OrderSummaryFilter): Promise<OrderSummary> {
    return this.orderRepository.getSummary(filter);
  }

  async getCustomerShopStatsPage(
    query: CustomerShopStatsQuery,
  ): Promise<PageResult<CustomerShopOrderStats>> {
    return this.orderRepository.findCustomerShopStatsPage(query);
  }

  async createOrder(command: CreateOrderCommand): Promise<number> {
    return this.orderRepository.insertOne({
      ...command,
      status: OrderStatus.PENDING_PAYMENT,
    });
  }

  async updateOrder(command: UpdateOrderCommand): Promise<boolean> {
    const patch: OrderUpdatePatch = {
      priority: command.priority,
      num: command.num,
      amount: command.amount,
      status: command.status,
      refundAmount: command.refundAmount,
    };

    const hasUpdatableField = Object.values(patch).some((v) => v !== undefined);
    if (!hasUpdatableField) {
      throw new BadRequestException('At least one field must be provided for update');
    }

    // 业务衍生规则：标记为已退款时自动记录退款时间；显式清空退款金额时同步清空退款时间
    if (command.status === OrderStatus.REFUNDED) {
      patch.refundTime = new Date();
    } else if (command.refundAmount === null) {
      patch.refundTime = null;
    }

    const affected = await this.orderRepository.updateById(
      command.tenantId,
      command.id,
      patch,
    );
    if (affected === 0) {
      throw new NotFoundException(`Order ${command.id} not found or already deleted`);
    }
    return true;
  }

  async shipOrder(command: ShipOrderCommand): Promise<boolean> {
    if (!Number.isInteger(command.shippedDelta) || command.shippedDelta <= 0) {
      throw new BadRequestException('shippedDelta must be a positive integer');
    }
    const affected = await this.orderRepository.incrementShippedNum(
      command.tenantId,
      command.id,
      command.shippedDelta,
    );
    if (affected === 0) {
      throw new ConflictException(
        `Order ${command.id} not found, deleted, or remaining unshipped quantity is insufficient`,
      );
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
