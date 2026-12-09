/**
 * 用户页的两个子面板（对齐 rc.52 web/src/features/users/components/dialogs/user-binding-dialog.tsx 与
 * features/subscriptions/components/dialogs/user-subscriptions-dialog.tsx）：
 * - BindingDialog：内置绑定（GET /api/user/:id 字段）+ 自定义 OAuth 绑定（GET /api/user/:id/oauth/bindings），逐项解绑（需安全验证）。
 * - UserSubsDrawer：某用户的订阅列表，新增 / 按套餐重置额度 / 作废 / 硬删除。
 */
import { useCallback, useEffect, useState } from 'react'
import { dt, fmtQuota } from '../../../lib/format'
import { useSession } from '../../../lib/session'
import { Dialog, Drawer, Empty, ErrorState, Loading, Switch, useConfirm, useToast } from '../../../components/ui'
import { useAdmin } from '../context'
import { BINDING_FIELDS, type AdminUser, type BindingType, type CustomOAuthBinding, type SubscriptionPlan, type UserSubscription } from '../types'
import { DEMO_CUSTOM_OAUTH_PROVIDERS } from '../demo/seedUsers'

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)) || '操作失败'
/** 用户在安全验证对话框中点了取消：静默结束，不算失败 */
export const isCancel = (e: unknown) => (e as { code?: string } | null)?.code === 'AUTH_CANCELLED'
export const DEMO_TAG = '（演示数据，未写入后端）'

/** 内置绑定对应 /api/status 的开关（原版 BUILTIN_BINDINGS.statusKey） */
const STATUS_KEY: Partial<Record<BindingType, string>> = {
  github: 'github_oauth', discord: 'discord_oauth', wechat: 'wechat_login', oidc: 'oidc_enabled', telegram: 'telegram_oauth', linuxdo: 'linuxdo_oauth',
}

interface Item { key: string; label: string; value: string; bound: boolean; enabled: boolean; builtin?: BindingType; providerId?: number }

