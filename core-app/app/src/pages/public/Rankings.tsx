import { Link } from 'react-router'
import { useApi, useQueryState, useTitle } from '../../hooks'
import { Empty, ErrorState, Loading } from '../../components/ui'
import { Legend, seriesColor, TrendChart } from '../../components/charts'
import { compact } from '../../lib/format'
import '../../styles/public.css'

type Period = 'today' | 'week' | 'month' | 'year'
interface ModelRanking { rank: number; previous_rank?: number; model_name: string; vendor: string; total_tokens: number; share: number; growth_pct: number }
interface VendorRanking { rank: number; vendor: string; total_tokens: number; share: number; growth_pct: number; models_count: number; top_model: string }
interface Mover { model_name: string; vendor: string; rank_delta: number; current_rank: number; growth_pct: number }
interface Snapshot {
  demo?: boolean
  models: ModelRanking[]; vendors: VendorRanking[]; top_movers: Mover[]; top_droppers: Mover[]
  models_history?: { points: { ts: string; label: string; model: string; tokens: number }[]; models: { name: string; total: number }[] }
  vendor_share_history?: { points: { ts: string; label: string; vendor: string; share: number }[]; vendors: { name: string; total: number; share: number }[] }
}
const PERIODS: { id: Period; label: string }[] = [{ id: 'today', label: '今日' }, { id: 'week', label: '本周' }, { id: 'month', label: '本月' }, { id: 'year', label: '今年' }]
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const Growth = ({ v }: { v: number }) => !Number.isFinite(v) ? <span className="muted">—</span>
  : <span className={v > 0 ? 'growth-up' : v < 0 ? 'growth-down' : 'muted'}>{v > 0 ? '↑' : v < 0 ? '↓' : ''}{Math.abs(v).toFixed(1)}%</span>

/** Pivot flat history points into TrendChart labels + series (one series per name, oldest → newest). */
function pivot<P extends { ts: string; label: string }>(points: P[], key: (p: P) => string, val: (p: P) => number, names: string[]) {
  const ts = Array.from(new Set(points.map((p) => p.ts))).sort()
  const labels = ts.map((t) => points.find((p) => p.ts === t)!.label)
  const idx = new Map(ts.map((t, i) => [t, i]))
  const series = names.map((n) => ({ name: n, values: ts.map(() => 0) }))
  const sIdx = new Map(names.map((n, i) => [n, i]))
  for (const p of points) { const si = sIdx.get(key(p)); const ti = idx.get(p.ts); if (si !== undefined && ti !== undefined) series[si].values[ti] += val(p) }
  return { labels, series }
}

