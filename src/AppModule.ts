import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderModule } from './order/di/OrderModule';
import { CustomerEntity, OrderEntity, ShopEntity } from './order/entity';

function parseEnvPort(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : fallback;
}

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST || '127.0.0.1',
      port: parseEnvPort(process.env.DB_PORT, 5432),
      username: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      database: process.env.DB_NAME || 'app_db',
      entities: [OrderEntity, CustomerEntity, ShopEntity],
      synchronize: false,
    }),
    OrderModule,
  ],
})
export class AppModule {}
