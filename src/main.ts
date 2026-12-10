import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './AppModule';

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
  });
}

function parseListenPort(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : fallback;
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // 开启 transform: true + whitelist: true，驱动安全 Query/Body 转换校验与未知字段剥离
  app.useGlobalPipes(createGlobalValidationPipe());
  await app.listen(parseListenPort(process.env.PORT, 3000));
}

if (require.main === module) {
  void bootstrap();
}
