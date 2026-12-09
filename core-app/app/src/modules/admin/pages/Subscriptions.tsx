/**
 * /subscriptions — 管理端订阅套餐（role≥10）。与用户端 /wallet 的订阅购买不同。
 * 字段与接口对齐 rc.52 web/src/features/subscriptions + controller/subscription.go：
 * - 套餐：title / subtitle / price_amount(0–9999) / currency(后端固定 USD) / duration_unit(year|month|day|hour|custom)
 *   + duration_value / custom_seconds / total_amount(0=不限) / quota_reset_period(+custom 秒) / enabled / sort_order
 *   / allow_balance_pay / allow_wallet_overflow / max_purchase_per_user(0=不限) / upgrade_group / downgrade_group
 *   / stripe_price_id / creem_product_id / waffo_pancake_product_id。
 * - 重置订阅：POST plans/:id/subscriptions/reset { advance_reset_time }。
 * - 用户订阅：原版只能按用户查询（users/:id/subscriptions）；全局列表与删除套餐原版后端没有，live 下禁用。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryState, useTitle } from '../../../hooks'
import { dt, fmtQuota, QUOTA_PER_UNIT } from '../../../lib/format'
import { DataTable, DemoNote, Dialog, Drawer, Empty, Field, PageHead, Pager, RowMenu, Switch, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import { LIVE_MISSING_MSG } from '../api'
import type { Paged, PlanDraft, PlanDurationUnit, PlanResetPeriod, SubscriptionPlan, SubscriptionResetResult, UserSubscription } from '../types'
import '../admin-people.css'

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)) || '操作失败'
const DEMO_TAG = '（演示数据，未写入后端）'

const UNIT_LABEL: Record<PlanDurationUnit, string> = { year: '年', month: '个月', day: '天', hour: '小时', custom: '自定义' }
const RESET_LABEL: Record<PlanResetPeriod, string> = { never: '不重置', daily: '每天', weekly: '每周', monthly: '每月', custom: '自定义' }
const SUB_STATUS: Record<string, [string, string]> = { active: ['生效中', 'badge-ok'], expired: ['已过期', 'badge-outline'], cancelled: ['已作废', 'badge-danger'] }
const SOURCE_LABEL: Record<string, string> = { stripe: 'Stripe', creem: 'Creem', waffo: 'Waffo', balance: '余额支付', admin: '管理员发放' }

const secText = (s?: number) => { if (!s) return '—'; if (s % 86400 === 0) return `${s / 86400} 天`; if (s % 3600 === 0) return `${s / 3600} 小时`; return `${s} 秒` }
const durText = (p: Pick<SubscriptionPlan, 'duration_unit' | 'duration_value' | 'custom_seconds'>) =>
  (p.duration_unit === 'custom' ? secText(p.custom_seconds) : `${p.duration_value} ${UNIT_LABEL[p.duration_unit] ?? p.duration_unit}`)
const resetText = (p: Pick<SubscriptionPlan, 'quota_reset_period' | 'quota_reset_custom_seconds'>) =>
  (p.quota_reset_period === 'custom' ? `每 ${secText(p.quota_reset_custom_seconds)}` : RESET_LABEL[p.quota_reset_period] ?? p.quota_reset_period)
const price = (p: { price_amount: number; currency: string }) => `${p.currency === 'CNY' ? '¥' : '$'}${p.price_amount.toFixed(2)}`

function useLoad<T>(fn: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const f = useRef(fn); f.current = fn
  const reload = useCallback(async () => {
    const id = ++seq.current
    setLoading(true); setError(null)
    try { const d = await f.current(); if (id === seq.current) setData(d) }
    catch (e) { if (id === seq.current) setError(errText(e)) }
    finally { if (id === seq.current) setLoading(false) }
  }, [])
  useEffect(() => { reload() }, [reload, key])
  return { data, loading, error, reload }
}

/** 稳定引用的回调：Dialog/Drawer 焦点陷阱以 onClose 为依赖。 */
function useEvent<A extends unknown[]>(fn: (...a: A) => void) {
  const r = useRef(fn); r.current = fn
  return useCallback((...a: A) => r.current(...a), [])
}