/** /rankings (原站 features/rankings): GET /api/rankings?period=today|week|month|year → RankingsSnapshot. */
export default function Rankings() {
  useTitle('模型排行')
  const q = useQueryState()
  const raw = q.get('period', 'week')
  const period = (PERIODS.some((p) => p.id === raw) ? raw : 'week') as Period
  const { data, loading, error, reload } = useApi<Snapshot>('/api/rankings', { period })
  const s = data
  const models = s?.models ?? []
  const vendors = s?.vendors ?? []
  const totalTokens = models.reduce((a, m) => a + m.total_tokens, 0)
  const mh = s?.models_history
  const vh = s?.vendor_share_history
  const mChart = mh?.points.length ? pivot(mh.points, (p) => p.model, (p) => p.tokens, mh.models.map((m) => m.name)) : null
  const vNames = (vh?.vendors ?? vendors.map((v) => ({ name: v.vendor }))).map((v) => v.name)
  const vChart = vh?.points.length ? pivot(vh.points, (p) => p.vendor, (p) => p.share * 100, vNames) : null

  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      <section className="stack-sm" aria-labelledby="rk-h">
        <h1 id="rk-h" style={{ fontSize: 'var(--fs-2xl)' }}>模型排行</h1>
        <p className="text-2 small">按本站真实调用的 token 量统计最常用的模型与供应商。</p>
        <div className="tabs" role="tablist" aria-label="统计周期">
          {PERIODS.map((p) => <button key={p.id} role="tab" type="button" className="tab" aria-selected={period === p.id} onClick={() => q.set({ period: p.id })}>{p.label}</button>)}
        </div>
      </section>

      {loading ? <Loading rows={8} /> : error ? <ErrorState message={error} onRetry={reload} /> : !s || !models.length ? <Empty title="该周期暂无调用数据" /> : <>
        {s.demo && <p className="small muted" role="note">演示模式：以下排行与趋势为本地生成的演示数据。</p>}

        <section aria-label="概览" className="rank-hero">
          <div className="stat"><div className="k">总调用量</div><div className="v">{compact(totalTokens)}</div><div className="d">tokens</div></div>
          <div className="stat"><div className="k">上榜模型</div><div className="v">{models.length}</div></div>
          <div className="stat"><div className="k">供应商</div><div className="v">{vendors.length}</div></div>
          <div className="stat"><div className="k">第一名</div><div className="v mono" style={{ fontSize: 'var(--fs-md)' }}>{models[0].model_name}</div><div className="d">占比 {pct(models[0].share)}</div></div>
        </section>

        <section className="card" aria-labelledby="rk-models">
          <div className="card-head"><h2 id="rk-models">模型</h2><span className="small muted">按 token 用量</span></div>
          <div className="card-pad stack">
            {mChart && <><TrendChart labels={mChart.labels} series={mChart.series} kind="bar" ariaLabel="前 6 名模型的 token 用量趋势" /><Legend items={mChart.series.map((x) => ({ name: x.name }))} /></>}
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th scope="col">#</th><th scope="col">模型</th><th scope="col">供应商</th><th scope="col" className="num">Tokens</th><th scope="col" className="num">占比</th><th scope="col" className="num">环比</th></tr></thead>
                <tbody>{models.map((m) => (
                  <tr key={m.model_name}>
                    <td className="num">{m.rank}{m.previous_rank === undefined ? <span className="badge" style={{ marginLeft: 6 }}>新</span> : null}</td>
                    <td><Link className="mono" to={`/pricing/${encodeURIComponent(m.model_name)}`}>{m.model_name}</Link></td>
                    <td>{m.vendor}</td>
                    <td className="num">{compact(m.total_tokens)}</td>
                    <td className="num">{pct(m.share)}</td>
                    <td className="num"><Growth v={m.growth_pct} /></td>
                  </tr>))}</tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="card" aria-labelledby="rk-share">
          <div className="card-head"><h2 id="rk-share">供应商份额</h2></div>
          <div className="card-pad stack">
            <div className="share-bar" role="img" aria-label={'份额：' + vendors.map((v) => `${v.vendor} ${pct(v.share)}`).join('，')}>
              {vendors.map((v, i) => <span key={v.vendor} style={{ width: `${v.share * 100}%`, background: seriesColor(i) }} title={`${v.vendor} ${pct(v.share)}`} />)}
            </div>
            <Legend items={vendors.map((v) => ({ name: v.vendor, value: pct(v.share) }))} />
            {vChart && <TrendChart labels={vChart.labels} series={vChart.series} kind="area" format={(n) => `${Math.round(n)}%`} ariaLabel="供应商份额随时间变化" />}
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th scope="col">#</th><th scope="col">供应商</th><th scope="col" className="num">Tokens</th><th scope="col" className="num">份额</th><th scope="col" className="num">模型数</th><th scope="col">主力模型</th><th scope="col" className="num">环比</th></tr></thead>
                <tbody>{vendors.map((v) => (
                  <tr key={v.vendor}><td className="num">{v.rank}</td><td>{v.vendor}</td><td className="num">{compact(v.total_tokens)}</td><td className="num">{pct(v.share)}</td><td className="num">{v.models_count}</td><td className="mono small">{v.top_model}</td><td className="num"><Growth v={v.growth_pct} /></td></tr>))}</tbody>
              </table>
            </div>
          </div>
        </section>

        <section aria-label="排名变化" className="grid-2" style={{ display: 'grid', gap: 'var(--sp-3)', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
          {([['上升', s.top_movers, '暂无明显上升的模型'], ['下降', s.top_droppers, '暂无明显下降的模型']] as const).map(([t, list, empty]) => (
            <div key={t} className="card">
              <div className="card-head"><h2 style={{ fontSize: 'var(--fs-md)' }}>排名{t}</h2></div>
              <ul className="card-pad stack-sm" style={{ listStyle: 'none', margin: 0 }}>
                {!list.length ? <li className="small muted">{empty}</li> : list.map((m) => (
                  <li key={m.model_name} className="pulse-row">
                    <span className="ellipsis mono" style={{ flex: 1, minWidth: 0 }}>{m.model_name}</span>
                    <span className="xs muted">#{m.current_rank} · {m.vendor}</span>
                    <span className={m.rank_delta > 0 ? 'growth-up num' : 'growth-down num'}>{m.rank_delta > 0 ? '↑' : '↓'}{Math.abs(m.rank_delta)}</span>
                  </li>))}
              </ul>
            </div>))}
        </section>
      </>}
    </div>
  )
}
