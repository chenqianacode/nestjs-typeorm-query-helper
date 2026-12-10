/**
 * 企业级多租户 / 审计通用物理列名常量（各模块 Entity & Repository 统一引用）
 */
export const COMMON_DB_COLUMNS = {
  ID: 'id',
  TENANT_ID: 'tenant_id',
  IS_DELETED: 'is_deleted',
  CREATED_AT: 'created_at',
  UPDATED_AT: 'updated_at',
} as const;