export default function Subscriptions() {
  useTitle('订阅套餐')
  const { mode } = useAdmin()
  const q = useQueryState()
  const tab = q.get('tab') === 'users' ? 'users' : 'plans'
  return (
    <>
      <PageHead title="订阅套餐" desc="管理可售卖的订阅套餐与用户订阅。用户在「钱包」页购买，本页仅供管理员配置。" />
      <div className="stack">
        {mode === 'demo' && <DemoNote>演示模式：套餐与订阅为示例数据，修改只保存在本地浏览器中；不会创建任何真实支付产品或扣款。</DemoNote>}
        <div className="tabs kbq-a-tabsbar" role="tablist" aria-label="订阅管理">
          <button className="tab" role="tab" aria-selected={tab === 'plans'} onClick={() => q.set({ tab: '', p: '', q: '', plan: '', status: '', uid: '' })}>套餐</button>
          <button className="tab" role="tab" aria-selected={tab === 'users'} onClick={() => q.set({ tab: 'users', p: '' })}>用户订阅</button>
        </div>
        <div role="tabpanel">{tab === 'plans' ? <PlansPanel /> : <UserSubsPanel />}</div>
      </div>
    </>
  )
}

/* ================= 套餐 ================= */
function PlansPanel() {
  const { api, mode } = useAdmin()
  const demo = mode === 'demo'
  const toast = useToast()
  const confirm = useConfirm()
  const plans = useLoad<SubscriptionPlan[]>(() => api.listPlans(), mode)
  const groups = useLoad<string[]>(() => api.groups(), mode)
  const [edit, setEdit] = useState<SubscriptionPlan | 'new' | null>(null)
  const advance = useRef(true)
  const rows = (plans.data ?? []).slice().sort((a, b) => b.sort_order - a.sort_order || b.id - a.id)

  const run = async <T,>(fn: () => Promise<T>, ok: string | ((r: T) => string)) => {
    try { const r = await fn(); const m = typeof ok === 'function' ? ok(r) : ok; toast(demo ? m + DEMO_TAG : m); plans.reload(); return true }
    catch (e) { toast(errText(e), 'err'); return false }
  }
  const toggle = async (p: SubscriptionPlan) => {
    const on = !p.enabled
    if (await confirm({ title: on ? '上架套餐' : '下架套餐', confirmText: on ? '上架' : '下架', danger: !on,
      body: on ? `「${p.title}」将出现在用户的钱包页，可被购买。` : `「${p.title}」将不再对用户展示和售卖；已购买的订阅不受影响。` }))
      run(() => api.togglePlan(p.id, on), on ? '已上架' : '已下架')
  }
  const del = async (p: SubscriptionPlan) => {
    const n = p.subscriber_count ?? 0
    if (await confirm({ title: '删除套餐', danger: true, confirmText: '删除', typeToConfirm: n > 0 ? p.title : undefined,
      body: <>删除「{p.title}」后不可恢复。{n > 0 && <b> 当前有 {n} 个生效订阅关联此套餐，建议先下架。</b>}</> }))
      run(() => api.deletePlan(p.id), '套餐已删除')
  }
  const reset = async (p: SubscriptionPlan) => {
    advance.current = true
    if (await confirm({ title: '重置订阅额度', danger: true, confirmText: '重置', typeToConfirm: p.title,
      body: <div className="stack-sm">
        <p style={{ margin: 0 }}>将把「{p.title}」下所有生效中订阅的已用额度清零，立即恢复为完整额度。此操作无法撤销。</p>
        <label className="check"><input type="checkbox" defaultChecked onChange={(e) => { advance.current = e.target.checked }} />同时把下次重置时间顺延到从现在起算</label>
      </div> }))
      run(() => api.resetPlanSubscriptions(p.id, advance.current), (r: SubscriptionResetResult) => `已重置 ${r.reset_count} 个订阅（匹配 ${r.matched_count} 个，涉及 ${r.user_count} 位用户）`)
  }

  return (
    <div className="card">
      <div className="toolbar">
        <span className="small muted">共 {rows.length} 个套餐，按排序值从高到低展示</span>
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost btn-icon" onClick={plans.reload} aria-label="刷新"><Icon name="refresh" /></button>
        <button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}><Icon name="plus" />新建套餐</button>
      </div>
      <DataTable label="套餐列表" rows={rows} loading={plans.loading} error={plans.error} onRetry={plans.reload}
        empty={<Empty title="还没有套餐"><p>创建套餐后，用户可在钱包页购买。</p><button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}>新建套餐</button></Empty>}
        cols={[
          { key: 'title', title: '套餐', mobile: 'title', render: (p) => <div><div className="kbq-a-name">{p.title}</div>{p.subtitle && <div className="kbq-a-sub">{p.subtitle}</div>}</div> },
          { key: 'price', title: '价格', render: (p) => <span className="num">{price(p)}</span> },
          { key: 'dur', title: '有效期', render: (p) => durText(p) },
          { key: 'amount', title: '额度 / 重置', render: (p) => <span className="small"><span className="num">{p.total_amount ? fmtQuota(p.total_amount) : '不限'}</span> · {resetText(p)}</span> },
          { key: 'group', title: '分组变更', mobile: false, render: (p) => p.upgrade_group || p.downgrade_group ? <span className="small">{p.upgrade_group || '—'} → {p.downgrade_group || '—'}</span> : '—' },
          { key: 'limit', title: '限购', mobile: false, render: (p) => p.max_purchase_per_user ? `${p.max_purchase_per_user} 次/人` : '不限' },
          { key: 'status', title: '状态', render: (p) => <span className={`badge ${p.enabled ? 'badge-ok' : 'badge-outline'}`}>{p.enabled ? '已上架' : '已下架'}</span> },
          ...(demo ? [{ key: 'subs', title: '生效订阅', render: (p: SubscriptionPlan) => <span className="num">{p.subscriber_count ?? 0}</span> }] : []),
          { key: 'pay', title: '支付方式', mobile: false, render: (p) => [p.allow_balance_pay && '余额', p.stripe_price_id && 'Stripe', p.creem_product_id && 'Creem', p.waffo_pancake_product_id && 'Waffo'].filter(Boolean).join(' · ') || <span className="muted">未配置</span> },
          { key: 'sort', title: '排序', mobile: false, render: (p) => <span className="num muted">{p.sort_order}</span> },
        ]}
        actions={(p) => <>
          <button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}>编辑</button>
          <RowMenu label={`${p.title} 更多操作`} items={[
            { label: p.enabled ? '下架' : '上架', onClick: () => toggle(p) },
            { label: '重置订阅额度…', onClick: () => reset(p), danger: true },
            'sep',
            demo ? { label: '删除', danger: true, onClick: () => del(p) } : { label: `删除（${LIVE_MISSING_MSG}）`, onClick: () => {}, disabled: true },
          ]} />
        </>} />
      {!demo && <p className="small muted" style={{ padding: '0 16px 12px' }}>原版后端不提供删除套餐接口，不再售卖的套餐请下架。</p>}
      {edit && <PlanDrawer value={edit === 'new' ? null : edit} groups={groups.data ?? []} demo={demo}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); plans.reload() }} />}
    </div>
  )
}

