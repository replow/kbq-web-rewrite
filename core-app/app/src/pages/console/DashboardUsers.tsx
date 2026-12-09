// /dashboard/users (role ≥ 10) — rc.52 dashboard users section: range presets,
// granularity, top-N; consumption ranking + consumption trend (GET
// /api/data/users with start/end timestamps), plus active-user and
// newly-active-user trends derived from the same rows.
import { useMemo, useState } from 'react'
import { useApi } from '../../hooks'
import { compact, fmtQuota } from '../../lib/format'
import { Empty, ErrorState, Loading, Seg } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { bucketize, Legend, RankBars, TrendChart, type Granularity, type Series } from '../../components/charts'
import { csvLine, downloadCsv, GRANULARITIES, granularityForDays, RANGE_PRESETS, rolling, savePrefs, loadPrefs, type QuotaDataItem } from './DashboardShared'

const TOP_OPTIONS = [5, 10, 20, 50]
const STORE = 'kbq.dash.users.filters'
interface UF { days: number; granularity: Granularity; top: number }
const loadUF = (): UF => { try { const v = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (v && v.days && v.granularity && v.top) return v } catch { /* ignore */ } const p = loadPrefs(); return { days: 7, granularity: p.defaultTimeGranularity === 'hour' ? 'day' : p.defaultTimeGranularity, top: 10 } }

export default function DashboardUsers() {
  const [f, setF] = useState<UF>(loadUF)
  const update = (p: Partial<UF>) => { const n = { ...f, ...p }; setF(n); sessionStorage.setItem(STORE, JSON.stringify(n)) }
  // the window is recomputed only when the range changes, keeping the request key stable
  const win = useMemo(() => rolling(f.days), [f.days])
  const q = useApi<QuotaDataItem[]>('/api/data/users', { start_timestamp: win.start, end_timestamp: win.end })
  const rows = q.data ?? []

  const data = useMemo(() => {
    const b = bucketize(win.start, win.end, f.granularity)
    const per = new Map<string, { quota: number; count: number; tokens: number; values: number[] }>()
    const activeSets = b.buckets.map(() => new Set<string>())
    const firstSeen = new Map<string, number>()
    rows.forEach((r) => {
      const name = r.username || (r.user_id ? `#${r.user_id}` : '未知')
      const u = per.get(name) ?? { quota: 0, count: 0, tokens: 0, values: b.buckets.map(() => 0) }
      u.quota += Number(r.quota) || 0; u.count += Number(r.count) || 0; u.tokens += Number(r.token_used) || 0
      const i = b.idx(r.created_at)
      if (i >= 0 && i < b.buckets.length) { u.values[i] += Number(r.quota) || 0; if ((Number(r.count) || 0) > 0) activeSets[i].add(name) }
      if (!firstSeen.has(name) || firstSeen.get(name)! > r.created_at) firstSeen.set(name, r.created_at)
      per.set(name, u)
    })
    const ranked = [...per.entries()].sort((a, c) => c[1].quota - a[1].quota)
    const top = ranked.slice(0, f.top)
    const trend: Series[] = top.map(([name, u]) => ({ name, values: u.values }))
    const newly = b.buckets.map(() => 0)
    firstSeen.forEach((t) => { const i = b.idx(t); if (i >= 0 && i < newly.length) newly[i]++ })
    return {
      labels: b.labels, trend, ranked,
      rank: top.map(([name, u]) => ({ name, value: u.quota, sub: `${compact(u.count)} 次 · ${compact(u.tokens)} Tokens` })),
      activity: [{ name: '活跃用户', values: activeSets.map((s) => s.size) }, { name: '本期首次活跃', values: newly }] as Series[],
      users: per.size,
    }
  }, [rows, win, f.granularity, f.top])

  const exportCsv = () => {
    const lines = [csvLine(['用户', '费用(USD)', '请求次数', 'Tokens'])]
    data.ranked.forEach(([n, u]) => lines.push(csvLine([n, (u.quota / 500000).toFixed(6), u.count, u.tokens])))
    downloadCsv(`user-usage-${f.days}d.csv`, lines)
  }

  return (
    <div className="stack">
      <div className="seg-scroll">
        <div className="seg" role="group" aria-label="时间范围">{RANGE_PRESETS.map((r) => <button key={r.days} type="button" aria-pressed={f.days === r.days} onClick={() => update({ days: r.days, granularity: granularityForDays(r.days) })}>{r.label}</button>)}</div>
        <Seg label="时间粒度" value={f.granularity} onChange={(g) => { update({ granularity: g }); savePrefs({ ...loadPrefs(), defaultTimeGranularity: g }) }} options={GRANULARITIES} />
        <div className="seg" role="group" aria-label="显示前 N 名用户"><span className="xs muted" style={{ padding: '0 6px' }}>Top</span>{TOP_OPTIONS.map((n) => <button key={n} type="button" aria-pressed={f.top === n} onClick={() => update({ top: n })}>{n}</button>)}</div>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={exportCsv} disabled={!data.ranked.length}><Icon name="download" />导出</button>
        <button className="btn btn-sm btn-ghost btn-icon" onClick={q.reload} aria-label="刷新"><Icon name="refresh" /></button>
      </div>
      {q.loading ? <Loading rows={6} /> : q.error ? <ErrorState message={q.error} onRetry={q.reload} /> : !rows.length ? <Empty title="该时间段无用户用量" /> : <>
        <div className="grid-2">
          <section className="card"><div className="card-head"><h2>用户消耗排行</h2><span className="spacer" /><span className="xs muted">{data.users} 位用户</span></div><div className="card-body"><RankBars rows={data.rank} format={(n) => fmtQuota(n)} /></div></section>
          <section className="card"><div className="card-head"><h2>活跃用户趋势</h2></div><div className="card-body stack-sm">
            <TrendChart labels={data.labels} series={data.activity} kind="line" ariaLabel="每个时间段的活跃用户数与首次活跃用户数" />
            <Legend items={data.activity.map((s) => ({ name: s.name }))} />
            <p className="xs muted">「本期首次活跃」= 该用户在所选时间范围内第一次产生用量的时间段，用来观察用户增长；注册数据请到「用户管理」。</p>
          </div></section>
        </div>
        <section className="card"><div className="card-head"><h2>用户消耗趋势</h2><span className="spacer" /><span className="xs muted">前 {f.top} 名</span></div><div className="card-body stack-sm">
          <TrendChart labels={data.labels} series={data.trend} kind="bar" format={(n) => fmtQuota(n)} ariaLabel="前几名用户的消耗趋势（堆叠）" />
          <Legend items={data.trend.map((s) => ({ name: s.name }))} />
        </div></section>
      </>}
    </div>
  )
}
