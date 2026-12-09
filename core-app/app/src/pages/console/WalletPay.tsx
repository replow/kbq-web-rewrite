// Wallet payment flows (rc.52 features/wallet: constants.ts PAYMENT_TYPES,
// lib/payment.ts, hooks/use-payment|use-creem-payment|use-waffo-payment|
// use-waffo-pancake-payment, dialogs/payment-confirm|creem-confirm).
// Demo mode never starts a payment: every confirm button is refused locally
// with 「演示模式不发起支付」 and nothing is shown as paid.
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { Dialog } from '../../components/ui'

export const PAYMENT_TYPES = {
  ALIPAY: 'alipay', WECHAT: 'wxpay', STRIPE: 'stripe', CREEM: 'creem', WAFFO: 'waffo', WAFFO_PANCAKE: 'waffo_pancake',
} as const
export const DEMO_PAY_REFUSAL = '演示模式不发起支付：未连接任何支付网关，不会创建订单或扣款。'

export interface PayMethod { name: string; type: string; min_topup?: number; icon?: string }
export interface WaffoPayMethod { name: string; icon?: string; payMethodType?: string; payMethodName?: string }
export interface CreemProduct { name: string; productId: string; price: number; quota: number; currency: 'USD' | 'EUR' }
export interface TopupInfo {
  enable_online_topup: boolean; enable_stripe_topup: boolean; pay_methods: PayMethod[]; min_topup: number; stripe_min_topup?: number
  amount_options: number[]; discount: Record<string, number>; topup_link?: string
  enable_creem_topup?: boolean; creem_products?: CreemProduct[]
  enable_waffo_topup?: boolean; waffo_pay_methods?: WaffoPayMethod[]; waffo_min_topup?: number
  enable_waffo_pancake_topup?: boolean; waffo_pancake_min_topup?: number; enable_redemption?: boolean
}

const TYPE_LABEL: Record<string, string> = { alipay: '支付宝', wxpay: '微信支付', stripe: 'Stripe', creem: 'Creem', waffo: 'Waffo', waffo_pancake: 'Waffo Pancake' }
export const payLabel = (m?: PayMethod) => (m ? m.name || TYPE_LABEL[m.type] || m.type : '')

/** Methods offered in the recharge form: pay_methods plus gateway flags not already listed (原站 getDefaultPaymentType order). */
export function listMethods(info: TopupInfo): PayMethod[] {
  const list = (info.pay_methods ?? []).filter((m) => m?.type && m.type !== PAYMENT_TYPES.CREEM)
  const have = new Set(list.map((m) => m.type))
  if (info.enable_stripe_topup && !have.has('stripe')) list.push({ name: 'Stripe', type: 'stripe', min_topup: info.stripe_min_topup })
  if (info.enable_waffo_topup && !have.has('waffo')) list.push({ name: 'Waffo', type: 'waffo', min_topup: info.waffo_min_topup })
  if (info.enable_waffo_pancake_topup && !have.has('waffo_pancake')) list.push({ name: 'Waffo Pancake', type: 'waffo_pancake', min_topup: info.waffo_pancake_min_topup })
  return list
}

export function methodMin(info: TopupInfo, m?: PayMethod): number {
  if (m?.min_topup) return m.min_topup
  switch (m?.type) {
    case 'stripe': return info.stripe_min_topup || 1
    case 'waffo': return info.waffo_min_topup || 1
    case 'waffo_pancake': return info.waffo_pancake_min_topup || 1
    default: return info.min_topup || 1
  }
}

/** 原站 isApiSuccess: payment endpoints answer { message: 'success', data }. */
const paid = (r: any) => r?.success === true || r?.message === 'success'
const payErr = (r: any) => (typeof r?.data === 'string' && r.data.trim() ? r.data : r?.message && r.message !== 'success' && r.message !== 'error' ? r.message : '支付请求失败')
function safeUrl(u: unknown): string | null {
  if (typeof u !== 'string' || !u.trim()) return null
  try { const x = new URL(u, location.origin); return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null } catch { return null }
}
const isSafari = () => /^((?!chrome|android).)*safari/i.test(navigator.userAgent)

