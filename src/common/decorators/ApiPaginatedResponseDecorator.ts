import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { PageResponse } from '../response/PageResponse';

/**
 * 解决 TypeScript 运行时泛型擦除导致 Swagger 无法展示 PageResponse<T> 中 items 字段结构的问题
 * 用法：在 Controller 方法上标注 @ApiPaginatedResponse(OrderListItemResponse)
 */
export const ApiPaginatedResponse = <TModel extends Type<any>>(
  model: TModel,
  description = '分页查询成功',
) => {
  return applyDecorators(
    ApiExtraModels(PageResponse, model),
    ApiOkResponse({
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(PageResponse) },
          {
            properties: {
              items: {
                type: 'array',
                items: { $ref: getSchemaPath(model) },
              },
            },
          },
        ],
      },
    }),
  );
};
