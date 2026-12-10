import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderController } from './controller/OrderController';
import { CustomerEntity } from './data/entities/customer.entity';
import { OrderEntity } from './data/entities/order.entity';
import { ShopEntity } from './data/entities/shop.entity';
import { CustomerRepository } from './data/impl/CustomerRepository';
import { OrderRepository } from './data/impl/OrderRepository';
import { ShopRepository } from './data/impl/ShopRepository';
import { IOrderRepositoryToken } from './data/IOrderRepository';
import { OrderService } from './service/impl/OrderService';
import { IOrderServiceToken } from './service/IOrderService';

@Module({
  imports: [TypeOrmModule.forFeature([OrderEntity, CustomerEntity, ShopEntity])],
  controllers: [OrderController],
  providers: [
    CustomerRepository,
    ShopRepository,
    { provide: IOrderServiceToken, useClass: OrderService },
    { provide: IOrderRepositoryToken, useClass: OrderRepository },
  ],
  exports: [IOrderServiceToken],
})
export class OrderModule {}
