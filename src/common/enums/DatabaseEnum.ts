/**
 * 逻辑软删除标记枚举（企业级 / LaKeel Cloud 数据库通用规范）
 */
export enum DeleteFlag {
  /** 未删除（有效数据） */
  NOT_DELETED = 0,
  /** 已逻辑删除 */
  DELETED = 1,
}
