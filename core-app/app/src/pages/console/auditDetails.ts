// Audit detail builder, adapted from rc.52 usage-logs/audit/lib/audit-details.ts
// and lib/quota-audit-operation.ts (labels translated, UI-independent).
// Produces a summary, actor/target facts, a field-level diff (params whose
// value is {from,to}, or a top-level from/to pair) and the remaining params.
import { dt } from '../../lib/format'

export interface AuditLog {
  id?: number
  event_id: string; user_id: number; username: string; actor_role: number; created_at: number; category: string; action: string
  token_ref: string; auth_method?: string; ip: string; user_agent: string; method: string; route: string; status: number; success: boolean
  request_id: string; content: string; other: Record<string, unknown> | null
}
export interface DiffRow { key: string; label: string; from: string; to: string; changed: boolean }

export const CATEGORY_LABEL: Record<string, string> = { login: '登录', security: '账户安全', operation: '操作审计', access_token: '访问令牌' }
const ROLE_NAME: Record<number, string> = { 0: 'guest', 1: 'user', 10: 'admin', 100: 'root' }
const LOGIN_METHOD: Record<string, string> = { password: '密码', passkey: 'Passkey', totp: '两步验证', github: 'GitHub', oidc: 'OIDC', linuxdo: 'LinuxDO', wechat: '微信', telegram: 'Telegram', email: '邮箱', session: '会话', access_token: '访问令牌' }
const TOKEN_STATUS: Record<string, string> = { '1': '启用', '2': '禁用', '3': '已过期', '4': '已耗尽' }

const ACTION_LABEL: Record<string, string> = {
  'token.create': '创建 API 令牌', 'token.update': '更新 API 令牌', 'token.status_update': '更新 API 令牌状态', 'token.delete': '删除 API 令牌',
  'token.key_view': '查看 API 令牌密钥', 'token.delete_batch': '批量删除 API 令牌', 'token.key_view_batch': '批量查看 API 令牌密钥',
  'user.quota_add': '增加用户额度', 'user.quota_subtract': '扣减用户额度', 'user.quota_override': '覆盖用户额度',
  'user.login': '登录', 'user.logout': '退出登录', 'user.2fa_enable': '启用两步验证', 'user.2fa_disable': '关闭两步验证', 'user.password_update': '修改密码',
  'access_token.create': '创建访问令牌', 'access_token.update': '更新访问令牌', 'access_token.revoke': '吊销访问令牌',
}

export function fieldLabel(key: string): string {
  const m: Record<string, string> = {
    status: '状态', role: '角色', changed_fields: '变更字段', changed: '状态是否变化', count: '数量', total: '总数',
    requested_ids: '请求的令牌 ID', returned_ids: '返回的令牌 ID', requested_ids_truncated: '请求 ID 已截断', expired_time: '过期时间',
    remain_quota: '剩余额度', unlimited_quota: '无限额度', model_limits_enabled: '启用模型限制', model_limits: '模型限制', allow_ips: 'IP 白名单',
    allow_user_quota_query: '允许查询账户额度', auto_groups: 'Auto 分组链', cross_group_retry: '跨分组重试', id: 'ID', name: '名称', username: '用户名',
    target_user_id: '用户 ID', target_username: '目标用户名', requested_quota: '请求额度', from: '变更前', to: '变更后', action: '操作', method: '认证方式',
    key: '密钥', tag: '标签', group: '分组', models: '模型', type: '类型', base_url: 'Base URL', quota: '额度', token_id: '令牌 ID', token_ref: '令牌标识',
    scopes: '权限', previous_scopes: '原权限', expires_at: '过期时间', required_scope: '所需权限', failure_reason: '失败原因', legacy: '旧版令牌',
    verification_method: '验证方式', password_reset: '重置密码', admin_permissions_updated: '管理员权限已更新', provider_id: 'Provider ID',
  }
  return m[key] ?? key
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isFromTo = (v: unknown): v is { from: unknown; to: unknown } => isObj(v) && ('from' in v || 'to' in v) && Object.keys(v).every((k) => k === 'from' || k === 'to')

function fmtValue(key: string, v: unknown, quota: (n: number) => string): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? '是' : '否'
  if (Array.isArray(v)) return v.length ? v.map(String).join(', ') : '无'
  if (typeof v === 'number') {
    if (/quota/.test(key)) return quota(v)
    if (key === 'expired_time' || key === 'expires_at') return v === -1 || v === 0 ? '永不过期' : dt(v)
    if (key === 'status') return TOKEN_STATUS[String(v)] ?? String(v)
    if (key === 'role') return ROLE_NAME[v] ?? String(v)
  }
  if (isObj(v)) return JSON.stringify(v)
  return String(v)
}

export function describeAction(e: AuditLog): string {
  const op = isObj(e.other?.op) ? (e.other!.op as Record<string, unknown>) : {}
  const action = typeof op.action === 'string' ? op.action : e.action
  const params = isObj(op.params) ? op.params : {}
  const base = ACTION_LABEL[action] ?? (e.content && e.content !== action ? e.content : action || CATEGORY_LABEL[e.category] || '操作审计')
  const name = typeof params.name === 'string' ? params.name : typeof params.target_username === 'string' ? params.target_username : ''
  return name ? `${base}「${name}」` : base
}