export function BindingDialog({ user, canUnbind, onClose, onChanged }: { user: AdminUser; canUnbind: boolean; onClose: () => void; onChanged: () => void }) {
  const { api, mode } = useAdmin()
  const { status } = useSession()
  const toast = useToast()
  const demo = mode === 'demo'
  const [data, setData] = useState<{ u: AdminUser; oauth: CustomOAuthBinding[] } | null>(null)
  const [err, setErr] = useState('')
  const [oauthErr, setOauthErr] = useState('')
  const [all, setAll] = useState(false)
  const [pending, setPending] = useState<Item | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setErr(''); setOauthErr('')
    try {
      const [u, oauth] = await Promise.all([
        api.getUser(user.id),
        // 原版：自定义绑定加载失败时不阻塞整个对话框
        api.userOAuthBindings(user.id).catch((e) => { setOauthErr(errText(e)); return [] as CustomOAuthBinding[] }),
      ])
      setData({ u, oauth })
    } catch (e) { setErr(errText(e)) }
  }, [api, user.id])
  useEffect(() => { void load() }, [load])

  const st = (status ?? {}) as Record<string, unknown>
  const statusProviders = (st.custom_oauth_providers as { id: number; name: string }[] | undefined) ?? []
  const providers = statusProviders.length || !demo ? statusProviders : DEMO_CUSTOM_OAUTH_PROVIDERS
  const items: Item[] = []
  if (data) {
    for (const b of BINDING_FIELDS) {
      const v = String(data.u[b.field] ?? '')
      const sk = STATUS_KEY[b.type]
      items.push({ key: b.type, label: b.label, value: v, bound: !!v, enabled: !sk || st[sk] === true || demo, builtin: b.type })
    }
    const map = new Map(data.oauth.map((o) => [o.provider_id, o]))
    const seen = new Set<number>()
    for (const p of providers) {
      seen.add(p.id)
      const b = map.get(p.id)
      items.push({ key: `oauth_${p.id}`, label: p.name || String(p.id), value: b?.provider_user_id ?? '', bound: !!b, enabled: true, providerId: p.id })
    }
    // 提供方已不在站点配置中（被删除/停用），但用户仍有绑定记录
    for (const o of data.oauth) if (!seen.has(o.provider_id)) items.push({ key: `oauth_${o.provider_id}`, label: o.provider_name || String(o.provider_id), value: o.provider_user_id || '—', bound: true, enabled: false, providerId: o.provider_id })
  }
  const shown = all ? items : items.filter((x) => x.bound)
  const bound = items.filter((x) => x.bound).length

  const unbind = async (it: Item) => {
    setBusy(true)
    try {
      if (it.builtin) await api.clearUserBinding(user.id, it.builtin)
      else if (it.providerId) await api.unbindUserOAuth(user.id, it.providerId)
      toast(`已解绑 ${it.label}${demo ? DEMO_TAG : ''}`)
      setPending(null); await load(); onChanged()
    } catch (e) { if (!isCancel(e)) toast(errText(e), 'err') } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title={`账号绑定 · ${user.username}`} footer={<button className="btn" onClick={onClose}>关闭</button>}>
      {err ? <ErrorState message={err} onRetry={() => void load()} /> : !data ? <Loading rows={3} /> : <div className="stack">
        <div className="row-wrap">
          <span className="small muted">{data.u.username}（ID {data.u.id}） · 已绑定 {bound} / {items.length}</span>
          <span className="spacer" />
          <button type="button" className="btn btn-sm btn-ghost" aria-pressed={all} onClick={() => setAll((v) => !v)}>{all ? '仅显示已绑定' : '显示全部方式'}</button>
        </div>
        {oauthErr && <div className="alert alert-warn" role="status">自定义 OAuth 绑定加载失败：{oauthErr}</div>}
        {!shown.length ? <Empty title={all ? '没有可用的登录方式' : '该用户没有任何绑定'} /> : <div role="list" aria-label="账号绑定">
          {shown.map((b) => <div className="kbq-a-bind" role="listitem" key={b.key}>
            <span>{b.label}{b.providerId !== undefined && <span className="xs muted">（自定义）</span>}</span>
            {!b.enabled && <span className="badge badge-outline">已停用</span>}
            <span className={`mono ellipsis ${b.bound ? '' : 'muted'}`} style={{ flex: 1 }}>{b.bound ? b.value : '未绑定'}</span>
            {b.bound && (pending?.key === b.key
              ? <span className="row-wrap" role="group" aria-label={`确认解绑 ${b.label}`}>
                  <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => unbind(b)}>{busy ? '处理中…' : '确认解绑'}</button>
                  <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setPending(null)}>取消</button>
                </span>
              : <button className="btn btn-sm btn-ghost danger-text" disabled={!canUnbind || busy} title={canUnbind ? undefined : '不能操作该用户'} onClick={() => setPending(b)}>解绑</button>)}
          </div>)}
        </div>}
        {pending && <p className="small kbq-a-warn" role="status" aria-live="polite">解绑「{pending.label}」后，对方将无法再用该方式登录。{demo ? '' : '提交时需要完成一次身份验证。'}</p>}
        <p className="xs muted" style={{ margin: 0 }}>绑定由用户在「安全设置」中自行管理；管理员只能解绑。</p>
      </div>}
    </Dialog>
  )
}

/* ---------------- 订阅管理 ---------------- */
const SUB_STATUS: Record<string, [string, string]> = { active: ['生效中', 'badge-ok'], expired: ['已过期', 'badge-outline'], cancelled: ['已作废', 'badge-danger'] }