/** epay: POST a hidden form to the gateway URL with the signed params (原站 submitPaymentForm). */
export function submitPaymentForm(url: string, params: Record<string, unknown>) {
  const form = document.createElement('form')
  form.action = url; form.method = 'POST'
  if (!isSafari()) form.target = '_blank'
  for (const [k, v] of Object.entries(params ?? {})) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = String(v); form.appendChild(i) }
  document.body.appendChild(form); form.submit(); document.body.removeChild(form)
}

export type PayOutcome = { ok: true; note: string } | { ok: false; error: string }

/** Amount endpoint per gateway (原站 requestPaymentAmount). Returns null when the server cannot price it. */
export async function calcPayAmount(type: string, amount: number): Promise<number | null> {
  if (isDemo()) return null
  const path = type === 'stripe' ? '/api/user/stripe/amount' : type === 'waffo' ? '/api/user/waffo/amount' : type === 'waffo_pancake' ? '/api/user/waffo-pancake/amount' : '/api/user/amount'
  try { const r: any = await api('POST', path, { amount }); if (!paid(r) || !r.data) return null; const n = Number.parseFloat(r.data); return Number.isFinite(n) ? n : null } catch { return null }
}

/** Dispatch one top-up by gateway type. Navigation happens only on a backend-provided http(s) URL. */
export async function startTopup(type: string, amount: number, waffoIndex: number | null): Promise<PayOutcome> {
  if (isDemo()) return { ok: false, error: DEMO_PAY_REFUSAL }
  const amt = Math.floor(amount)
  try {
    if (type === 'stripe') {
      const r: any = await api('POST', '/api/user/stripe/pay', { amount: amt, payment_method: 'stripe' })
      const u = safeUrl(r?.data?.pay_link)
      if (paid(r) && u) { window.open(u, '_blank', 'noopener'); return { ok: true, note: '已在新窗口打开 Stripe 支付页，到账以账单记录为准。' } }
      return { ok: false, error: payErr(r) }
    }
    if (type === 'waffo') {
      if (waffoIndex === null) return { ok: false, error: '请选择 Waffo 支付方式' }
      const r: any = await api('POST', '/api/user/waffo/pay', { amount: amt, pay_method_index: waffoIndex })
      const u = safeUrl(r?.data?.payment_url)
      if (paid(r) && u) { window.open(u, '_blank', 'noopener'); return { ok: true, note: '已在新窗口打开 Waffo 支付页，到账以账单记录为准。' } }
      return { ok: false, error: payErr(r) }
    }
    if (type === 'waffo_pancake') {
      const r: any = await api('POST', '/api/user/waffo-pancake/pay', { amount: amt })
      if (paid(r) && r?.data?.checkout_url) {
        const u = safeUrl(r.data.checkout_url)
        if (!u) return { ok: false, error: '支付跳转地址无效' }
        location.href = u
        return { ok: true, note: '正在跳转到 Waffo Pancake 收银台…' }
      }
      return { ok: false, error: payErr(r) }
    }
    const r: any = await api('POST', '/api/user/pay', { amount: amt, payment_method: type })
    const u = safeUrl(r?.url ?? r?.data?.url)
    if (paid(r) && u && r.data && typeof r.data === 'object') { submitPaymentForm(u, r.data); return { ok: true, note: '已提交到支付网关，请在新窗口完成付款，到账以账单记录为准。' } }
    return { ok: false, error: payErr(r) }
  } catch (e: any) { return { ok: false, error: e?.message || '支付请求失败' } }
}

export async function startCreem(productId: string): Promise<PayOutcome> {
  if (isDemo()) return { ok: false, error: DEMO_PAY_REFUSAL }
  try {
    const r: any = await api('POST', '/api/user/creem/pay', { product_id: productId, payment_method: 'creem' })
    const u = safeUrl(r?.data?.checkout_url)
    if (paid(r) && u) { window.open(u, '_blank', 'noopener'); return { ok: true, note: '已在新窗口打开 Creem 收银台，到账以账单记录为准。' } }
    return { ok: false, error: payErr(r) }
  } catch (e: any) { return { ok: false, error: e?.message || '支付请求失败' } }
}

