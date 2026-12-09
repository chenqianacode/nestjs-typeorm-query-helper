import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderController } from './controller/OrderController';
import { CustomerEntity } from './data/entities/customer.entity';
import { OrderItemEntity } from './data/entities/order-item.entity';
import { OrderEntity } from './data/entities/order.entity';
import { OrderRepository } from './data/impl/OrderRepository';
import { IOrderRepositoryToken } from './data/IOrderRepository';
import { OrderService } from './service/impl/OrderService';
import { IOrderServiceToken } from './service/IOrderService';

@Module({
  imports: [TypeOrmModule.forFeature([OrderEntity, CustomerEntity, OrderItemEntity])],
  controllers: [OrderController],
  providers: [
    { provide: IOrderServiceToken, useClass: OrderService },
    { provide: IOrderRepositoryToken, useClass: OrderRepository },
  ],
  exports: [IOrderServiceToken],
})
export class OrderModule {}
