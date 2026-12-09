import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useApi, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { isDemo } from '../../lib/mode'
import { CodeBlock, DataTable, Empty, ErrorState, Loading, Switch } from '../../components/ui'
import { TrendChart } from '../../components/charts'
import {
  billingModeLabel, describeCondition, EXPR_VARS, fmtPrice, groupDesc, isDynamic, parseTierExpr, priceOf, rechargeOf,
  type PricingData, type PriceRow, type Recharge,
} from './pricing-lib'
import { buildSample, LANG_LABELS, resolveEndpoints, type Lang } from './model-samples'
import '../../styles/public.css'

type Tab = 'overview' | 'performance' | 'api' | 'apps'
const TABS: { id: Tab; label: string }[] = [{ id: 'overview', label: '概览' }, { id: 'performance', label: '性能' }, { id: 'api', label: 'API' }, { id: 'apps', label: '应用' }]

/** Accessible tablist (arrow keys / Home / End). */
function Tabs<T extends string>({ items, value, onChange, label, idBase }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; idBase: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const key = (e: KeyboardEvent, i: number) => {
    const n = items.length
    const j = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (j < 0) return
    e.preventDefault(); onChange(items[j].id); refs.current[j]?.focus()
  }
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((t, i) => (
        <button key={t.id} ref={(el) => { refs.current[i] = el }} role="tab" type="button" className="tab" id={`${idBase}-${t.id}`} aria-controls={`${idBase}-${t.id}-panel`}
          aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={(e) => key(e, i)}>{t.label}</button>
      ))}
    </div>
  )
}
const Panel = ({ idBase, id, children }: { idBase: string; id: string; children: ReactNode }) =>
  <div role="tabpanel" id={`${idBase}-${id}-panel`} aria-labelledby={`${idBase}-${id}`} className="stack" style={{ paddingTop: 16 }}>{children}</div>

/* ---------------- overview ---------------- */
function GroupPrices({ m, data, rc }: { m: PriceRow; data: PricingData; rc: Recharge }) {
  const cols: any[] = [
    { key: 'g', title: '分组', mobile: 'title', render: (r: any) => <>{r.g} <span className="muted small">{groupDesc(data.usable_group?.[r.g])}</span></> },
    { key: 'r', title: '倍率', render: (r: any) => `×${r.ratio}` },
  ]
  if (m.quota_type === 1) cols.push({ key: 'c', title: '每次', render: (r: any) => fmtPrice(priceOf(m, r.ratio, 'M', rc).perCall) })
  else {
    cols.push({ key: 'i', title: '输入', render: (r: any) => fmtPrice(priceOf(m, r.ratio, 'M', rc).input) }, { key: 'o', title: '输出', render: (r: any) => fmtPrice(priceOf(m, r.ratio, 'M', rc).output) })
    if (m.cache_ratio != null) cols.push({ key: 'cr', title: '缓存读取', render: (r: any) => fmtPrice(priceOf(m, r.ratio, 'M', rc).cache) })
    if (m.create_cache_ratio != null) cols.push({ key: 'cc', title: '缓存创建', render: (r: any) => fmtPrice(priceOf(m, r.ratio, 'M', rc).createCache) })
  }
  return <DataTable label="分组价格" rows={m.enable_groups.map((g) => ({ id: g, g, ratio: data.group_ratio[g] ?? 1 }))} cols={cols} />
}

