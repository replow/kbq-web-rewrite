export const ROLE = { GUEST: 0, USER: 1, ADMIN: 10, ROOT: 100 } as const
export type RoleValue = number

export const roleLabel = (r?: number) =>
  r === 100 ? '超级管理员' : r === 10 ? '管理员' : r === 1 ? '用户' : '访客'

export const isAdmin = (r?: number) => (r ?? 0) >= ROLE.ADMIN
export const isRoot = (r?: number) => r === ROLE.ROOT