export const fmtMoney = (v: number, cur = 'USD') => `${cur === 'EUR' ? '€' : cur === 'CNY' ? '¥' : '$'}${(Number(v) || 0).toFixed(2)}`

/* ---------------- dialogs ---------------- */

function Outcome({ err, note }: { err: string; note: string }) {
  if (err) return <div className="alert alert-danger" role="alert">{err}</div>
  if (note) return <div className="alert alert-info" role="status">{note}</div>
  return null
}

export function PaymentConfirmDialog({ open, onClose, info, method, amount, waffoIndex }: { open: boolean; onClose: () => void; info: TopupInfo; method?: PayMethod; amount: number; waffoIndex: number | null }) {
  const [pay, setPay] = useState<number | null>(null)
  const [calc, setCalc] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const discount = Number(info.discount?.[String(amount)] ?? 1) || 1
  useEffect(() => {
    if (!open || !method) return
    setErr(''); setNote(''); setPay(null); setCalc(true)
    let live = true
    calcPayAmount(method.type, amount).then((v) => { if (live) { setPay(v); setCalc(false) } })
    return () => { live = false }
  }, [open, method, amount])
  const confirm = async () => {
    if (!method) return
    setBusy(true); setErr(''); setNote('')
    const r = await startTopup(method.type, amount, waffoIndex)
    setBusy(false)
    r.ok ? setNote(r.note) : setErr(r.error)
  }
  const waffo = method?.type === 'waffo' && waffoIndex !== null ? info.waffo_pay_methods?.[waffoIndex] : undefined
  const hasDiscount = discount > 0 && discount < 1
  return (
    <Dialog open={open} onClose={onClose} title="确认支付"
      footer={<><button className="btn" onClick={onClose} disabled={busy}>{note ? '关闭' : '取消'}</button>{!note && <button className="btn btn-primary" onClick={confirm} disabled={busy || !method}>{busy ? '正在发起…' : '确认支付'}</button>}</>}>
      <div className="stack">
        <dl className="kv-list">
          <dt>充值额度</dt><dd>{fmtMoney(amount)}</dd>
          <dt>实付金额</dt><dd aria-live="polite">{calc ? '计算中…' : pay !== null ? <b>{fmtMoney(pay)}</b> : isDemo() ? <>预估 {fmtMoney(amount * discount)}（演示模式不请求服务端计价）</> : '服务端未返回实付金额'}</dd>
          {hasDiscount && <><dt>折扣</dt><dd>{(discount * 10).toFixed(1).replace(/\.0$/, '')} 折</dd></>}
          <dt>支付方式</dt><dd>{payLabel(method)}{waffo ? ` · ${waffo.name}` : ''}</dd>
        </dl>
        <p className="xs muted">{method?.type === 'waffo_pancake' ? '确认后将在当前页跳转到收银台。' : method?.type === 'stripe' || method?.type === 'waffo' ? '确认后将在新窗口打开支付页。' : '确认后将以表单提交到支付网关（新窗口）。'}支付结果以到账为准。</p>
        <Outcome err={err} note={note} />
      </div>
    </Dialog>
  )
}

export function CreemConfirmDialog({ product, onClose }: { product: CreemProduct | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { setErr(''); setNote('') }, [product])
  const confirm = async () => {
    if (!product) return
    setBusy(true); setErr(''); setNote('')
    const r = await startCreem(product.productId)
    setBusy(false)
    r.ok ? setNote(r.note) : setErr(r.error)
  }
  return (
    <Dialog open={!!product} onClose={onClose} title="确认 Creem 购买"
      footer={<><button className="btn" onClick={onClose} disabled={busy}>{note ? '关闭' : '取消'}</button>{!note && <button className="btn btn-primary" onClick={confirm} disabled={busy}>{busy ? '正在发起…' : '确认支付'}</button>}</>}>
      {product && <div className="stack">
        <p className="small text-2">请核对购买信息后再继续。</p>
        <dl className="kv-list"><dt>商品</dt><dd>{product.name}</dd><dt>价格</dt><dd><b>{fmtMoney(product.price, product.currency)}</b></dd><dt>到账额度</dt><dd>{Number(product.quota).toLocaleString()}</dd></dl>
        <Outcome err={err} note={note} />
      </div>}
    </Dialog>
  )
}