/** Tiered / expression billing (billing_mode=tiered_expr). Ordered tiers are tabulated; other expressions are shown verbatim. */
function DynamicBilling({ m, ratio, rc }: { m: PriceRow; ratio: number; rc: Recharge }) {
  const tiers = useMemo(() => parseTierExpr(m.billing_expr ?? ''), [m.billing_expr])
  const vars = tiers ? Array.from(new Set(tiers.flatMap((t) => t.prices.map((p) => p.v)))) : []
  const conv = (usd: number) => fmtPrice((rc.on ? (usd * rc.priceRate) / rc.usdRate : usd) * ratio)
  return (
    <section className="card" aria-labelledby="dyn-h">
      <div className="card-head"><h2 id="dyn-h">动态计费</h2><span className="small muted">按请求条件匹配阶梯，美元 / 每百万 tokens（已乘当前分组倍率 ×{ratio}）</span></div>
      <div className="card-pad stack">
        {tiers ? (
          <div className="table-wrap"><table className="tbl tier-table">
            <thead><tr><th scope="col">阶梯</th><th scope="col">条件</th>{vars.map((v) => <th key={v} scope="col">{EXPR_VARS[v]}</th>)}{tiers.some((t) => t.fixed !== undefined) && <th scope="col">固定价</th>}</tr></thead>
            <tbody>{tiers.map((t, i) => (
              <tr key={i}><td>{t.label || (i === tiers.length - 1 ? '默认' : `阶梯 ${i + 1}`)}</td><td className="small">{t.condition ? describeCondition(t.condition) : '其余请求'}</td>
                {vars.map((v) => { const p = t.prices.find((x) => x.v === v); return <td key={v} className="num">{p ? conv(p.cost) : '—'}</td> })}
                {tiers.some((x) => x.fixed !== undefined) && <td className="num">{t.fixed !== undefined ? `${conv(t.fixed)} / 次` : '—'}</td>}</tr>))}</tbody>
          </table></div>
        ) : <p className="small muted">该模型使用特殊计费表达式，无法拆分为固定阶梯，实际费用以服务端按表达式计算为准。</p>}
        <details><summary className="small">查看原始计费表达式</summary><div className="expr-box" style={{ marginTop: 8 }}>{m.billing_expr}</div></details>
      </div>
    </section>
  )
}

/* ---------------- performance (GET /api/perf-metrics?model=&hours=24) ---------------- */
interface PerfPoint { ts: number; avg_ttft_ms: number; avg_latency_ms?: number; success_rate: number; avg_tps?: number }
interface PerfGroup { group: string; avg_ttft_ms: number; avg_latency_ms: number; success_rate: number; avg_tps: number; series: PerfPoint[] }
interface PerfData { demo?: boolean; summary?: { avg_ttft_ms?: number; avg_latency_ms: number; success_rate: number; avg_tps: number } | null; series: PerfPoint[]; groups: PerfGroup[] }
const sec = (ms?: number) => (ms && Number.isFinite(ms) && ms > 0 ? `${(ms / 1000).toFixed(2)}s` : '—')
const srClass = (v: number) => (v >= 99 ? 'ok' : v >= 95 ? 'warn' : 'bad')
const hh = (ts: number) => `${String(new Date(ts * 1000).getHours()).padStart(2, '0')}:00`

function Sparkline({ series, label }: { series: PerfPoint[]; label: string }) {
  if (!series.length) return <span className="muted small">—</span>
  const avg = series.reduce((s, p) => s + p.success_rate, 0) / series.length
  return (
    <div className="spark" role="img" aria-label={`${label}：平均可用率 ${avg.toFixed(2)}%，共 ${series.length} 个小时`}>
      {series.map((p) => <span key={p.ts} className={srClass(p.success_rate)} title={`${hh(p.ts)} ${p.success_rate.toFixed(2)}%`} />)}
    </div>
  )
}

