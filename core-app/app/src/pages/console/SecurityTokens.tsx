// Access tokens (rc.52 features/security/api.ts, hooks/use-access-tokens.ts,
// components/access-tokens-card|access-token-item, dialogs/access-token-create|edit,
// lib/access-token-catalog|schema).
//   list    : GET /api/user/access_tokens → { items: AccessTokenItem[], legacy: LegacyAccessToken | null }
//   catalog : GET /api/user/access_tokens/catalog → { groups: [{ group, resources }], max_tokens, default_expiry_days }
//   create  : requestProof('access_token.generate',{scopes,expires_at}) → POST { name, scopes, expires_at } → { token, item }
//   edit    : PATCH /api/user/access_tokens/:id { name } (rename: no proof)
//             { name, scopes } → requestProof('access_token.update',{token_id,scopes}) first
//   revoke  : requestProof('access_token.revoke',{token_id}) → DELETE /:id;  legacy: {legacy:true} → DELETE /legacy
import { useEffect, useState } from 'react'
import { useApi } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { dt, relTime } from '../../lib/format'
import { proofOptions } from '../../lib/secure-verification'
import { useSecureVerification } from '../../components/SecureVerification'
import { CopyButton, Dialog, Empty, ErrorState, Field, Loading, useConfirm, useToast } from '../../components/ui'

interface TokenItem { id: number; name: string; token_ref: string; token_hint: string; scopes: string[]; expires_at: number; last_used_at: number; last_used_ip: string; created_at: number }
interface Legacy { token_hint: string; token_ref: string; created_at: number | null; last_used_at: number | null; last_used_ip: string; retire_at: number }
interface ActionDef { action: string; label_key: string; description_key?: string }
interface ResourceDef { resource: string; label_key: string; actions: ActionDef[] }
interface Catalog { groups: { group: 'personal' | 'admin' | 'system'; resources: ResourceDef[] }[]; max_tokens: number; default_expiry_days: number }

const GROUP_LABEL: Record<string, string> = { personal: '个人', admin: '管理', system: '系统' }
const EXPIRY: { v: string; label: string; days?: number }[] = [{ v: '30d', label: '30 天', days: 30 }, { v: '90d', label: '90 天', days: 90 }, { v: '180d', label: '180 天', days: 180 }, { v: '1y', label: '1 年', days: 365 }, { v: 'custom', label: '自定义' }, { v: 'never', label: '永不过期' }]
const isCancel = (e: unknown) => (e as any)?.code === 'AUTH_CANCELLED'
const chars = (s: string) => [...s].length
/** rc.52 returns { items, legacy }; a bare array is tolerated as well. */
const normalize = (d: any): { items: TokenItem[]; legacy: Legacy | null } => Array.isArray(d) ? { items: d, legacy: null } : { items: d?.items ?? [], legacy: d?.legacy ?? null }

