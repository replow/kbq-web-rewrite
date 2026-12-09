import { useMemo } from 'react'
import { Link, useLocation } from 'react-router'
import { useApi, useQueryState, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { DataTable, Empty, ErrorState, Loading, Pager, Seg, Switch } from '../../components/ui'
import { billingModeLabel, fmtPrice, groupDesc, isDynamic, priceOf, rechargeOf, type PricingData, type PriceRow } from './pricing-lib'
import '../../styles/public.css'

const TYPES = [{ v: '', l: '全部' }, { v: '0', l: '按量' }, { v: '1', l: '按次' }]

interface PerfModel { model_name: string; avg_latency_ms: number; success_rate: number; avg_tps: number }
interface PerfSummary { demo?: boolean; models?: PerfModel[]; recent_success_series?: Record<string, { ts: number; success_rate: number }[]> }

const dotClass = (sr: number) => (sr >= 99 ? 'ok' : sr >= 95 ? 'warn' : 'bad')
/** 原站 ModelPerfBadge: 24h success rate, avg latency, throughput from GET /api/perf-metrics/summary. */
function PerfBadge({ p }: { p?: PerfModel }) {
  if (!p || !Number.isFinite(p.success_rate)) return null
  const lat = Number.isFinite(p.avg_latency_ms) && p.avg_latency_ms > 0 ? `${(p.avg_latency_ms / 1000).toFixed(2)}s` : '—s'
  const tps = Number.isFinite(p.avg_tps) && p.avg_tps > 0 ? `${p.avg_tps.toFixed(0)}t/s` : '—t/s'
  return (
    <span className="perf-badge" title="近 24 小时：成功率 · 平均延迟 · 吞吐" aria-label={`近 24 小时成功率 ${p.success_rate.toFixed(2)}%，平均延迟 ${lat}，吞吐 ${tps}`}>
      <span className={`perf-dot ${dotClass(p.success_rate)}`} aria-hidden />{p.success_rate.toFixed(1)}% · {lat} · {tps}
    </span>
  )
}

export default function Pricing() {
  useTitle('模型定价')
  const { status } = useSession()
  const { data, loading, error, reload } = useApi<PricingData>('/api/pricing')
  const q = useQueryState()
  const loc = useLocation()
  const search = q.get('q'), vendor = q.get('vendor'), group = q.get('group', 'default'), type = q.get('type'), tag = q.get('tag'), ep = q.get('ep')
  const view = q.get('view', 'card') as 'card' | 'table', unit = q.get('unit', 'M') as 'M' | 'K', sort = q.get('sort', 'name')
  const recharge = q.get('rc') === '1'
  const page = Number(q.get('p', '1')), size = Number(q.get('size', '24'))
  const rc = rechargeOf(status, recharge)

  const all = data?.data ?? []
  const vendors = data?.vendors ?? []
  const groups = Object.keys(data?.group_ratio ?? {})
  const tags = useMemo(() => Array.from(new Set(all.flatMap((r) => (r.tags ?? '').split(',').filter(Boolean)))), [all])
  const eps = useMemo(() => Array.from(new Set(all.flatMap((r) => r.supported_endpoint_types ?? []))), [all])
  const gRatio = data?.group_ratio?.[group] ?? 1

  const rows = useMemo(() => {
    const k = search.trim().toLowerCase()
    const out = all.filter((r) => (!k || r.model_name.toLowerCase().includes(k) || (r.tags ?? '').toLowerCase().includes(k))
      && (!vendor || String(r.vendor_id) === vendor) && (!type || String(r.quota_type) === type)
      && (!tag || (r.tags ?? '').split(',').includes(tag)) && (!ep || (r.supported_endpoint_types ?? []).includes(ep))
      && (!group || r.enable_groups.includes(group)))
    const p = (r: PriceRow) => { const x = priceOf(r, gRatio); return 'perCall' in x ? x.perCall! * 1000 : x.input ?? 0 }
    return out.sort((a, b) => sort === 'price-asc' ? p(a) - p(b) : sort === 'price-desc' ? p(b) - p(a) : a.model_name.localeCompare(b.model_name))
  }, [all, search, vendor, type, tag, ep, group, sort, gRatio])

  const paged = rows.slice((page - 1) * size, page * size)
  // perf summary only for the visible token models (原站 recent_model[] ≤ server MaxRecentModels)
  const recent = paged.filter((r) => r.quota_type === 0).map((r) => r.model_name).slice(0, 24)
  const perfQ = useApi<PerfSummary>(recent.length ? '/api/perf-metrics/summary' : null, { hours: 24, recent_model: recent })
  const perfMap = useMemo(() => new Map((perfQ.data?.models ?? []).map((m) => [m.model_name, m])), [perfQ.data])

  const vName = (id: number) => vendors.find((v) => v.id === id)?.name ?? '—'
  const back = encodeURIComponent(loc.search)
  const unitL = unit === 'M' ? '1M' : '1K'
  const priceCell = (r: PriceRow) => {
    const x = priceOf(r, gRatio, unit, rc)
    return 'perCall' in x ? <span className="num">{fmtPrice(x.perCall)} / 次</span>
      : <span className="num">{fmtPrice(x.input)} / {fmtPrice(x.output)}<span className="price-sub">/ {unitL} tokens</span></span>
  }
  const cacheCell = (r: PriceRow) => {
    const x = priceOf(r, gRatio, unit, rc)
    if ('perCall' in x || (x.cache === undefined && x.createCache === undefined)) return <span className="muted">—</span>
    return <span className="num">{x.cache !== undefined && <>读 {fmtPrice(x.cache)}</>}{x.createCache !== undefined && <span className="price-sub">写 {fmtPrice(x.createCache)}</span>}<span className="price-sub">/ {unitL}</span></span>
  }
  const chip = (key: string, cur: string, v: string, label: string) =>
    <button key={v || 'all'} className="chip" aria-pressed={cur === v} onClick={() => q.set({ [key]: v })}>{label}</button>

  return (
    <>
      <div className="page-head">
        <div><h1 style={{ fontSize: 'var(--fs-2xl)' }}>模型与价格</h1>
          <div className="desc">价格单位：美元 / 每 {unit === 'M' ? '百万' : '千'} tokens（输入 / 输出）。当前分组倍率 ×{gRatio}。{recharge && <> 已按充值比例换算（充值 {rc.priceRate} 元 = $1 额度，汇率 {rc.usdRate}）。</>}</div></div>
      </div>
      {loading ? <Loading rows={6} /> : error ? <ErrorState message={error} onRetry={reload} /> : (
        <div className="price-layout">
          <aside className="filters" aria-label="筛选">
            <div className="field"><label htmlFor="pq">搜索</label><input id="pq" className="input" type="search" placeholder="模型名或标签" value={search} onChange={(e) => q.set({ q: e.target.value })} /></div>
            <div><h4>供应商</h4><div className="chip-list">{chip('vendor', vendor, '', '全部')}{vendors.map((v) => chip('vendor', vendor, String(v.id), v.name))}</div></div>
            <div><h4>分组</h4><div className="chip-list">{groups.map((g) => <button key={g} className="chip" aria-pressed={group === g} title={groupDesc(data!.usable_group?.[g])} onClick={() => q.set({ group: g })}>{g} ×{data!.group_ratio[g]}</button>)}</div></div>
            <div><h4>计费类型</h4><div className="chip-list">{TYPES.map((t) => chip('type', type, t.v, t.l))}</div></div>
            <div><h4>端点</h4><div className="chip-list">{chip('ep', ep, '', '全部')}{eps.map((e) => chip('ep', ep, e, e))}</div></div>
            <div><h4>标签</h4><div className="chip-list">{chip('tag', tag, '', '全部')}{tags.map((t) => chip('tag', tag, t, t))}</div></div>
          </aside>
          <section aria-label="模型列表" className="stack">
            <div className="row-wrap">
              <span className="small muted" aria-live="polite">{rows.length} 个模型</span>
              <span className="spacer" />
              <Switch id="pr-rc" checked={recharge} onChange={(v) => q.set({ rc: v ? '1' : '' }, false)} label="充值价" />
              <select className="select" style={{ width: 'auto', height: 36 }} aria-label="排序" value={sort} onChange={(e) => q.set({ sort: e.target.value })}>
                <option value="name">按名称</option><option value="price-asc">价格从低到高</option><option value="price-desc">价格从高到低</option>
              </select>
              <Seg label="价格单位" value={unit} onChange={(v) => q.set({ unit: v }, false)} options={[{ value: 'M', label: '/1M' }, { value: 'K', label: '/1K' }]} />
              <Seg label="视图" value={view} onChange={(v) => q.set({ view: v }, false)} options={[{ value: 'card', label: '卡片' }, { value: 'table', label: '表格' }]} />
            </div>
            {perfQ.data?.demo && perfMap.size > 0 && <p className="xs muted" role="note">演示模式：性能徽章（成功率 · 延迟 · 吞吐）为本地生成的演示数据。</p>}
            {!rows.length ? <Empty title="没有匹配的模型"><button className="btn btn-sm" onClick={() => q.set({ q: '', vendor: '', type: '', tag: '', ep: '' })}>清除筛选</button></Empty>
              : view === 'card' ? (
                <div className="model-grid">
                  {paged.map((r) => {
                    const x = priceOf(r, gRatio, unit, rc)
                    return (
                      <Link key={r.model_name} className="model-card" to={`/pricing/${encodeURIComponent(r.model_name)}?back=${back}`}>
                        <div className="row"><span className="name">{r.model_name}</span><span className="spacer" /><span className="badge">{vName(r.vendor_id)}</span></div>
                        <div className="row-wrap"><span className={`badge${isDynamic(r) ? ' badge-info' : ''}`}>{billingModeLabel(r)}</span><PerfBadge p={perfMap.get(r.model_name)} /></div>
                        <div className="prices">
                          {'perCall' in x ? <span>按次 <b>{fmtPrice(x.perCall)}</b></span>
                            : <><span>输入 <b>{fmtPrice(x.input)}</b></span><span>输出 <b>{fmtPrice(x.output)}</b></span>{x.cache !== undefined && <span>缓存读 <b>{fmtPrice(x.cache)}</b></span>}</>}
                        </div>
                        <div className="row-wrap">{(r.tags ?? '').split(',').filter(Boolean).map((t) => <span key={t} className="badge badge-outline">{t}</span>)}</div>
                      </Link>
                    )
                  })}
                </div>
              ) : (
                <div className="card">
                  <DataTable label="模型价格表" rows={paged.map((r) => ({ ...r, id: r.model_name }))} cols={[
                    { key: 'n', title: '模型', mobile: 'title', render: (r) => <Link className="mono" to={`/pricing/${encodeURIComponent(r.model_name)}?back=${back}`}>{r.model_name}</Link> },
                    { key: 'v', title: '供应商', render: (r) => vName(r.vendor_id) },
                    { key: 't', title: '计费', render: (r) => <span className={`badge${isDynamic(r) ? ' badge-info' : ''}`}>{billingModeLabel(r)}</span> },
                    { key: 'p', title: `价格（输入/输出）`, render: priceCell },
                    { key: 'c', title: '缓存价格', render: cacheCell },
                    { key: 'perf', title: '近 24h 性能', render: (r) => perfMap.get(r.model_name) ? <PerfBadge p={perfMap.get(r.model_name)} /> : <span className="muted">—</span> },
                    { key: 'g', title: '可用分组', render: (r) => r.enable_groups.join('、') },
                  ]} />
                </div>
              )}
            {rows.length > size && <Pager page={page} size={size} total={rows.length} onPage={(p) => q.set({ p }, false)} />}
          </section>
        </div>
      )}
    </>
  )
}