function Performance({ model }: { model: string }) {
  const { data, loading, error, reload } = useApi<PerfData>('/api/perf-metrics', { model, hours: 24 })
  if (loading) return <Loading rows={4} />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data || !data.groups?.length) return <Empty title="暂无性能数据"><p className="small">该模型近 24 小时没有可统计的请求。</p></Empty>
  const s = data.summary
  const lat = data.series.filter((p) => p.avg_ttft_ms > 0)
  const incidents = data.series.filter((p) => p.success_rate < 100).length
  return (
    <>
      {data.demo && <p className="small muted" role="note">演示模式：性能指标为本地生成的演示数据。</p>}
      <div className="metric-grid">
        <div className="stat"><div className="k">首字延迟</div><div className="v">{sec(s?.avg_ttft_ms)}</div></div>
        <div className="stat"><div className="k">平均延迟</div><div className="v">{sec(s?.avg_latency_ms)}</div></div>
        <div className="stat"><div className="k">吞吐</div><div className="v">{s?.avg_tps ? `${s.avg_tps.toFixed(1)} t/s` : '—'}</div></div>
        <div className="stat"><div className="k">成功率</div><div className="v">{s && Number.isFinite(s.success_rate) ? `${s.success_rate.toFixed(2)}%` : '—'}</div><div className="d">{incidents} 个小时低于 100%</div></div>
      </div>
      <section className="card"><div className="card-head"><h3>近 24 小时可用率</h3></div><div className="card-pad"><Sparkline series={data.series} label="近 24 小时可用率" /></div></section>
      {lat.length > 0 && <section className="card"><div className="card-head"><h3>首字延迟趋势</h3></div><div className="card-pad">
        <TrendChart kind="line" labels={lat.map((p) => hh(p.ts))} series={[{ name: '首字延迟（秒）', values: lat.map((p) => p.avg_ttft_ms / 1000) }]} format={(n) => `${n.toFixed(1)}s`} ariaLabel="近 24 小时首字延迟趋势" />
      </div></section>}
      <section className="card"><div className="card-head"><h3>各分组</h3></div>
        <DataTable label="分组性能" rows={data.groups.map((g) => ({ ...g, id: g.group }))} cols={[
          { key: 'g', title: '分组', mobile: 'title', render: (g) => g.group },
          { key: 't', title: '首字延迟', render: (g) => sec(g.avg_ttft_ms) },
          { key: 'l', title: '平均延迟', render: (g) => sec(g.avg_latency_ms) },
          { key: 'p', title: '吞吐', render: (g) => (g.avg_tps ? `${g.avg_tps.toFixed(1)} t/s` : '—') },
          { key: 's', title: '成功率', render: (g) => `${g.success_rate.toFixed(2)}%` },
          { key: 'u', title: '可用率（逐小时）', render: (g) => <div style={{ minWidth: 140 }}><Sparkline series={g.series} label={`${g.group} 可用率`} /></div> },
        ]} />
      </section>
    </>
  )
}

/* ---------------- API ---------------- */
function ApiSamples({ m, data }: { m: PriceRow; data: PricingData }) {
  const { status } = useSession()
  const base = String(status.server_address || location.origin).replace(/\/$/, '')
  const eps = useMemo(() => resolveEndpoints(m.supported_endpoint_types, data.supported_endpoint, m.model_name), [m, data.supported_endpoint])
  const [ep, setEp] = useState(eps[0]?.type ?? '')
  const [lang, setLang] = useState<Lang>('curl')
  const active = eps.find((e) => e.type === ep) ?? eps[0]
  if (!active) return <Empty title="暂无调用示例"><p className="small">该模型的端点类型（{(m.supported_endpoint_types ?? []).join('、') || '未声明'}）没有可用的请求路径。</p></Empty>
  return (
    <>
      {eps.length > 1 && <Tabs idBase="ep" label="端点类型" items={eps.map((e) => ({ id: e.type, label: e.type }))} value={active.type} onChange={setEp} />}
      <p className="small muted"><span className="badge">{active.method}</span> <code className="inline-code">{active.path}</code></p>
      <Tabs idBase="lang" label="语言" items={(Object.keys(LANG_LABELS) as Lang[]).map((l) => ({ id: l, label: LANG_LABELS[l] }))} value={lang} onChange={setLang} />
      <div role="tabpanel" id={`lang-${lang}-panel`} aria-labelledby={`lang-${lang}`}><CodeBlock lang={lang === 'curl' ? 'bash' : lang === 'node' ? 'javascript' : 'python'} code={buildSample(lang, active, base, m.model_name)} /></div>
      <p className="xs muted">将环境变量 <code className="inline-code">KBQ_API_KEY</code> 设为你在「令牌」页创建的 API 令牌。</p>
    </>
  )
}

/* ---------------- apps / integrations ---------------- */
function demoApps(model: string) {
  const names = ['Cherry Studio', 'LobeChat', 'NextChat', 'Cline', 'Continue', 'Dify', 'Open WebUI', 'Immersive Translate']
  let h = 0; for (const c of model) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return names.map((n, i) => ({ n, tokens: ((h >> (i % 16)) % 900 + 100) * 1e5 })).sort((a, b) => b.tokens - a.tokens).slice(0, 6)
}
function Apps({ m, data }: { m: PriceRow; data: PricingData }) {
  const eps = resolveEndpoints(m.supported_endpoint_types, data.supported_endpoint, m.model_name)
  return (
    <>
      <section className="stack-sm">
        <h3 style={{ fontSize: 'var(--fs-md)' }}>接入端点</h3>
        {eps.length ? <ul className="app-list">{eps.map((e) => <li key={e.type}><div className="small"><b>{e.type}</b></div><code className="inline-code xs" style={{ overflowWrap: 'anywhere' }}>{e.method} {e.path}</code></li>)}</ul>
          : <p className="small muted">未声明可用端点。</p>}
      </section>
      <section className="stack-sm">
        <h3 style={{ fontSize: 'var(--fs-md)' }}>使用该模型的应用</h3>
        {isDemo() ? <>
          <p className="xs muted" role="note">演示模式：以下应用排行为本地生成的演示数据。</p>
          <ol className="app-list">{demoApps(m.model_name).map((a, i) => <li key={a.n}><span className="muted num">{i + 1}</span> {a.n}<span className="price-sub">{(a.tokens / 1e6).toFixed(1)}M tokens</span></li>)}</ol>
        </> : <p className="small muted">本站后端暂未提供应用使用排行接口（原版此区块使用前端模拟数据），因此这里不显示应用排行。</p>}
      </section>
    </>
  )
}

