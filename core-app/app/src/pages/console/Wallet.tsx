import { useEffect, useState } from 'react'
import { useApi, useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { reloadUser, useSession } from '../../lib/session'
import { dt, fmtQuota, QUOTA_PER_UNIT } from '../../lib/format'
import { isDemo } from '../../lib/mode'
import { CopyButton, DataTable, Dialog, ErrorState, Empty, Field, Loading, PageHead, useToast } from '../../components/ui'
import { CreemConfirmDialog, fmtMoney, listMethods, methodMin, payLabel, PaymentConfirmDialog, type CreemProduct, type TopupInfo } from './WalletPay'
import { SubscriptionPlansCard } from './WalletSubs'

export default function Wallet() {
  useTitle('钱包')
  const { user, status } = useSession()
  const toast = useToast()
  const info = useApi<TopupInfo>('/api/user/topup/info')
  const aff = useApi<string>('/api/user/aff')
  const [amount, setAmount] = useState<number>(10)
  const [method, setMethod] = useState('')
  const [waffoIdx, setWaffoIdx] = useState<number | null>(null)
  const [amtErr, setAmtErr] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [creem, setCreem] = useState<CreemProduct | null>(null)
  const [code, setCode] = useState('')
  const [codeErr, setCodeErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)

  const d = info.data
  const methods = d ? listMethods(d) : []
  const current = methods.find((m) => m.type === method)
  const min = d ? methodMin(d, current) : 1
  const creemProducts = d?.enable_creem_topup ? d.creem_products ?? [] : []
  const payEnabled = methods.length > 0
  useEffect(() => { if (methods.length && !methods.some((m) => m.type === method)) setMethod(methods[0].type) }, [methods.map((m) => m.type).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d && !d.amount_options?.includes(amount) && d.amount_options?.length) setAmount(Math.max(d.amount_options[0], min)) }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setWaffoIdx(method === 'waffo' && d?.waffo_pay_methods?.length ? 0 : null) }, [method, d])

  const redeem = async () => {
    if (!code.trim()) { setCodeErr('请输入兑换码'); return }
    setCodeErr(''); setBusy(true)
    const r = await api('POST', '/api/user/topup', { key: code.trim() })
    setBusy(false)
    if (r.success) { toast(r.message || `兑换成功：+${fmtQuota(r.data)}`); setCode(''); reloadUser() } else setCodeErr(r.message || '兑换失败')
  }
  const openConfirm = () => {
    if (!current) { setAmtErr('请选择支付方式'); return }
    if (!Number.isFinite(amount) || amount < min) { setAmtErr(`${payLabel(current)} 最低充值 ${min}`); return }
    if (current.type === 'waffo' && waffoIdx === null) { setAmtErr('请选择 Waffo 支付方式'); return }
    setAmtErr(''); setConfirmOpen(true)
  }
  const affLink = `${location.origin}/sign-up?aff=${aff.data ?? ''}`
  const affQuota = Number((user as any)?.aff_quota ?? 0)
  const redemptionOn = d?.enable_redemption !== false
  return (
    <>
      <PageHead title="钱包" desc="余额、充值、兑换与邀请奖励" actions={<button className="btn" onClick={() => setHistory(true)}>账单记录</button>} />
      <div className="stack">
        <div className="grid-stats">
          <div className="stat"><div className="k">当前余额</div><div className="v">{fmtQuota(user!.quota)}</div></div>
          <div className="stat"><div className="k">历史消耗</div><div className="v">{fmtQuota(user!.used_quota)}</div></div>
          <div className="stat"><div className="k">请求次数</div><div className="v">{user!.request_count ?? 0}</div></div>
        </div>
        {isDemo() && <div className="alert" role="note">演示模式：支付方式按真实配置形态展示，但所有支付都会被拒绝，不创建订单、不扣款。</div>}
        <div className="grid-2">
          <section className="card"><div className="card-head"><h2>在线充值</h2></div><div className="card-body stack">
            {info.loading ? <Loading /> : info.error ? <ErrorState message={info.error} onRetry={info.reload} /> : !payEnabled ? (
              <div className="alert" role="status"><div><strong>在线支付未开启。</strong>管理员尚未配置支付网关。{(d?.topup_link || status.top_up_link) && <> 可前往 <a href={d?.topup_link || status.top_up_link} target="_blank" rel="noreferrer">购买兑换码</a>。</>}</div></div>
            ) : <>
              <div className="field"><span className="label" id="amt-l">充值额度（USD）</span>
                <div className="row-wrap" role="group" aria-labelledby="amt-l">{(d!.amount_options ?? []).map((a) => { const disc = Number(d!.discount?.[String(a)] ?? 1); return <button key={a} type="button" className="chip" aria-pressed={amount === a} onClick={() => setAmount(a)}>${a}{disc > 0 && disc < 1 ? ` · ${(disc * 10).toFixed(1).replace(/\.0$/, '')}折` : ''}</button> })}</div>
                <input className="input" type="number" min={min} step={1} aria-label="自定义金额" aria-invalid={!!amtErr} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
                <span className="xs muted">当前方式最低 {min}</span>
              </div>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="label" style={{ marginBottom: 8 }}>支付方式</legend>
                <div className="row-wrap">{methods.map((m) => <button key={m.type} type="button" className="chip" aria-pressed={method === m.type} onClick={() => setMethod(m.type)}>{payLabel(m)}</button>)}</div></fieldset>
              {method === 'waffo' && (d!.waffo_pay_methods?.length ? <Field label="Waffo 支付方式" htmlFor="waffo-m"><select id="waffo-m" className="select" value={waffoIdx ?? ''} onChange={(e) => setWaffoIdx(Number(e.target.value))}>{d!.waffo_pay_methods!.map((w, i) => <option key={i} value={i}>{w.name}</option>)}</select></Field> : <p className="xs muted">管理员未配置 Waffo 子支付方式，将使用默认收银台。</p>)}
              {amtErr && <div className="err" role="alert">{amtErr}</div>}
              <button className="btn btn-primary" onClick={openConfirm}>充值 ${amount}</button>
            </>}
            {creemProducts.length > 0 && <div className="stack-sm"><b className="small">Creem 商品</b>
              <div className="grid-2">{creemProducts.map((p) => <button key={p.productId} type="button" className="btn" style={{ height: 'auto', flexDirection: 'column', alignItems: 'flex-start', padding: 10 }} onClick={() => setCreem(p)}><span>{p.name}</span><span className="small"><b>{fmtMoney(p.price, p.currency)}</b> · 额度 {Number(p.quota).toLocaleString()}</span></button>)}</div></div>}
          </div></section>
          <section className="card"><div className="card-head"><h2>兑换码</h2></div><div className="card-body stack">
            {!redemptionOn ? <p className="small muted">管理员已关闭兑换码充值。</p> : <>
              <Field label="兑换码" htmlFor="rc" error={codeErr} hint={isDemo() ? '演示可用：KBQ-A1B2C3-DEMO' : undefined}><input id="rc" className="input mono" value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={!!codeErr} onKeyDown={(e) => e.key === 'Enter' && redeem()} /></Field>
              <button className="btn" disabled={busy} onClick={redeem}>{busy ? '兑换中…' : '兑换'}</button>
            </>}
          </div></section>
          <section className="card"><div className="card-head"><h2>邀请奖励</h2></div><div className="card-body stack-sm">
            <p className="small text-2">好友通过你的链接注册并充值后，你将获得奖励额度。奖励需划转到余额后才能使用。</p>
            <dl className="kv-list"><dt>待划转</dt><dd>{fmtQuota(affQuota)}</dd><dt>累计获得</dt><dd>{fmtQuota(Number((user as any)?.aff_history_quota ?? 0))}</dd><dt>邀请人数</dt><dd>{Number((user as any)?.aff_count ?? 0)}</dd></dl>
            <div className="input-group"><input className="input mono small" readOnly value={affLink} aria-label="邀请链接" /><CopyButton text={affLink} small={false} /></div>
            <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setTransferOpen(true)}>划转到余额</button>
          </div></section>
          <SubscriptionPlansCard info={d ?? null} />
        </div>
      </div>
      {d && <PaymentConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} info={d} method={current} amount={amount} waffoIndex={waffoIdx} />}
      <CreemConfirmDialog product={creem} onClose={() => setCreem(null)} />
      <TransferDialog open={transferOpen} onClose={() => setTransferOpen(false)} available={affQuota} />
      <BillingHistory open={history} onClose={() => setHistory(false)} />
    </>
  )
}

