import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  registerDecorator,
  ValidateIf,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

/**
 * 安全解析 URL Query String 中的可选数字参数：
 * - 修复 @Type(() => Number) 将空字符串 `""` 或 `false` 静默强转为 `0`（导致误匹配枚举值 0 或触发最小值报错）的缺陷；
 * - 仅对数字或非空字符串做数值解析；当入参为空串 / null / undefined 时回退至 fallbackValue（默认 undefined）；
 * - 非数字字符串（如 "abc"）或布尔值保留原值交由后续 @IsInt / @IsNumber / @IsEnum 抛出 400 校验错误。
 */
export function ToQueryNumber(fallbackValue?: number): PropertyDecorator {
  return Transform(({ value }) => {
    if (value === undefined || value === null) {
      return fallbackValue;
    }
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') {
        return fallbackValue;
      }
      const parsed = Number(trimmed);
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  });
}

/**
 * 安全解析 URL Query String 中的可选布尔参数：
 * - 修复 @Type(() => Boolean) 将 `"false"` / `"0"` 误转为 `true` 的缺陷；
 * - 非法字符串（如 "abc"）保留原值交由 @IsBoolean 抛出 400 校验错误。
 */
export function ToQueryBoolean(): PropertyDecorator {
  return Transform(({ value }) => {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const lower = value.trim().toLowerCase();
      if (lower === '') return undefined;
      if (lower === 'true' || lower === '1') return true;
      if (lower === 'false' || lower === '0') return false;
    }
    return value;
  });
}

/**
 * 用于 PATCH 局部更新 DTO 中的“数据库 NOT NULL 可选更新列”：
 * - 仅当属性为 `undefined`（未传）时跳过后续校验；
 * - 若客户端显式传 `null`，不跳过后续类型校验（直接触发 400 Bad Request），防止 `null` 穿透至数据库触发 NOT NULL 500 崩溃。
 */
export function IsOptionalNonNull(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(ValidateIf((_obj, value) => value !== undefined, options));
}

/**
 * 用于 PATCH 局部更新 DTO 中允许显式传 `null` 置空的数据库可空列：
 * - `undefined`（不修改该列）与 `null`（显式将该列置为 NULL）均放行，其他值执行正常类型与范围校验。
 */
export function IsOptionalNullable(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    ValidateIf((_obj, value) => value !== undefined && value !== null, options),
  );
}

/**
 * 校验结束时间字符串不早于开始时间字符串（两者同时存在且均为合法日期时生效）
 */
export function IsEndTimeAfterStart(
  startProperty: string,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return function (object: Object, propertyName: string | symbol) {
    registerDecorator({
      name: 'isEndTimeAfterStart',
      target: object.constructor,
      propertyName: String(propertyName),
      constraints: [startProperty],
      options: {
        message: `${String(propertyName)} must be greater than or equal to ${startProperty}`,
        ...validationOptions,
      },
      validator: {
        validate(endVal: unknown, args: ValidationArguments): boolean {
          const [relatedProp] = args.constraints;
          const startVal = (args.object as Record<string, unknown>)[relatedProp];
          if (typeof startVal !== 'string' || typeof endVal !== 'string') {
            return true;
          }
          const startMs = Date.parse(startVal);
          const endMs = Date.parse(endVal);
          if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
            return true;
          }
          return endMs >= startMs;
        },
      },
    });
  };
}