export default function PricingDetail() {
  const { modelId = '' } = useParams()
  const [sp, setSp] = useSearchParams()
  const name = decodeURIComponent(modelId)
  useTitle(name)
  const { status } = useSession()
  const { data, loading, error, reload } = useApi<PricingData>('/api/pricing')
  const back = `/pricing${decodeURIComponent(sp.get('back') ?? '')}`
  const tab = (TABS.some((t) => t.id === sp.get('tab')) ? sp.get('tab') : 'overview') as Tab
  const setTab = (t: Tab) => setSp((p) => { const n = new URLSearchParams(p); if (t === 'overview') n.delete('tab'); else n.set('tab', t); return n }, { replace: true })
  const [recharge, setRecharge] = useState(false)
  const rc = rechargeOf(status, recharge)
  const m = data?.data.find((r) => r.model_name === name)
  const defRatio = data?.group_ratio?.default ?? 1
  return (
    <div className="stack" style={{ maxWidth: 960 }}>
      <Link to={back} className="small">← 返回模型列表</Link>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !m ? (
        <><h1 className="sr-only">模型不存在</h1><Empty title="模型不存在或已下架"><p>未找到 <code className="inline-code">{name}</code>。</p><Link className="btn btn-sm" to="/pricing">查看全部模型</Link></Empty></>
      ) : (
        <>
          <div>
            <h1 className="mono" style={{ fontSize: 'var(--fs-2xl)', overflowWrap: 'anywhere' }}>{m.model_name}</h1>
            {m.description && <p className="text-2" style={{ marginTop: 8 }}>{m.description}</p>}
            <div className="row-wrap" style={{ marginTop: 12 }}>
              <span className="badge">{data!.vendors.find((v) => v.id === m.vendor_id)?.name ?? '未知供应商'}</span>
              <span className={`badge${isDynamic(m) ? ' badge-info' : ''}`}>{billingModeLabel(m)}</span>
              {(m.tags ?? '').split(',').filter(Boolean).map((t) => <span key={t} className="badge badge-outline">{t}</span>)}
            </div>
          </div>
          <Tabs idBase="md" label="模型详情" items={TABS} value={tab} onChange={setTab} />
          {tab === 'overview' && <Panel idBase="md" id="overview">
            <div className="row-wrap"><span className="spacer" /><Switch id="pd-rc" checked={recharge} onChange={setRecharge} label="按充值价显示" /></div>
            {recharge && <p className="xs muted">已按充值比例换算：充值 {rc.priceRate} 元 = $1 额度，汇率 {rc.usdRate}。</p>}
            <section className="card">
              <div className="card-head"><h2>各分组价格</h2><span className="small muted">{m.quota_type === 1 ? '美元 / 次' : '美元 / 每百万 tokens'}</span></div>
              <GroupPrices m={m} data={data!} rc={rc} />
            </section>
            {isDynamic(m) && <DynamicBilling m={m} ratio={defRatio} rc={rc} />}
          </Panel>}
          {tab === 'performance' && <Panel idBase="md" id="performance">{m.quota_type === 0 ? <Performance model={m.model_name} /> : <Empty title="按次计费模型暂无性能指标" />}</Panel>}
          {tab === 'api' && <Panel idBase="md" id="api"><ApiSamples m={m} data={data!} /></Panel>}
          {tab === 'apps' && <Panel idBase="md" id="apps"><Apps m={m} data={data!} /></Panel>}
        </>
      )}
    </div>
  )
}