/** 邀请奖励 → 余额（rc.52 transfer-dialog.tsx：POST /api/user/aff_transfer { quota }，最少 1 个单位额度）。 */
function TransferDialog({ open, onClose, available }: { open: boolean; onClose: () => void; available: number }) {
  const { status } = useSession()
  const toast = useToast()
  const perUnit = Number(status.quota_per_unit) > 0 ? Number(status.quota_per_unit) : QUOTA_PER_UNIT
  const minQuota = Math.ceil(perUnit)
  const [usd, setUsd] = useState(1)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setUsd(minQuota / perUnit); setErr('') } }, [open, minQuota, perUnit])
  const quota = Math.round(usd * perUnit)
  const can = Number.isFinite(usd) && quota >= minQuota && quota <= available
  const submit = async () => {
    if (!can) { setErr(available < minQuota ? `可划转额度不足，最少 ${fmtQuota(minQuota)}` : `请输入 ${fmtQuota(minQuota)} 到 ${fmtQuota(available)} 之间的额度`); return }
    setBusy(true)
    const r = await api('POST', '/api/user/aff_transfer', { quota })
    setBusy(false)
    if (r.success) { toast(r.message || '已划转到余额'); reloadUser(); onClose() } else setErr(r.message || '划转失败')
  }
  return (
    <Dialog open={open} onClose={onClose} title="划转邀请奖励" footer={<><button className="btn" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? '划转中…' : '划转'}</button></>}>
      <div className="stack">
        <p className="small text-2">将邀请奖励划转到账户余额。</p>
        <dl className="kv-list"><dt>可划转</dt><dd><b>{fmtQuota(available)}</b></dd></dl>
        <Field label="划转额度（USD）" htmlFor="tf-amt" error={err} hint={`最少 ${fmtQuota(minQuota)}`}><input id="tf-amt" className="input mono" type="number" min={minQuota / perUnit} max={available / perUnit} step={minQuota / perUnit} value={usd} onChange={(e) => setUsd(Number(e.target.value))} aria-invalid={!!err} data-autofocus /></Field>
      </div>
    </Dialog>
  )
}

