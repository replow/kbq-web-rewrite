// Subscription plans card + purchase dialog (rc.52 features/wallet/components/
// subscription-plans-card.tsx, features/subscriptions/components/dialogs/
// subscription-purchase-dialog.tsx, features/subscriptions/api.ts).
// Payment options per plan: Stripe (stripe_price_id), Creem (creem_product_id),
// Waffo Pancake (waffo_pancake_product_id), epay (pay_methods minus stripe/creem),
// wallet balance (allow_balance_pay !== false). Demo refuses every option.
import { useEffect, useState } from 'react'
import { useApi } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { dt, fmtQuota, QUOTA_PER_UNIT } from '../../lib/format'
import { reloadUser, useSession } from '../../lib/session'
import { Dialog, Empty, ErrorState, Loading, useToast } from '../../components/ui'
import { DEMO_PAY_REFUSAL, fmtMoney, submitPaymentForm, type TopupInfo } from './WalletPay'

interface Plan {
  id: number; title: string; subtitle?: string; price_amount: number; currency?: string; duration_unit: string; duration_value: number; custom_seconds?: number
  quota_reset_period?: string; enabled: boolean; allow_balance_pay?: boolean; max_purchase_per_user: number; total_amount: number; upgrade_group?: string
  stripe_price_id?: string; creem_product_id?: string; waffo_pancake_product_id?: string
}
interface UserSub { id: number; plan_id: number; status: string; start_time: number; end_time: number; amount_total: number; amount_used: number; next_reset_time?: number }
interface SelfSubs { billing_preference: string; subscriptions: { subscription: UserSub }[]; all_subscriptions: { subscription: UserSub }[] }

const UNIT: Record<string, string> = { year: '年', month: '个月', day: '天', hour: '小时' }
const RESET: Record<string, string> = { daily: '每日重置', weekly: '每周重置', monthly: '每月重置', month: '每月重置', custom: '自定义周期重置' }
const PREF: [string, string][] = [['subscription_first', '优先使用订阅'], ['wallet_first', '优先使用余额'], ['subscription_only', '仅使用订阅'], ['wallet_only', '仅使用余额']]
const duration = (p: Plan) => p.duration_unit === 'custom' ? `${Math.round((p.custom_seconds ?? 0) / 3600)} 小时` : `${p.duration_value} ${UNIT[p.duration_unit] ?? p.duration_unit}`
/** /api/subscription/plans returns PlanRecord[] ({ plan }); demo returns bare plans. Accept both. */
const unwrapPlan = (r: any): Plan => (r?.plan ?? r)

