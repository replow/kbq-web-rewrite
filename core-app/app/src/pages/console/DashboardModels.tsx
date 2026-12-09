// /dashboard/models — rc.52 features/dashboard models section: filters dialog,
// 7 log stat cards (incl. cache read/write, avg RPM/TPM), performance overview,
// consumption distribution (bar/area), model analytics (trend/share/rank),
// persisted chart preferences and CSV export of the loaded rows.
import { useMemo, useState } from 'react'
import { useApi } from '../../hooks'
import { useSession } from '../../lib/session'
import { isAdmin } from '../../lib/roles'
import { compact, fmtQuota } from '../../lib/format'
import { Empty, ErrorState, Loading, Seg, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { bucketize, Donut, Legend, RankBars, TrendChart, type Series } from '../../components/charts'
import { csvLine, defaultFilters, downloadCsv, FiltersDialog, fmtRange, GRANULARITIES, loadPrefs, PerformancePanel, PrefsDialog, queryParams, type ChartPrefs, type DashFilters, type QuotaDataItem } from './DashboardShared'

const TOP_SERIES = 7

export default function DashboardModels() {
  const { user } = useSession()
  const admin = isAdmin(user?.role)
  const toast = useToast()
  const [prefs, setPrefs] = useState<ChartPrefs>(loadPrefs)
  const [filters, setFilters] = useState<DashFilters>(() => defaultFilters(prefs))
  const [fOpen, setFOpen] = useState(false)
  const [pOpen, setPOpen] = useState(false)
  const [tab, setTab] = useState<ChartPrefs['modelAnalyticsChart']>(prefs.modelAnalyticsChart)
  // rc.52 getUserQuotaDates: admins read /api/data (all users), others /api/data/self
  const q = useApi<QuotaDataItem[]>(admin ? '/api/data/' : '/api/data/self', queryParams(filters, admin))
  const all = q.data ?? []
  const models = useMemo(() => Array.from(new Set(all.map((r) => r.model_name || '未知'))).sort(), [all])
  const rows = useMemo(() => all.filter((r) => !filters.model || (r.model_name || '').toLowerCase().includes(filters.model.toLowerCase())), [all, filters.model])

  const stats = useMemo(() => rows.reduce((a, r) => ({
    count: a.count + (Number(r.count) || 0), quota: a.quota + (Number(r.quota) || 0), tokens: a.tokens + (Number(r.token_used) || 0),
    cacheRead: a.cacheRead + Math.max(0, Number(r.cache_read_tokens) || 0), cacheWrite: a.cacheWrite + Math.max(0, Number(r.cache_creation_tokens) || 0),
  }), { count: 0, quota: 0, tokens: 0, cacheRead: 0, cacheWrite: 0 }), [rows])
  const minutes = Math.max(1, (filters.end - filters.start) / 60)
  const safe = (v: number) => Math.round((v / minutes) * 1000) / 1000

  const chart = useMemo(() => {
    const b = bucketize(filters.start, filters.end, filters.granularity)
    const byModel = new Map<string, { quota: number[]; count: number[]; totalQ: number; totalC: number }>()
    rows.forEach((r) => {
      const name = r.model_name || '未知'
      const m = byModel.get(name) ?? { quota: b.buckets.map(() => 0), count: b.buckets.map(() => 0), totalQ: 0, totalC: 0 }
      const i = b.idx(r.created_at)
      if (i >= 0 && i < b.buckets.length) { m.quota[i] += Number(r.quota) || 0; m.count[i] += Number(r.count) || 0 }
      m.totalQ += Number(r.quota) || 0; m.totalC += Number(r.count) || 0
      byModel.set(name, m)
    })
    const ranked = [...byModel.entries()].sort((a, c) => c[1].totalQ - a[1].totalQ)
    const top = ranked.slice(0, TOP_SERIES), rest = ranked.slice(TOP_SERIES)
    const merge = (k: 'quota' | 'count') => rest.reduce((acc, [, m]) => acc.map((v, i) => v + m[k][i]), b.buckets.map(() => 0))
    const quotaSeries: Series[] = top.map(([n, m]) => ({ name: n, values: m.quota }))
    const countSeries: Series[] = top.map(([n, m]) => ({ name: n, values: m.count }))
    if (rest.length) { quotaSeries.push({ name: `其他 ${rest.length} 个`, values: merge('quota') }); countSeries.push({ name: `其他 ${rest.length} 个`, values: merge('count') }) }
    const byCount = [...byModel.entries()].sort((a, c) => c[1].totalC - a[1].totalC)
    return { labels: b.labels, quotaSeries, countSeries, share: byCount.slice(0, TOP_SERIES).map(([name, m]) => ({ name, value: m.totalC })).concat(byCount.length > TOP_SERIES ? [{ name: '其他', value: byCount.slice(TOP_SERIES).reduce((s, [, m]) => s + m.totalC, 0) }] : []), rank: byCount.slice(0, 10).map(([name, m]) => ({ name, value: m.totalC, sub: fmtQuota(m.totalQ) })) }
  }, [rows, filters])

  const exportCsv = () => {
    if (!rows.length) return
    const lines = [csvLine(['时间', ...(admin ? ['用户'] : []), '模型', '次数', '费用(USD)', 'Tokens', '缓存读取', '缓存写入'])]
    rows.forEach((r) => lines.push(csvLine([new Date(r.created_at * 1000).toLocaleString(), ...(admin ? [r.username ?? ''] : []), r.model_name, r.count, ((Number(r.quota) || 0) / 500000).toFixed(6), r.token_used, r.cache_read_tokens ?? 0, r.cache_creation_tokens ?? 0])))
    downloadCsv(`model-usage-${filters.start}-${filters.end}.csv`, lines)
    toast(`已导出 ${rows.length} 行（本地生成）`)
  }

  const cards = [
    { k: '总次数', v: compact(stats.count), d: '统计次数' }, { k: '总费用', v: fmtQuota(stats.quota), d: '统计额度' },
    { k: '总 Tokens', v: compact(stats.tokens), d: '统计 Tokens' }, { k: '缓存读取', v: compact(stats.cacheRead), d: 'Tokens' },
    { k: '缓存写入', v: compact(stats.cacheWrite), d: 'Tokens' }, { k: '平均 RPM', v: String(safe(stats.count)), d: '每分钟请求' },
    { k: '平均 TPM', v: compact(safe(stats.tokens)), d: '每分钟 Tokens' },
  ]
  const gLabel = GRANULARITIES.find((g) => g.value === filters.granularity)?.label
  return (
    <div className="stack">
      <div className="row-wrap">
        <span className="small muted">{fmtRange(filters)} · 粒度 {gLabel}{admin && filters.username ? ` · 用户 ${filters.username}` : ''}{filters.model ? ` · 模型含「${filters.model}」` : ''}</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => setFOpen(true)}><Icon name="search" />筛选</button>
        <button className="btn btn-sm" onClick={() => setPOpen(true)}><Icon name="settings" />图表偏好</button>
        <button className="btn btn-sm" onClick={exportCsv} disabled={!rows.length}><Icon name="download" />导出</button>
        <button className="btn btn-sm btn-ghost btn-icon" onClick={q.reload} aria-label="刷新"><Icon name="refresh" /></button>
      </div>
      <div className="dash-cards" role="group" aria-label="统计卡片" aria-busy={q.loading}>
        {cards.map((c) => <div key={c.k} role="group" aria-label={c.k}><div className="k">{c.k}</div><div className="v" title={c.v}>{q.loading ? '…' : q.error ? '--' : c.v}</div><div className="d">{c.d}</div></div>)}
      </div>
      <PerformancePanel compact />
      {q.loading ? <Loading rows={6} /> : q.error ? <ErrorState message={q.error} onRetry={q.reload} /> : <>
        <section className="card"><div className="card-head"><h2>消耗分布</h2><span className="spacer" /><span className="xs muted">{prefs.consumptionDistributionChart === 'area' ? '面积图' : '柱状图'} · 总计 {fmtQuota(stats.quota)}</span></div><div className="card-body stack-sm">
          {!rows.length ? <Empty title="该时间段无数据" /> : <>
            <TrendChart labels={chart.labels} series={chart.quotaSeries} kind={prefs.consumptionDistributionChart} format={(n) => fmtQuota(n)} ariaLabel="按模型的消耗分布" />
            <Legend items={chart.quotaSeries.map((s) => ({ name: s.name }))} />
          </>}
        </div></section>
        <section className="card"><div className="card-head"><h2>模型分析</h2><span className="spacer" />
          <Seg label="模型分析视图" value={tab} onChange={setTab} options={[{ value: 'trend', label: '调用趋势' }, { value: 'proportion', label: '次数占比' }, { value: 'top', label: '次数排行' }]} />
        </div><div className="card-body">
          {!rows.length ? <Empty title="暂无模型调用" /> : tab === 'trend' ? <div className="stack-sm"><TrendChart labels={chart.labels} series={chart.countSeries} kind="line" ariaLabel="各模型调用次数趋势" /><Legend items={chart.countSeries.map((s) => ({ name: s.name }))} /></div>
            : tab === 'proportion' ? <div className="ch-share"><Donut data={chart.share} centerLabel="调用次数" /><Legend items={chart.share.map((d) => ({ name: d.name, value: `${compact(d.value)} · ${stats.count ? ((d.value / stats.count) * 100).toFixed(1) : 0}%` }))} /></div>
              : <RankBars rows={chart.rank} />}
        </div></section>
      </>}
      <FiltersDialog open={fOpen} onClose={() => setFOpen(false)} value={filters} prefs={prefs} admin={admin} models={models} onApply={setFilters} />
      <PrefsDialog open={pOpen} onClose={() => setPOpen(false)} prefs={prefs} onSave={(p) => { setPrefs(p); setTab(p.modelAnalyticsChart) }} />
    </div>
  )
}