const TOPUP_STATUS: Record<string, string> = { success: '成功', pending: '待支付', expired: '已过期' }
function BillingHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [p, setP] = useState(1)
  const [kw, setKw] = useState('')
  const [q, setQ] = useState('')
  const list = useApi<{ items: any[]; total: number }>(open ? '/api/user/topup/self' : null, { p, page_size: 20, keyword: q })
  const total = list.data?.total ?? 0
  return (
    <Dialog open={open} onClose={onClose} title="账单记录" wide>
      <div className="stack">
        <form className="row-wrap" onSubmit={(e) => { e.preventDefault(); setP(1); setQ(kw.trim()) }}><input className="input" style={{ maxWidth: 260 }} placeholder="订单号" aria-label="按订单号搜索" value={kw} onChange={(e) => setKw(e.target.value)} /><button className="btn">搜索</button></form>
        <DataTable label="充值记录" rows={list.data?.items ?? []} loading={list.loading} error={list.error} onRetry={list.reload} empty={<Empty title="暂无充值记录" />}
          cols={[{ key: 't', title: '时间', render: (r) => dt(r.create_time) }, { key: 'n', title: '订单号', mobile: 'title', render: (r) => <span className="mono small">{r.trade_no}</span> }, { key: 'm', title: '方式', render: (r) => r.payment_method || '—' }, { key: 'a', title: '金额', render: (r) => `$${r.money}` }, { key: 's', title: '状态', render: (r) => <span className={`badge ${r.status === 'success' ? 'badge-ok' : r.status === 'pending' ? 'badge-warn' : ''}`}>{TOPUP_STATUS[r.status] ?? r.status}</span> }]} />
        {total > 20 && <div className="row-wrap"><button className="btn btn-sm" disabled={p <= 1} onClick={() => setP(p - 1)}>上一页</button><span className="small muted">第 {p} / {Math.ceil(total / 20)} 页</span><button className="btn btn-sm" disabled={p >= Math.ceil(total / 20)} onClick={() => setP(p + 1)}>下一页</button></div>}
      </div>
    </Dialog>
  )
}