export function SubscriptionPlansCard({ info }: { info: TopupInfo | null }) {
  const toast = useToast()
  const plans = useApi<any[]>('/api/subscription/plans')
  const self = useApi<SelfSubs>('/api/subscription/self')
  const [buy, setBuy] = useState<Plan | null>(null)
  const list = (plans.data ?? []).map(unwrapPlan).filter((p) => p && p.enabled !== false)
  const active = self.data?.subscriptions ?? []
  const all = self.data?.all_subscriptions ?? []
  const counts = new Map<number, number>()
  all.forEach((s) => counts.set(s.subscription.plan_id, (counts.get(s.subscription.plan_id) ?? 0) + 1))
  const titleOf = (id: number) => list.find((p) => p.id === id)?.title ?? `套餐 #${id}`
  const [pref, setPref] = useState('subscription_first')
  useEffect(() => { if (self.data?.billing_preference) setPref(self.data.billing_preference) }, [self.data?.billing_preference])
  const changePref = async (v: string) => {
    const prev = pref; setPref(v)
    const r = await api('PUT', '/api/subscription/self/preference', { billing_preference: v })
    if (r.success) toast(isDemo() ? '已更新（演示）' : '已更新'); else { setPref(prev); toast(r.message || '更新失败', 'err') }
  }
  return (
    <section className="card" style={{ gridColumn: '1 / -1' }}>
      <div className="card-head"><h2>订阅套餐</h2><span className="spacer" /><button className="btn btn-sm btn-ghost" onClick={self.reload}>刷新</button></div>
      <div className="card-body stack">
        {!self.error && self.data && <div className="stack-sm">
          <div className="row-wrap"><b className="small">我的订阅</b><span className={`badge ${active.length ? 'badge-ok' : ''}`}>{active.length ? `${active.length} 个生效中` : '无生效订阅'}</span><span className="spacer" />
            <label className="small text-2" htmlFor="bill-pref">扣费偏好</label>
            <select id="bill-pref" className="select" style={{ width: 'auto' }} value={pref} disabled={!active.length} onChange={(e) => changePref(e.target.value)}>{PREF.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          {active.map(({ subscription: s }) => {
            const pct = s.amount_total > 0 ? Math.min(100, Math.round((s.amount_used / s.amount_total) * 100)) : 0
            return <div key={s.id} className="stack-sm" style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 10 }}>
              <div className="row-wrap"><b>{titleOf(s.plan_id)}</b><span className="xs muted">到期 {dt(s.end_time)}（剩 {Math.max(0, Math.ceil((s.end_time - Date.now() / 1000) / 86400))} 天）</span></div>
              <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="订阅额度使用"><span style={{ width: `${pct}%` }} /></div>
              <div className="xs muted">已用 {fmtQuota(s.amount_used)} / {s.amount_total > 0 ? fmtQuota(s.amount_total) : '不限'}{s.next_reset_time ? ` · 下次重置 ${dt(s.next_reset_time)}` : ''}</div>
            </div>
          })}
        </div>}
        {plans.loading ? <Loading rows={3} /> : plans.error ? <ErrorState message={plans.error} onRetry={plans.reload} /> : !list.length ? <Empty title="暂无可购买套餐" /> :
          <div className="grid-2">{list.map((p) => {
            const bought = counts.get(p.id) ?? 0
            const limited = p.max_purchase_per_user > 0 && bought >= p.max_purchase_per_user
            return <div key={p.id} className="stack-sm" style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 12 }}>
              <div className="row-wrap"><b>{p.title}</b><span className="spacer" /><b>{fmtMoney(p.price_amount, p.currency)}</b></div>
              {p.subtitle && <div className="xs muted">{p.subtitle}</div>}
              <ul className="xs text-2" style={{ margin: 0, paddingLeft: 18 }}>
                <li>有效期 {duration(p)}</li>
                <li>总额度 {p.total_amount > 0 ? fmtQuota(p.total_amount) : '不限'}{p.quota_reset_period && RESET[p.quota_reset_period] ? ` · ${RESET[p.quota_reset_period]}` : ''}</li>
                {p.upgrade_group && <li>升级分组 {p.upgrade_group}</li>}
                {p.max_purchase_per_user > 0 && <li>每人限购 {p.max_purchase_per_user}（已购 {bought}）</li>}
              </ul>
              <button className="btn btn-sm" disabled={limited} onClick={() => setBuy(p)}>{limited ? '已达限购' : '购买'}</button>
            </div>
          })}</div>}
      </div>
      <PurchaseDialog plan={buy} info={info} bought={buy ? counts.get(buy.id) ?? 0 : 0} onClose={() => setBuy(null)} onDone={() => { self.reload(); reloadUser() }} />
    </section>
  )
}

type Way = 'stripe' | 'creem' | 'waffo_pancake' | 'epay' | 'balance'

