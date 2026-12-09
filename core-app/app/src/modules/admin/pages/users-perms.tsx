/**
 * 管理员权限矩阵（rc.52 web/src/lib/admin-permissions.ts + components/permission-matrix）。
 * - 目录来自 GET /api/authz/catalog（资源、动作、角色基线）；前端不重复定义目录，只把原版英文 label_key 映射为中文。
 * - normalize：缺失的格子取 admin 角色基线（与原版 normalizeAdminPermissions 一致）。
 */
import type { AdminPermissionMatrix, PermissionCatalog } from '../types'

const ZH: Record<string, string> = {
  'Audit Logs': '审计日志',
  "View other accounts' audit logs": '查看其他账号的审计日志',
  'View audit records from user and admin roles. Root records are always excluded.': '查看普通用户与管理员的审计记录；超级管理员的记录始终不可见。',
  'Channel Management': '渠道管理',
  'Read channels': '查看渠道',
  'View channel lists and details without secrets.': '查看渠道列表与详情（不含密钥）。',
  'Operate channels': '操作渠道',
  'Test channels, refresh balances, and enable/disable individual, batch, or tagged channels.': '测试渠道、刷新余额，启用/禁用单个、批量或按标签的渠道。',
  'Edit channel routing': '编辑渠道路由',
  'Edit non-sensitive settings such as models, groups, and routing rules.': '编辑模型、分组、路由规则等非敏感设置。',
  'Edit sensitive channel settings': '编辑渠道敏感设置',
  'Create channels or edit keys, base URLs, and overrides.': '新建渠道，或修改密钥、Base URL 与各类覆盖参数。',
  'View channel secrets': '查看渠道密钥',
  'Reserved for viewing complete channel keys after secure verification.': '预留：通过安全验证后查看完整渠道密钥。',
  'Task Plugin': '任务插件',
  'Bind task plugins': '绑定任务插件',
  'List registered task plugins and bind them when creating or editing task plugin channels.': '在新建或编辑插件渠道时列出并绑定已注册的任务插件。',
}
export const permText = (k: string) => ZH[k] ?? k

export const ADMIN_ROLE_KEY = 'admin'

export function roleGrants(cat: PermissionCatalog, key: string): AdminPermissionMatrix {
  return cat.roles.find((r) => r.key === key)?.grants ?? {}
}

/** 按目录生成完整矩阵；value 中缺失的格子取 admin 基线，再缺省为 false */
export function normalizePerms(value: AdminPermissionMatrix | null | undefined, cat: PermissionCatalog): AdminPermissionMatrix {
  const base = roleGrants(cat, ADMIN_ROLE_KEY)
  const out: AdminPermissionMatrix = {}
  for (const r of cat.resources) {
    const acts: Record<string, boolean> = {}
    for (const a of r.actions) acts[a.action] = value?.[r.resource]?.[a.action] ?? base[r.resource]?.[a.action] ?? false
    out[r.resource] = acts
  }
  return out
}

export const samePerms = (a: AdminPermissionMatrix, b: AdminPermissionMatrix) => JSON.stringify(a) === JSON.stringify(b)

export function PermissionMatrix({ catalog, value, onChange, disabled, idPrefix = 'perm' }: {
  catalog: PermissionCatalog
  value: AdminPermissionMatrix
  onChange: (v: AdminPermissionMatrix) => void
  disabled?: boolean
  idPrefix?: string
}) {
  const base = roleGrants(catalog, ADMIN_ROLE_KEY)
  const set = (res: string, act: string, on: boolean) => onChange({ ...value, [res]: { ...value[res], [act]: on } })
  const reset = () => onChange(normalizePerms({}, catalog))
  const changed = catalog.resources.some((r) => r.actions.some((a) => (value[r.resource]?.[a.action] ?? false) !== (base[r.resource]?.[a.action] ?? false)))
  return (
    <div className="stack-sm">
      {catalog.resources.map((r) => (
        <fieldset key={r.resource} className="kbq-a-perm" disabled={disabled}>
          <legend>{permText(r.label_key)} <span className="xs muted mono">{r.resource}</span></legend>
          {r.actions.map((a) => {
            const id = `${idPrefix}-${r.resource}-${a.action}`
            const on = value[r.resource]?.[a.action] ?? false
            const def = base[r.resource]?.[a.action] ?? false
            return (
              <label key={a.action} className="kbq-a-perm-row" htmlFor={id}>
                <input id={id} type="checkbox" checked={on} onChange={(e) => set(r.resource, a.action, e.target.checked)} aria-describedby={`${id}-d`} />
                <span>
                  <span className="kbq-a-perm-name">{permText(a.label_key)}</span>
                  {on !== def && <span className="badge badge-outline xs" style={{ marginLeft: 6 }}>{on ? '已额外授予' : '已收回默认'}</span>}
                  <span id={`${id}-d`} className="xs muted" style={{ display: 'block' }}>{permText(a.description_key)}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
      ))}
      <div className="row-wrap">
        <span className="xs muted">{changed ? '与管理员默认权限不同。' : '当前为管理员默认权限。'}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-sm btn-ghost" disabled={disabled || !changed} onClick={reset}>恢复默认</button>
      </div>
    </div>
  )
}
