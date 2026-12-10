import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderController } from '../controller/OrderController';
import { OrderRepository } from '../data/impl/OrderRepository';
import { IOrderRepositoryToken } from '../data/IOrderRepository';
import { OrderEntity } from '../entity';
import { OrderService } from '../service/impl/OrderService';
import { IOrderServiceToken } from '../service/IOrderService';

@Module({
  imports: [TypeOrmModule.forFeature([OrderEntity])],
  controllers: [OrderController],
  providers: [
    { provide: IOrderServiceToken, useClass: OrderService },
    { provide: IOrderRepositoryToken, useClass: OrderRepository },
  ],
  exports: [IOrderServiceToken],
})
export class OrderModule {}
