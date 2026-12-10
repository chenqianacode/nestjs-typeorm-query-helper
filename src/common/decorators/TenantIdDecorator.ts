import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

/**
 * 从已认证的请求上下文提取多租户 ID（严禁直接信任前端任意 Header 或回退到默认租户！）
 *
 * [LaKeel Cloud 2.1.* 接入提示]：
 * 正式工程中请将下方取值逻辑替换为工程底座既有的认证上下文 / CLS / Session 租户获取方式。
 */
export const TenantId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    const tenantId: unknown = request?.user?.tenantId;

    if (typeof tenantId !== 'string' || tenantId.trim() === '') {
      throw new UnauthorizedException(
        'Missing authenticated tenant context (request.user.tenantId)',
      );
    }
    return tenantId.trim();
  },
);