export function buildAuditDetails(entry: AuditLog, quota: (n: number) => string) {
  const metadataUnavailable = entry.other != null && !isObj(entry.other)
  const meta = isObj(entry.other) ? entry.other : {}
  const op = isObj(meta.op) ? meta.op : {}
  const action = typeof op.action === 'string' ? op.action : entry.action || ''
  const params: Record<string, unknown> = isObj(op.params) ? { ...op.params } : {}
  const admin = isObj(meta.admin_info) ? meta.admin_info : {}

  const actorName = typeof admin.admin_username === 'string' ? admin.admin_username : entry.username
  const actorId = typeof admin.admin_id === 'number' || typeof admin.admin_id === 'string' ? admin.admin_id : entry.user_id
  const actor = actorId ? (actorName ? `${actorName} (ID: ${actorId})` : `ID: ${actorId}`) : actorName
  const actorRole = ROLE_NAME[entry.actor_role] && entry.actor_role > 0 ? ROLE_NAME[entry.actor_role] : ''
  const am = entry.auth_method || (typeof admin.auth_method === 'string' ? admin.auth_method : '')
  const authentication = am ? LOGIN_METHOD[am] ?? am : ''

  let targetName = typeof params.name === 'string' ? params.name : typeof params.username === 'string' ? params.username : typeof params.target_username === 'string' ? params.target_username : ''
  const targetId = typeof params.id === 'number' || typeof params.id === 'string' ? params.id : typeof params.target_user_id === 'number' ? params.target_user_id : undefined
  if (!targetName && targetId === undefined) targetName = ''
  const target = targetId !== undefined ? (targetName ? `${targetName} (ID: ${targetId})` : `ID: ${targetId}`) : targetName
  if (target) { delete params.id; delete params.name; delete params.username; delete params.target_username; delete params.target_user_id }

  // field-level diff
  const diff: DiffRow[] = []
  const changed = Array.isArray(params.changed_fields) ? (params.changed_fields as unknown[]).map(String) : []
  for (const [k, v] of Object.entries(params)) {
    if (!isFromTo(v)) continue
    const from = fmtValue(k, v.from, quota), to = fmtValue(k, v.to, quota)
    diff.push({ key: k, label: fieldLabel(k), from, to, changed: from !== to })
    delete params[k]
  }
  if ('from' in params || 'to' in params) {
    const key = action === 'token.status_update' ? 'status' : /quota/.test(action) ? 'quota' : 'value'
    const from = fmtValue(key, params.from, quota), to = fmtValue(key, params.to, quota)
    diff.push({ key: '__value', label: key === 'value' ? '值' : fieldLabel(key), from, to, changed: from !== to })
    delete params.from; delete params.to
  }
  const changedOnly = changed.filter((k) => !diff.some((d) => d.key === k)).map(fieldLabel)
  delete params.changed_fields

  if (typeof params.method === 'string') params.method = LOGIN_METHOD[params.method] ?? params.method
  if (typeof params.verification_method === 'string') params.verification_method = LOGIN_METHOD[params.verification_method] ?? params.verification_method
  if (typeof params.role === 'number') params.role = ROLE_NAME[params.role] ?? params.role
  if (typeof params.expires_at === 'number') params.expires_at = params.expires_at ? dt(params.expires_at) : '永不过期'
  if (typeof params.requested_quota === 'number') params.requested_quota = quota(params.requested_quota)
  if (typeof params.failure_reason === 'string') {
    const reasons: Record<string, string> = { invalid_parameters: '调整参数无效', permission_denied: '无权调整该用户', target_not_found: '目标用户不存在', quota_limit_exceeded: '超出钱包额度上限', database_error: '额度更新失败', expired: '访问令牌已过期', scope_denied: '访问令牌缺少所需权限', route_undeclared: '访问令牌不能使用该功能', session_required: '该功能需要登录控制台' }
    params.failure_reason = reasons[params.failure_reason] ?? params.failure_reason
  }
  const fields = Object.entries(params).map(([k, v]) => ({ label: fieldLabel(k), value: v }))
  if (typeof meta.login_method === 'string' && params.method === undefined) fields.push({ label: '登录方式', value: LOGIN_METHOD[meta.login_method] ?? meta.login_method })

  const extra: Record<string, unknown> = { ...meta }
  delete extra.op; delete extra.admin_info; delete extra.audit_info; delete extra.login_method; delete extra.user_agent
  const adminExtra = { ...admin }
  for (const k of ['admin_id', 'admin_username', 'admin_role', 'auth_method']) delete adminExtra[k]
  if (Object.keys(adminExtra).length) extra.admin_info = adminExtra

  return { summary: describeAction(entry), actor, actorRole, target, authentication, diff, changedOnly, fields, extra, metadataUnavailable }
}