export function UserSubsDrawer({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { api, mode } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const demo = mode === 'demo'
  const [subs, setSubs] = useState<UserSubscription[] | null>(null)
  const [plans, setPlans] = useState<SubscriptionPlan[]>([])
  const [err, setErr] = useState('')
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState('')
  const [reset, setReset] = useState<{ sub: UserSubscription; advance: boolean } | null>(null)

  const load = useCallback(async () => {
    setErr('')
    try {
      const [s, p] = await Promise.all([api.userSubscriptions(user.id), api.listPlans()])
      setSubs(s); setPlans(p)
    } catch (e) { setErr(errText(e)) }
  }, [api, user.id])
  useEffect(() => { void load() }, [load])

  const title = (id: number) => plans.find((p) => p.id === id)?.title ?? `套餐 #${id}`
  const act = async (k: string, fn: () => Promise<string | null | void>, ok: string) => {
    setBusy(k)
    try { const m = await fn(); toast(`${typeof m === 'string' && m ? m : ok}${demo ? DEMO_TAG : ''}`); await load(); return true }
    catch (e) { toast(errText(e), 'err'); return false } finally { setBusy('') }
  }
  const add = async () => {
    if (!pick) { toast('请选择要发放的套餐', 'err'); return }
    if (await act('add', () => api.grantSubscription({ user_id: user.id, plan_id: Number(pick) }), '已新增订阅')) setPick('')
  }
  const invalidate = async (s: UserSubscription) => {
    if (await confirm({ title: '作废订阅', danger: true, confirmText: '作废', body: `作废后「${title(s.plan_id)}」立即失效，剩余额度不再可用；若套餐配置了到期降级分组，用户分组会随之调整。` }))
      await act(`inv-${s.id}`, () => api.cancelUserSubscription(s.id), '订阅已作废')
  }
  const remove = async (s: UserSubscription) => {
    if (await confirm({ title: '删除订阅记录', danger: true, confirmText: '永久删除', body: `将永久删除订阅 #${s.id}（${title(s.plan_id)}）的记录，此操作不可撤销。只想停止使用时请选择「作废」。` }))
      await act(`del-${s.id}`, () => api.deleteUserSubscription(s.id), '订阅记录已删除')
  }
  const doReset = async () => {
    if (!reset) return
    setBusy('reset')
    try {
      const r = await api.resetUserSubscriptions(user.id, reset.sub.plan_id, reset.advance)
      toast(`已重置 ${r.reset_count} 个生效中的订阅（匹配 ${r.matched_count} 个）${demo ? DEMO_TAG : ''}`)
      setReset(null); await load()
    } catch (e) { toast(errText(e), 'err') } finally { setBusy('') }
  }
  const now = Date.now() / 1000

  return (
    <Drawer open onClose={onClose} title={`订阅管理 · ${user.username}`} footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="stack">
        {demo && <p className="small muted" style={{ margin: 0 }}>演示模式：订阅操作只修改本地示例数据，不产生任何支付或扣款。</p>}
        <div className="row-wrap" role="group" aria-label="新增订阅">
          <select className="select" aria-label="选择套餐" value={pick} onChange={(e) => setPick(e.target.value)} style={{ flex: 1, minWidth: 160 }}>
            <option value="">选择要发放的套餐</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.title}{p.enabled ? '' : '（已下架）'}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy !== '' || !pick} onClick={add}>{busy === 'add' ? '发放中…' : '新增订阅'}</button>
        </div>
        {reset && <div className="card card-pad stack-sm" role="region" aria-label="重置订阅额度">
          <b>重置「{title(reset.sub.plan_id)}」的订阅额度</b>
          <span className="small">将该用户所有生效中的「{title(reset.sub.plan_id)}」订阅的已用额度清零。</span>
          <Switch checked={reset.advance} onChange={(v) => setReset({ ...reset, advance: v })} label="同时顺延下次重置时间" />
          <div className="row-wrap"><button className="btn btn-sm btn-primary" disabled={busy !== ''} onClick={doReset}>{busy === 'reset' ? '重置中…' : '确认重置'}</button><button className="btn btn-sm btn-ghost" onClick={() => setReset(null)}>取消</button></div>
        </div>}
        {err ? <ErrorState message={err} onRetry={() => void load()} /> : !subs ? <Loading rows={3} /> : !subs.length ? <Empty title="该用户没有订阅记录" /> :
          <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="订阅记录">
            {subs.map((s) => {
              const st = s.status === 'active' && s.end_time < now ? 'expired' : s.status
              const [l, c] = SUB_STATUS[st] ?? [st, '']
              const active = st === 'active'
              return <li key={s.id} className="card card-pad stack-sm">
                <div className="row-wrap">
                  <b>{title(s.plan_id)}</b><span className={`badge ${c}`}>{l}</span><span className="xs muted">#{s.id} · 来源 {s.source || '—'}</span>
                </div>
                <div className="small">{dt(s.start_time)} → {dt(s.end_time)}</div>
                <div className="small">额度 {s.amount_total > 0 ? `${fmtQuota(s.amount_used)} / ${fmtQuota(s.amount_total)}` : '不限'}{s.next_reset_time ? ` · 下次重置 ${dt(s.next_reset_time)}` : ''}</div>
                <div className="row-wrap">
                  {active && <button className="btn btn-sm" disabled={busy !== ''} onClick={() => setReset({ sub: s, advance: true })}>重置额度</button>}
                  {active && <button className="btn btn-sm btn-ghost" disabled={busy !== ''} onClick={() => invalidate(s)}>{busy === `inv-${s.id}` ? '处理中…' : '作废'}</button>}
                  <button className="btn btn-sm btn-ghost danger-text" disabled={busy !== ''} onClick={() => remove(s)}>{busy === `del-${s.id}` ? '删除中…' : '删除'}</button>
                </div>
              </li>
            })}
          </ul>}
      </div>
    </Drawer>
  )
}