export function AccessTokensCard() {
  const toast = useToast()
  const confirm = useConfirm()
  const { requestProof } = useSecureVerification()
  const list = useApi<any>('/api/user/access_tokens')
  const catalog = useApi<Catalog>('/api/user/access_tokens/catalog')
  const [createOpen, setCreateOpen] = useState(false)
  const [edit, setEdit] = useState<TokenItem | null>(null)
  const [plain, setPlain] = useState('')
  const [busy, setBusy] = useState(false)
  const data = list.data ? normalize(list.data) : null
  const max = catalog.data?.max_tokens ?? 0
  const full = !!data && max > 0 && data.items.length >= max

  const revoke = async (t: TokenItem | null) => {
    const label = t ? `「${t.name}」` : '旧版访问令牌'
    if (!(await confirm({ title: `吊销${label}`, body: '吊销后使用该令牌的脚本会立即失效，且无法恢复。', danger: true, confirmText: '吊销' }))) return
    setBusy(true)
    try {
      const proof = await requestProof('access_token.revoke', t ? { token_id: t.id } : { legacy: true }, { title: `吊销${label}` })
      const r = await api('DELETE', t ? `/api/user/access_tokens/${t.id}` : '/api/user/access_tokens/legacy', undefined, proofOptions(proof))
      r.success ? toast(isDemo() ? '已吊销（演示）' : '访问令牌已吊销') : toast(r.message || '吊销失败', 'err')
    } catch (e) { if (!isCancel(e)) toast((e as Error).message || '吊销失败', 'err') } finally { setBusy(false); list.reload() }
  }
  return (
    <section className="card" style={{ gridColumn: '1 / -1' }}>
      <div className="card-head"><h2>访问令牌</h2><span className="small muted">用于调用管理 API（不是模型调用密钥）</span><span className="spacer" />
        <button className="btn btn-sm btn-primary" disabled={!catalog.data || full || busy} title={full ? `最多 ${max} 个` : undefined} onClick={() => setCreateOpen(true)}>新建</button></div>
      <div className="card-body stack-sm">
        {catalog.error && <div className="alert alert-warn" role="alert">权限目录加载失败：{catalog.error}</div>}
        {full && <p className="xs muted">已达到上限 {max} 个，请先吊销不用的令牌。</p>}
        {list.loading ? <Loading rows={2} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <>
          {data!.legacy && <div className="alert alert-warn" role="status"><div className="stack-sm" style={{ flex: 1 }}>
            <div><b>旧版访问令牌</b> <span className="mono small">{data!.legacy.token_hint}</span> 将于 {dt(data!.legacy.retire_at)} 停用，请改用新令牌。</div>
            <div className="xs muted">{data!.legacy.last_used_at ? `最近使用 ${relTime(data!.legacy.last_used_at)}${data!.legacy.last_used_ip ? ` · ${data!.legacy.last_used_ip}` : ''}` : '从未使用'}</div>
            <button className="btn btn-sm btn-danger" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => revoke(null)}>吊销旧令牌</button></div></div>}
          {!data!.items.length ? <Empty title="没有访问令牌" /> :
            <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{data!.items.map((t) => {
              const expired = t.expires_at > 0 && t.expires_at * 1000 < Date.now()
              return <li key={t.id} className="row" style={{ flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                <b>{t.name}</b>{t.token_hint && <span className="mono xs muted">{t.token_hint}</span>}{expired && <span className="badge badge-danger">已过期</span>}
                <span className="xs muted" style={{ flexBasis: '100%' }}>{t.scopes.length ? t.scopes.join(', ') : '无权限'} · 创建于 {dt(t.created_at)} · {t.expires_at ? `${expired ? '过期于' : '有效期至'} ${dt(t.expires_at)}` : '永不过期'} · {t.last_used_at ? `最近使用 ${relTime(t.last_used_at)}${t.last_used_ip ? `（${t.last_used_ip}）` : ''}` : '从未使用'}</span>
                <span className="spacer" />
                <button className="btn btn-sm btn-ghost" disabled={busy || !catalog.data} onClick={() => setEdit(t)}>编辑</button>
                <button className="btn btn-sm btn-ghost danger-text" disabled={busy} onClick={() => revoke(t)}>吊销</button>
              </li>
            })}</ul>}
        </>}
      </div>
      {catalog.data && <CreateDialog open={createOpen} catalog={catalog.data} onClose={() => setCreateOpen(false)} onCreated={(tok) => { setCreateOpen(false); setPlain(tok); list.reload() }} />}
      {catalog.data && edit && <EditDialog token={edit} catalog={catalog.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload() }} />}
      <Dialog open={!!plain} onClose={() => setPlain('')} title="访问令牌已创建" footer={<button className="btn btn-primary" onClick={() => setPlain('')}>我已保存</button>}>
        <div className="stack-sm"><div className="alert alert-warn">此令牌只显示一次，关闭后无法再次查看。{isDemo() && ' 演示令牌不能用于任何调用。'}</div>
          <div className="input-group"><input className="input mono" readOnly value={plain} aria-label="访问令牌" /><CopyButton text={plain} small={false} /></div></div>
      </Dialog>
    </section>
  )
}

function ScopePicker({ catalog, value, onChange, disabled }: { catalog: Catalog; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const groups = catalog.groups.filter((g) => g.resources.length > 0)
  const toggle = (s: string, on: boolean) => onChange(on ? [...new Set([...value, s])].sort() : value.filter((x) => x !== s))
  if (!groups.length) return <p className="small muted">当前账户没有可授予的权限。</p>
  return (
    <div className="stack-sm">{groups.map((g) => (
      <fieldset key={g.group} style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 10, margin: 0 }}>
        <legend className="label" style={{ padding: '0 4px' }}>{GROUP_LABEL[g.group] ?? g.group}</legend>
        <div className="stack-sm">{g.resources.map((r) => <div key={r.resource} className="row-wrap"><span className="small" style={{ minWidth: 96 }}>{r.label_key || r.resource}</span>
          {r.actions.map((a) => { const s = `${r.resource}:${a.action}`; return <label key={s} className="check" title={a.description_key || s}><input type="checkbox" disabled={disabled} checked={value.includes(s)} onChange={(e) => toggle(s, e.target.checked)} />{a.label_key || a.action}</label> })}</div>)}</div>
      </fieldset>))}</div>
  )
}