const EMPTY_PLAN: PlanDraft = {
  title: '', subtitle: '', price_amount: 0, currency: 'USD', duration_unit: 'month', duration_value: 1, custom_seconds: 0,
  total_amount: 0, quota_reset_period: 'never', quota_reset_custom_seconds: 0, enabled: true, sort_order: 0,
  allow_balance_pay: true, allow_wallet_overflow: true, max_purchase_per_user: 0, upgrade_group: '', downgrade_group: '',
  stripe_price_id: '', creem_product_id: '', waffo_pancake_product_id: '',
}

function toDraft(p: SubscriptionPlan): PlanDraft {
  const { subscriber_count: _s, created_time: _c, ...rest } = p
  return { ...EMPTY_PLAN, ...rest }
}

function PlanDrawer({ value, groups, demo, onClose, onSaved }: { value: SubscriptionPlan | null; groups: string[]; demo: boolean; onClose: () => void; onSaved: () => void }) {
  const { api } = useAdmin()
  const toast = useToast()
  const isNew = !value
  const [f, setF] = useState<PlanDraft>(value ? toDraft(value) : { ...EMPTY_PLAN })
  const [usd, setUsd] = useState(String((value?.total_amount ?? 0) / QUOTA_PER_UNIT))
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const set = <K extends keyof PlanDraft>(k: K, v: PlanDraft[K]) => { setF((x) => ({ ...x, [k]: v })); setDirty(true) }
  const close = useEvent(() => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() })
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s))
  const totalQuota = Math.round((Number.parseFloat(usd) || 0) * QUOTA_PER_UNIT)

  const submit = async () => {
    const er: Record<string, string> = {}
    if (!f.title.trim()) er.title = '请输入套餐标题'
    if (!(f.price_amount >= 0)) er.price = '价格不能为负'
    else if (f.price_amount > 9999) er.price = '价格不能超过 9999'
    if (f.duration_unit === 'custom') { if (!(f.custom_seconds > 0)) er.dur = '自定义时长需大于 0 秒' }
    else if (!(Number.isInteger(f.duration_value) && f.duration_value >= 1)) er.dur = '有效期需为 ≥1 的整数'
    const u = Number.parseFloat(usd)
    if (!Number.isFinite(u) || u < 0) er.amount = '额度不能为负（0 表示不限）'
    if (f.quota_reset_period === 'custom' && !(f.quota_reset_custom_seconds > 0)) er.reset = '自定义重置周期需大于 0 秒'
    if (!(Number.isInteger(f.max_purchase_per_user) && f.max_purchase_per_user >= 0)) er.max = '需为 ≥0 的整数（0 表示不限）'
    setE(er); if (Object.keys(er).length) return
    setBusy(true)
    try {
      await api.savePlan({ ...f, id: value?.id, title: f.title.trim(), subtitle: f.subtitle.trim(), currency: 'USD', total_amount: totalQuota })
      toast((isNew ? '套餐已创建' : '套餐已保存') + (demo ? DEMO_TAG : ''))
      setDirty(false); onSaved()
    } catch (x) { toast(errText(x), 'err') } finally { setBusy(false) }
  }

  const groupOpts = Array.from(new Set([...groups, f.upgrade_group, f.downgrade_group].filter(Boolean)))
  return (
    <Drawer open onClose={close} title={isNew ? '新建套餐' : `编辑套餐 · ${value!.title}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>}>
      <form className="stack" onSubmit={(x) => { x.preventDefault(); submit() }} noValidate>
        <Field label="标题" htmlFor="p-title" required error={e.title}><input id="p-title" className="input" value={f.title} onChange={(x) => set('title', x.target.value)} aria-invalid={!!e.title} data-autofocus /></Field>
        <Field label="副标题" htmlFor="p-sub" hint="展示在钱包页套餐卡片上。"><input id="p-sub" className="input" value={f.subtitle} onChange={(x) => set('subtitle', x.target.value)} /></Field>
        <Field label="价格（USD）" htmlFor="p-price" required error={e.price} hint="0–9999；后端固定以 USD 计价。">
          <input id="p-price" className="input" type="number" min={0} max={9999} step="0.01" inputMode="decimal" value={Number.isFinite(f.price_amount) ? f.price_amount : ''} onChange={(x) => set('price_amount', num(x.target.value))} aria-invalid={!!e.price} />
        </Field>
        <div className="form-grid">
          <Field label="有效期单位" htmlFor="p-unit"><select id="p-unit" className="select" value={f.duration_unit} onChange={(x) => set('duration_unit', x.target.value as PlanDurationUnit)}>{(Object.keys(UNIT_LABEL) as PlanDurationUnit[]).map((k) => <option key={k} value={k}>{k === 'custom' ? '自定义（秒）' : UNIT_LABEL[k]}</option>)}</select></Field>
          {f.duration_unit === 'custom'
            ? <Field label="自定义时长（秒）" htmlFor="p-cs" required error={e.dur} hint={secText(f.custom_seconds)}><input id="p-cs" className="input" type="number" min={1} step={1} value={f.custom_seconds || ''} onChange={(x) => set('custom_seconds', num(x.target.value))} aria-invalid={!!e.dur} /></Field>
            : <Field label="有效期数值" htmlFor="p-dv" required error={e.dur}><input id="p-dv" className="input" type="number" min={1} step={1} value={Number.isFinite(f.duration_value) ? f.duration_value : ''} onChange={(x) => set('duration_value', num(x.target.value))} aria-invalid={!!e.dur} /></Field>}
        </div>
        <div className="kbq-a-section stack">
          <h3>额度</h3>
          <Field label="套餐额度（USD）" htmlFor="p-amt" error={e.amount} hint={totalQuota ? `= ${totalQuota.toLocaleString()} quota（${QUOTA_PER_UNIT.toLocaleString()} quota = $1）` : '0 表示不限额度'}>
            <input id="p-amt" className="input" type="number" min={0} step="0.01" inputMode="decimal" value={usd} onChange={(x) => { setUsd(x.target.value); setDirty(true) }} aria-invalid={!!e.amount} />
          </Field>
          <div className="form-grid">
            <Field label="额度重置周期" htmlFor="p-reset"><select id="p-reset" className="select" value={f.quota_reset_period} onChange={(x) => set('quota_reset_period', x.target.value as PlanResetPeriod)}>{(Object.keys(RESET_LABEL) as PlanResetPeriod[]).map((k) => <option key={k} value={k}>{k === 'custom' ? '自定义（秒）' : RESET_LABEL[k]}</option>)}</select></Field>
            {f.quota_reset_period === 'custom' && <Field label="重置间隔（秒）" htmlFor="p-rs" required error={e.reset} hint={secText(f.quota_reset_custom_seconds)}><input id="p-rs" className="input" type="number" min={1} step={1} value={f.quota_reset_custom_seconds || ''} onChange={(x) => set('quota_reset_custom_seconds', num(x.target.value))} aria-invalid={!!e.reset} /></Field>}
          </div>
          <Switch checked={f.allow_wallet_overflow} onChange={(v) => set('allow_wallet_overflow', v)} label="套餐额度用尽后允许继续扣钱包余额" />
        </div>
        <div className="kbq-a-section stack">
          <h3>分组与限购</h3>
          <div className="form-grid">
            <Field label="购买后升级到分组" htmlFor="p-up" hint="留空不变更用户分组。"><select id="p-up" className="select" value={f.upgrade_group} onChange={(x) => set('upgrade_group', x.target.value)}><option value="">不变更</option>{groupOpts.map((g) => <option key={g} value={g}>{g}</option>)}</select></Field>
            <Field label="到期后降级到分组" htmlFor="p-down" hint="留空不变更。"><select id="p-down" className="select" value={f.downgrade_group} onChange={(x) => set('downgrade_group', x.target.value)}><option value="">不变更</option>{groupOpts.map((g) => <option key={g} value={g}>{g}</option>)}</select></Field>
          </div>
          <div className="form-grid">
            <Field label="每人限购" htmlFor="p-max" error={e.max} hint="0 表示不限。"><input id="p-max" className="input" type="number" min={0} step={1} value={Number.isFinite(f.max_purchase_per_user) ? f.max_purchase_per_user : ''} onChange={(x) => set('max_purchase_per_user', num(x.target.value))} aria-invalid={!!e.max} /></Field>
            <Field label="排序值" htmlFor="p-sort" hint="越大越靠前。"><input id="p-sort" className="input" type="number" step={1} value={Number.isFinite(f.sort_order) ? f.sort_order : ''} onChange={(x) => set('sort_order', num(x.target.value) || 0)} /></Field>
          </div>
        </div>
        <div className="kbq-a-section stack">
          <h3>支付</h3>
          <Switch checked={f.allow_balance_pay} onChange={(v) => set('allow_balance_pay', v)} label="允许使用钱包余额购买" />
          <Field label="Stripe Price ID" htmlFor="p-stripe" hint="形如 price_…，留空则不提供 Stripe 支付。"><input id="p-stripe" className="input mono" value={f.stripe_price_id} onChange={(x) => set('stripe_price_id', x.target.value.trim())} autoComplete="off" /></Field>
          <Field label="Creem Product ID" htmlFor="p-creem"><input id="p-creem" className="input mono" value={f.creem_product_id} onChange={(x) => set('creem_product_id', x.target.value.trim())} autoComplete="off" /></Field>
          <Field label="Waffo Pancake Product ID" htmlFor="p-waffo" hint="需先在系统设置中配置 Waffo Pancake。"><input id="p-waffo" className="input mono" value={f.waffo_pancake_product_id} onChange={(x) => set('waffo_pancake_product_id', x.target.value.trim())} autoComplete="off" /></Field>
          <p className="small muted">这里只填写支付平台中已创建产品的 ID，不涉及任何密钥。支付是否可用取决于系统设置中的支付网关配置。</p>
        </div>
        <Switch checked={f.enabled} onChange={(v) => set('enabled', v)} label="上架（对用户可见并可购买）" />
      </form>
    </Drawer>
  )
}

/* ================= 用户订阅 ================= */
function UserSubsPanel() {
  const { api, mode } = useAdmin()
  const demo = mode === 'demo'
  const q = useQueryState()
  const toast = useToast()
  const confirm = useConfirm()
  const page = Number(q.get('p', '1')) || 1, size = Number(q.get('size', '10')) || 10
  const uidRaw = q.get('uid'), kw = q.get('q'), planF = q.get('plan'), st = q.get('status')
  const uid = /^\d+$/.test(uidRaw) && Number(uidRaw) > 0 ? Number(uidRaw) : 0
  const plans = useLoad<SubscriptionPlan[]>(() => api.listPlans(), mode)
  const planTitle = (id: number) => plans.data?.find((p) => p.id === id)?.title ?? `#${id}`
  // 有用户 ID → 原版按用户查询接口（两种模式通用）；否则仅演示模式可看全局列表
  const list = useLoad<Paged<UserSubscription> | null>(async () => {
    if (uid) {
      const all = (await api.userSubscriptions(uid)).filter((s) => (!planF || String(s.plan_id) === planF) && (!st || s.status === st))
      return { items: all.slice((page - 1) * size, page * size), total: all.length, page, page_size: size }
    }
    if (!demo) return null
    return api.listUserSubscriptions({ page, pageSize: size, keyword: kw || undefined, plan_id: planF || undefined, status: st || undefined })
  }, JSON.stringify([mode, uid, page, size, kw, planF, st]))
  const [grant, setGrant] = useState(false)
  const closeGrant = useEvent(() => setGrant(false))
  const rows = list.data?.items ?? []
  const filtered = !!(uid || kw || planF || st)
  const needUid = !demo && !uid

  const cancel = async (s: UserSubscription) => {
    const who = s.username ? `${s.username}（#${s.user_id}）` : `#${s.user_id}`
    if (await confirm({ title: '作废订阅', danger: true, confirmText: '作废',
      body: `作废用户 ${who} 的「${s.plan_title ?? planTitle(s.plan_id)}」订阅后，剩余额度立即失效，不会自动退款。` })) {
      try {
        const note = await api.cancelUserSubscription(s.id)
        toast('订阅已作废' + (note ? `；${note}` : '') + (demo ? DEMO_TAG : '')); list.reload()
      } catch (e) { toast(errText(e), 'err') }
    }
  }

  return (
    <div className="card">
      <div className="toolbar" role="search">
        <input className="input" type="search" inputMode="numeric" placeholder="用户 ID" aria-label="按用户 ID 查询" defaultValue={uidRaw} key={uidRaw}
          onKeyDown={(e) => e.key === 'Enter' && q.set({ uid: (e.target as HTMLInputElement).value.trim() })}
          onBlur={(e) => e.target.value.trim() !== uidRaw && q.set({ uid: e.target.value.trim() })} />
        {demo && !uid && <input className="input" type="search" placeholder="用户名 / 套餐名" aria-label="搜索用户订阅" defaultValue={kw}
          onKeyDown={(e) => e.key === 'Enter' && q.set({ q: (e.target as HTMLInputElement).value.trim() })}
          onBlur={(e) => e.target.value.trim() !== kw && q.set({ q: e.target.value.trim() })} />}
        <select className="select" aria-label="套餐筛选" value={planF} onChange={(e) => q.set({ plan: e.target.value })}>
          <option value="">全部套餐</option>{(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <select className="select" aria-label="状态筛选" value={st} onChange={(e) => q.set({ status: e.target.value })}>
          <option value="">全部状态</option>{Object.entries(SUB_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {filtered && <button className="btn btn-sm btn-ghost" onClick={() => q.set({ uid: '', q: '', plan: '', status: '' })}>清除筛选</button>}
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost btn-icon" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
        <button className="btn btn-sm btn-primary" onClick={() => setGrant(true)}><Icon name="plus" />手动发放</button>
      </div>
      {needUid ? <Empty title="请输入用户 ID 查询">
        <p>原版后端只提供按用户查询订阅的接口（{LIVE_MISSING_MSG}全局订阅列表）。也可以在「用户管理」的行菜单中点「查看订阅」。</p>
      </Empty> :
      <DataTable label="用户订阅列表" rows={rows} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<Empty title={filtered ? '没有匹配的订阅' : '还没有用户订阅'}>{filtered ? <p>{uid ? `用户 #${uid} 没有符合条件的订阅。` : '调整或清除筛选条件后重试。'}</p> : <p>用户购买或管理员发放后会显示在这里。</p>}</Empty>}
        cols={[
          { key: 'user', title: '用户', mobile: 'title', render: (s) => <div><div className="kbq-a-name">{s.username ?? `用户 #${s.user_id}`}</div><div className="kbq-a-sub num">#{s.user_id} · 订阅 #{s.id}</div></div> },
          { key: 'plan', title: '套餐', render: (s) => s.plan_title ?? planTitle(s.plan_id) },
          { key: 'status', title: '状态', render: (s) => { const [l, c] = SUB_STATUS[s.status] ?? [s.status, '']; return <span className={`badge ${c}`}>{l}</span> } },
          { key: 'usage', title: '已用 / 总额度', render: (s) => {
            const pct = s.amount_total ? Math.min(100, Math.round((s.amount_used / s.amount_total) * 100)) : 0
            return <div className="kbq-a-usage"><span className="num small">{fmtQuota(s.amount_used)} / {s.amount_total ? fmtQuota(s.amount_total) : '不限'}</span>
              {s.amount_total > 0 && <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="额度使用率"><span style={{ width: `${pct}%` }} /></div>}</div>
          } },
          { key: 'period', title: '有效期', render: (s) => <span className="small">{dt(s.start_time)} → {dt(s.end_time)}</span> },
          { key: 'next', title: '下次重置', mobile: false, render: (s) => <span className="small">{dt(s.next_reset_time)}</span> },
          { key: 'source', title: '来源', mobile: false, render: (s) => (s.source ? SOURCE_LABEL[s.source] ?? s.source : '—') },
        ]}
        actions={(s) => <button className="btn btn-ghost btn-sm" disabled={s.status !== 'active'} onClick={() => cancel(s)}>作废</button>} />}
      {!needUid && <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(n) => q.set({ p: n }, false)} onSize={(s) => q.set({ size: s })} />}
      {grant && <GrantDialog plans={plans.data ?? []} demo={demo} defaultUid={uid} onClose={closeGrant}
        onDone={(id) => { setGrant(false); if (id !== uid) q.set({ uid: String(id) }); else list.reload() }} />}
    </div>
  )
}

function GrantDialog({ plans, demo, defaultUid, onClose, onDone }: { plans: SubscriptionPlan[]; demo: boolean; defaultUid: number; onClose: () => void; onDone: (uid: number) => void }) {
  const { api } = useAdmin()
  const toast = useToast()
  const [uid, setUid] = useState(defaultUid ? String(defaultUid) : '')
  const [pid, setPid] = useState(String(plans.find((p) => p.enabled)?.id ?? plans[0]?.id ?? ''))
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const plan = plans.find((p) => String(p.id) === pid)
  const submit = async () => {
    const er: Record<string, string> = {}
    const id = Number(uid)
    if (!(Number.isInteger(id) && id > 0)) er.uid = '请输入有效的用户 ID'
    if (!plan) er.pid = '请选择套餐'
    setE(er); if (Object.keys(er).length || !plan) return
    setBusy(true)
    try {
      const note = await api.grantSubscription({ user_id: id, plan_id: plan.id })
      toast(`已向用户 #${id} 发放「${plan.title}」` + (note ? `；${note}` : '') + (demo ? DEMO_TAG : ''))
      onDone(id)
    } catch (x) { toast(errText(x), 'err') } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="手动发放订阅"
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy || !plans.length} onClick={submit}>{busy ? '发放中…' : '发放'}</button></>}>
      <div className="stack">
        {!plans.length && <div className="alert alert-warn">还没有套餐，请先在「套餐」页创建。</div>}
        <Field label="用户 ID" htmlFor="g-uid" required error={e.uid} hint="可在用户管理页查看用户 ID。">
          <input id="g-uid" className="input" type="number" min={1} step={1} inputMode="numeric" value={uid} onChange={(x) => setUid(x.target.value)} aria-invalid={!!e.uid} data-autofocus />
        </Field>
        <Field label="套餐" htmlFor="g-plan" required error={e.pid}>
          <select id="g-plan" className="select" value={pid} onChange={(x) => setPid(x.target.value)}>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.title}{p.enabled ? '' : '（已下架）'}</option>)}
          </select>
        </Field>
        {plan && <dl className="kbq-a-preview">
          <dt>有效期</dt><dd>{durText(plan)}</dd>
          <dt>额度</dt><dd>{plan.total_amount ? fmtQuota(plan.total_amount) : '不限'} · {resetText(plan)}</dd>
          {plan.upgrade_group && <><dt>分组</dt><dd>发放后升级到 {plan.upgrade_group}</dd></>}
          <dt>价格</dt><dd>{price(plan)}（管理员发放不扣费）</dd>
        </dl>}
      </div>
    </Dialog>
  )
}