function PurchaseDialog({ plan, info, bought, onClose, onDone }: { plan: Plan | null; info: TopupInfo | null; bought: number; onClose: () => void; onDone: () => void }) {
  const { user, status } = useSession()
  const [way, setWay] = useState<Way | ''>('')
  const [epay, setEpay] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const epayMethods = (info?.pay_methods ?? []).filter((m) => m?.type && m.type !== 'stripe' && m.type !== 'creem')
  const ways: { v: Way; label: string }[] = []
  if (plan) {
    if (info?.enable_stripe_topup && plan.stripe_price_id) ways.push({ v: 'stripe', label: 'Stripe' })
    if (info?.enable_creem_topup && plan.creem_product_id) ways.push({ v: 'creem', label: 'Creem' })
    if (info?.enable_waffo_pancake_topup && plan.waffo_pancake_product_id) ways.push({ v: 'waffo_pancake', label: 'Waffo Pancake' })
    if (info?.enable_online_topup && epayMethods.length) ways.push({ v: 'epay', label: '在线支付（易支付）' })
    if (plan.allow_balance_pay !== false) ways.push({ v: 'balance', label: '余额支付' })
  }
  const waysKey = ways.map((w) => w.v).join(',')
  useEffect(() => { setErr(''); setNote(''); setWay(ways[0]?.v ?? ''); setEpay(epayMethods[0]?.type ?? '') }, [plan?.id, waysKey]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!plan) return null
  const perUnit = Number(status.quota_per_unit) > 0 ? Number(status.quota_per_unit) : QUOTA_PER_UNIT
  const cost = Math.max(0, Math.ceil(Number(plan.price_amount || 0) * perUnit))
  const balance = Math.max(0, Number(user?.quota ?? 0))
  const limitReached = plan.max_purchase_per_user > 0 && bought >= plan.max_purchase_per_user

  const go = async () => {
    setErr(''); setNote('')
    if (!way) return
    if (limitReached) { setErr('已达到该套餐的购买上限'); return }
    if (way === 'balance' && balance < cost) { setErr(`余额不足：需要 ${fmtQuota(cost)}，当前 ${fmtQuota(balance)}`); return }
    if (way === 'epay' && !epay) { setErr('请选择支付方式'); return }
    if (isDemo()) { setErr(DEMO_PAY_REFUSAL); return }
    setBusy(true)
    try {
      const path = way === 'waffo_pancake' ? '/api/subscription/waffo-pancake/pay' : `/api/subscription/${way}/pay`
      const r: any = await api('POST', path, way === 'epay' ? { plan_id: plan.id, payment_method: epay } : { plan_id: plan.id })
      const okMsg = r?.message === 'success'
      const safe = (u: unknown) => { try { const x = new URL(String(u), location.origin); return /^https?:$/.test(x.protocol) ? x.toString() : null } catch { return null } }
      if (way === 'balance') {
        if (r.success) { setNote('已使用余额购买订阅。'); onDone() } else setErr(r.message || '购买失败')
      } else if (way === 'stripe' && okMsg && safe(r.data?.pay_link)) { window.open(safe(r.data.pay_link)!, '_blank', 'noopener'); setNote('已在新窗口打开支付页，订阅在支付完成后生效。') }
      else if (way === 'creem' && okMsg && safe(r.data?.checkout_url)) { window.open(safe(r.data.checkout_url)!, '_blank', 'noopener'); setNote('已在新窗口打开支付页，订阅在支付完成后生效。') }
      else if (way === 'waffo_pancake' && okMsg && safe(r.data?.checkout_url)) { setNote('正在跳转到收银台…'); location.href = safe(r.data.checkout_url)! }
      else if (way === 'epay' && okMsg && safe(r.url) && r.data && typeof r.data === 'object') { submitPaymentForm(safe(r.url)!, r.data); setNote('已提交到支付网关，订阅在支付完成后生效。') }
      else setErr((typeof r?.data === 'string' && r.data) || (r?.message && r.message !== 'success' ? r.message : '') || '支付请求失败')
    } catch (e: any) { setErr(e?.message || '支付请求失败') } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="购买订阅"
      footer={<><button className="btn" onClick={onClose} disabled={busy}>{note ? '关闭' : '取消'}</button>{!note && <button className="btn btn-primary" onClick={go} disabled={busy || !way || limitReached}>{busy ? '处理中…' : way === 'balance' ? `使用余额支付 ${fmtQuota(cost)}` : `支付 ${fmtMoney(plan.price_amount, plan.currency)}`}</button>}</>}>
      <div className="stack">
        <dl className="kv-list">
          <dt>套餐</dt><dd>{plan.title}</dd><dt>有效期</dt><dd>{duration(plan)}</dd>
          {plan.quota_reset_period && RESET[plan.quota_reset_period] && <><dt>重置</dt><dd>{RESET[plan.quota_reset_period]}</dd></>}
          <dt>总额度</dt><dd>{plan.total_amount > 0 ? fmtQuota(plan.total_amount) : '不限'}</dd>
          <dt>价格</dt><dd><b>{fmtMoney(plan.price_amount, plan.currency)}</b></dd>
        </dl>
        {limitReached && <div className="alert alert-warn">已达到每人限购 {plan.max_purchase_per_user} 次。</div>}
        {!ways.length ? <div className="alert alert-warn">管理员未为该套餐配置任何支付方式。</div> :
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="label" style={{ marginBottom: 8 }}>支付方式</legend>
            <div className="stack-sm">{ways.map((w) => <label key={w.v} className="check"><input type="radio" name="sub-way" checked={way === w.v} onChange={() => setWay(w.v)} />{w.label}{w.v === 'balance' && <span className="xs muted">（需 {fmtQuota(cost)}，当前余额 {fmtQuota(balance)}{balance < cost ? '，余额不足' : ''}）</span>}</label>)}</div></fieldset>}
        {way === 'epay' && <div className="field"><label className="label" htmlFor="sub-epay">在线支付渠道</label><select id="sub-epay" className="select" value={epay} onChange={(e) => setEpay(e.target.value)}>{epayMethods.map((m) => <option key={m.type} value={m.type}>{m.name || m.type}</option>)}</select></div>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
        {note && <div className="alert alert-info" role="status">{note}</div>}
      </div>
    </Dialog>
  )
}