function CreateDialog({ open, catalog, onClose, onCreated }: { open: boolean; catalog: Catalog; onClose: () => void; onCreated: (t: string) => void }) {
  const { requestProof } = useSecureVerification()
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('30d')
  const [custom, setCustom] = useState('')
  const [scopes, setScopes] = useState<string[]>([])
  const [err, setErr] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setName(''); setScopes([]); setCustom(''); setErr({}); const d = catalog.default_expiry_days; setExpiry(EXPIRY.find((x) => x.days === d)?.v ?? '30d') } }, [open, catalog.default_expiry_days])
  if (!open) return null
  const submit = async () => {
    const e: Record<string, string> = {}
    const n = name.trim()
    if (!n) e.name = '请输入名称'; else if (chars(n) > 64) e.name = '名称最多 64 个字符'
    let expires_at = 0
    if (expiry === 'custom') { const t = custom ? new Date(custom).getTime() : NaN; if (!Number.isFinite(t) || t < Date.now() + 3600_000) e.expiry = '请选择至少 1 小时之后的时间'; else expires_at = Math.floor(t / 1000) }
    else if (expiry !== 'never') expires_at = Math.floor(Date.now() / 1000) + (EXPIRY.find((x) => x.v === expiry)!.days!) * 86400
    if (!scopes.length) e.scopes = '至少选择一个权限'
    setErr(e); if (Object.keys(e).length) return
    setBusy(true)
    try {
      const proof = await requestProof('access_token.generate', { scopes, expires_at }, { title: '创建访问令牌' })
      const r = await api<{ token: string }>('POST', '/api/user/access_tokens', { name: n, scopes, expires_at }, proofOptions(proof))
      r.success && r.data?.token ? onCreated(r.data.token) : setErr({ form: r.message || '创建失败' })
    } catch (x) { if (!isCancel(x)) setErr({ form: (x as Error).message || '创建失败' }) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} wide title="新建访问令牌" footer={<><span className="xs muted" style={{ marginRight: 'auto' }}>创建需要安全验证</span><button className="btn" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? '创建中…' : '创建'}</button></>}>
      <div className="stack">
        <Field label="名称" htmlFor="atn" error={err.name}><input id="atn" className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></Field>
        <Field label="有效期" htmlFor="atx" error={err.expiry}>
          <select id="atx" className="select" value={expiry} onChange={(e) => setExpiry(e.target.value)}>{EXPIRY.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select>
          {expiry === 'custom' && <input className="input" type="datetime-local" aria-label="自定义过期时间" value={custom} onChange={(e) => setCustom(e.target.value)} style={{ marginTop: 6 }} />}
        </Field>
        <div className="field"><span className="label">权限</span><ScopePicker catalog={catalog} value={scopes} onChange={setScopes} disabled={busy} />{err.scopes && <div className="err" role="alert">{err.scopes}</div>}</div>
        {err.form && <div className="alert alert-danger" role="alert">{err.form}</div>}
      </div>
    </Dialog>
  )
}

function EditDialog({ token, catalog, onClose, onSaved }: { token: TokenItem; catalog: Catalog; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const { requestProof } = useSecureVerification()
  const offered = new Set(catalog.groups.flatMap((g) => g.resources.flatMap((r) => r.actions.map((a) => `${r.resource}:${a.action}`))))
  const initial = token.scopes.filter((s) => offered.has(s)).sort()
  const dropped = token.scopes.filter((s) => !offered.has(s))
  const [name, setName] = useState(token.name)
  const [scopes, setScopes] = useState<string[]>(initial)
  const [err, setErr] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const n = name.trim()
    const e: Record<string, string> = {}
    if (!n) e.name = '请输入名称'; else if (chars(n) > 64) e.name = '名称最多 64 个字符'
    const next = [...scopes].sort()
    const changed = next.join(' ') !== initial.join(' ')
    if (changed && !next.length) e.scopes = '至少选择一个权限'
    setErr(e); if (Object.keys(e).length) return
    setBusy(true)
    try {
      let r
      if (!changed) r = await api('PATCH', `/api/user/access_tokens/${token.id}`, { name: n })
      else { const proof = await requestProof('access_token.update', { token_id: token.id, scopes: next }, { title: '修改访问令牌权限' }); r = await api('PATCH', `/api/user/access_tokens/${token.id}`, { name: n, scopes: next }, proofOptions(proof)) }
      if (r.success) { toast(isDemo() ? '已保存（演示）' : '已保存'); onSaved() } else setErr({ form: r.message || '保存失败' })
    } catch (x) { if (!isCancel(x)) setErr({ form: (x as Error).message || '保存失败' }) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={() => !busy && onClose()} wide title="编辑访问令牌" footer={<><span className="xs muted" style={{ marginRight: 'auto' }}>修改权限需要安全验证；仅改名不需要</span><button className="btn" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? '保存中…' : '保存'}</button></>}>
      <div className="stack">
        <Field label="名称" htmlFor="ate-n" error={err.name}><input id="ate-n" className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></Field>
        {dropped.length > 0 && <div className="alert alert-warn">以下权限已不在可授予范围内，修改权限后将被移除：<span className="mono small">{dropped.join(', ')}</span></div>}
        <div className="field"><span className="label">权限</span><ScopePicker catalog={catalog} value={scopes} onChange={setScopes} disabled={busy} />{err.scopes && <div className="err" role="alert">{err.scopes}</div>}</div>
        {err.form && <div className="alert alert-danger" role="alert">{err.form}</div>}
      </div>
    </Dialog>
  )
}
