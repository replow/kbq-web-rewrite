// Shared pieces for the data dashboard (rc.52 features/dashboard): time range +
// granularity, persisted chart preferences, filter / preference dialogs,
// performance summary and quota-data helpers.
import { useState } from 'react'
import { useApi } from '../../hooks'
import { Dialog, Field, Loading } from '../../components/ui'
import { Icon } from '../../components/Icon'
import type { Granularity } from '../../components/charts'

/* ---------- types (rc.52 dashboard/types.ts) ---------- */
export interface QuotaDataItem { id?: number; user_id?: number; username?: string; model_name?: string; created_at: number; cache_read_tokens?: number; cache_creation_tokens?: number; token_used?: number; count?: number; quota?: number }
export interface DashFilters { start: number; end: number; granularity: Granularity; username: string; model: string }
export interface ChartPrefs { consumptionDistributionChart: 'bar' | 'area'; modelAnalyticsChart: 'trend' | 'proportion' | 'top'; defaultTimeRangeDays: number; defaultTimeGranularity: Granularity }

/* ---------- constants (rc.52 dashboard/constants.ts) ---------- */
export const PREFS_KEY = 'dashboard_models_chart_preferences'
export const GRANULARITY_KEY = 'data_export_default_time'
export const RANGE_PRESETS = [{ days: 1, label: '1 天' }, { days: 7, label: '7 天' }, { days: 14, label: '14 天' }, { days: 29, label: '29 天' }]
export const GRANULARITIES: { value: Granularity; label: string }[] = [{ value: 'hour', label: '小时' }, { value: 'day', label: '天' }, { value: 'week', label: '周' }]
export const DEFAULT_PREFS: ChartPrefs = { consumptionDistributionChart: 'bar', modelAnalyticsChart: 'trend', defaultTimeRangeDays: 1, defaultTimeGranularity: 'hour' }
const isGran = (v: unknown): v is Granularity => v === 'hour' || v === 'day' || v === 'week'

export function loadPrefs(): ChartPrefs {
  const legacy = localStorage.getItem(GRANULARITY_KEY)
  const fallback = { ...DEFAULT_PREFS, defaultTimeGranularity: isGran(legacy) ? legacy : DEFAULT_PREFS.defaultTimeGranularity }
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null') as Partial<ChartPrefs> | null
    if (!p) return fallback
    return {
      consumptionDistributionChart: p.consumptionDistributionChart === 'area' || p.consumptionDistributionChart === 'bar' ? p.consumptionDistributionChart : fallback.consumptionDistributionChart,
      modelAnalyticsChart: p.modelAnalyticsChart === 'trend' || p.modelAnalyticsChart === 'proportion' || p.modelAnalyticsChart === 'top' ? p.modelAnalyticsChart : fallback.modelAnalyticsChart,
      defaultTimeRangeDays: RANGE_PRESETS.some((r) => r.days === p.defaultTimeRangeDays) ? p.defaultTimeRangeDays! : fallback.defaultTimeRangeDays,
      defaultTimeGranularity: isGran(p.defaultTimeGranularity) ? p.defaultTimeGranularity : fallback.defaultTimeGranularity,
    }
  } catch { return fallback }
}
export function savePrefs(p: ChartPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  localStorage.setItem(GRANULARITY_KEY, p.defaultTimeGranularity)
}

export const nowSec = () => Math.floor(Date.now() / 1000)
export const granularityForDays = (d: number): Granularity => (d <= 1 ? 'hour' : d >= 29 ? 'week' : 'day')
export function rolling(days: number) { const end = nowSec(); return { start: end - days * 86400, end } }
export function defaultFilters(p: ChartPrefs = loadPrefs()): DashFilters { return { ...rolling(p.defaultTimeRangeDays), granularity: p.defaultTimeGranularity, username: '', model: '' } }
/** rc.52 buildQueryParams: start/end timestamps + default_time (+ username for admins). */
export const queryParams = (f: DashFilters, admin: boolean) => ({ start_timestamp: f.start, end_timestamp: f.end, default_time: f.granularity, ...(admin && f.username ? { username: f.username } : {}) })
export const presetOf = (f: DashFilters) => { const d = Math.round((f.end - f.start) / 86400); return RANGE_PRESETS.some((r) => r.days === d) ? d : null }

const toLocal = (ts: number) => { const d = new Date(ts * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
const fromLocal = (s: string) => Math.floor(new Date(s).getTime() / 1000)
export const fmtRange = (f: DashFilters) => `${toLocal(f.start).replace('T', ' ')} — ${toLocal(f.end).replace('T', ' ')}`

/** Filter dialog: quick range, custom range, granularity, admin-only username, client-side model filter. */
export function FiltersDialog({ open, onClose, value, prefs, admin, models, onApply, title = '模型分析筛选' }: {
  open: boolean; onClose: () => void; value: DashFilters; prefs: ChartPrefs; admin: boolean; models?: string[]
  onApply: (f: DashFilters) => void; title?: string
}) {
  const [f, setF] = useState(value)
  const [err, setErr] = useState('')
  const [lastOpen, setLastOpen] = useState(false)
  if (open && !lastOpen) { setLastOpen(true); setF(value); setErr('') }
  if (!open && lastOpen) setLastOpen(false)
  const sel = presetOf(f)
  const apply = () => {
    if (!(f.start > 0) || !(f.end > 0)) return setErr('请选择开始与结束时间')
    if (f.end <= f.start) return setErr('结束时间必须晚于开始时间')
    onApply({ ...f, username: f.username.trim(), model: f.model.trim() }); onClose()
  }
  const reset = () => { onApply(defaultFilters(prefs)); onClose() }
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><button className="btn" onClick={reset}><Icon name="refresh" />重置</button><button className="btn btn-primary" onClick={apply}>应用筛选</button></>}>
      <div className="stack">
        <div className="field"><span className="label">快捷范围</span>
          <div className="row-wrap" role="group" aria-label="快捷范围">{RANGE_PRESETS.map((r) => (
            <button key={r.days} type="button" className={`btn btn-sm${sel === r.days ? ' btn-primary' : ''}`} aria-pressed={sel === r.days}
              onClick={() => setF({ ...f, ...rolling(r.days), granularity: granularityForDays(r.days) })}>{r.label}</button>))}</div>
        </div>
        <div className="grid-2">
          <Field label="开始时间" htmlFor="df-start"><input id="df-start" className="input" type="datetime-local" value={toLocal(f.start)} onChange={(e) => e.target.value && setF({ ...f, start: fromLocal(e.target.value) })} /></Field>
          <Field label="结束时间" htmlFor="df-end"><input id="df-end" className="input" type="datetime-local" value={toLocal(f.end)} onChange={(e) => e.target.value && setF({ ...f, end: fromLocal(e.target.value) })} /></Field>
        </div>
        <Field label="时间粒度" htmlFor="df-gran"><select id="df-gran" className="select" value={f.granularity} onChange={(e) => setF({ ...f, granularity: e.target.value as Granularity })}>{GRANULARITIES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></Field>
        {models && <Field label="模型" htmlFor="df-model" hint="按模型名过滤已加载的数据（后端接口不支持模型参数，在本地筛选）。">
          <input id="df-model" className="input" list="df-models" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder="全部模型" />
          <datalist id="df-models">{models.map((m) => <option key={m} value={m} />)}</datalist></Field>}
        {admin && <Field label="用户名（仅管理员）" htmlFor="df-user" hint="留空查看全站数据。"><input id="df-user" className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="按用户名筛选" /></Field>}
        <p className="xs muted">原版看板接口只接受时间范围、粒度与用户名；分组 / 渠道维度请在「流量」分区或使用日志中筛选。</p>
        {err && <div className="err" role="alert">{err}</div>}
      </div>
    </Dialog>
  )
}

/** Persisted chart preferences (rc.52 models-chart-preferences). */
export function PrefsDialog({ open, onClose, prefs, onSave }: { open: boolean; onClose: () => void; prefs: ChartPrefs; onSave: (p: ChartPrefs) => void }) {
  const [p, setP] = useState(prefs)
  const [lastOpen, setLastOpen] = useState(false)
  if (open && !lastOpen) { setLastOpen(true); setP(prefs) }
  if (!open && lastOpen) setLastOpen(false)
  return (
    <Dialog open={open} onClose={onClose} title="图表偏好"
      footer={<><button className="btn" onClick={() => setP(DEFAULT_PREFS)}>恢复默认</button><button className="btn btn-primary" onClick={() => { savePrefs(p); onSave(p); onClose() }}>保存</button></>}>
      <div className="stack">
        <Field label="消耗分布图" htmlFor="pf-dist"><select id="pf-dist" className="select" value={p.consumptionDistributionChart} onChange={(e) => setP({ ...p, consumptionDistributionChart: e.target.value as ChartPrefs['consumptionDistributionChart'] })}><option value="bar">柱状图</option><option value="area">面积图</option></select></Field>
        <Field label="模型分析默认视图" htmlFor="pf-model"><select id="pf-model" className="select" value={p.modelAnalyticsChart} onChange={(e) => setP({ ...p, modelAnalyticsChart: e.target.value as ChartPrefs['modelAnalyticsChart'] })}><option value="trend">调用趋势</option><option value="proportion">调用次数占比</option><option value="top">调用次数排行</option></select></Field>
        <Field label="默认时间范围" htmlFor="pf-days"><select id="pf-days" className="select" value={p.defaultTimeRangeDays} onChange={(e) => setP({ ...p, defaultTimeRangeDays: Number(e.target.value) })}>{RANGE_PRESETS.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}</select></Field>
        <Field label="默认时间粒度" htmlFor="pf-gran"><select id="pf-gran" className="select" value={p.defaultTimeGranularity} onChange={(e) => setP({ ...p, defaultTimeGranularity: e.target.value as Granularity })}>{GRANULARITIES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></Field>
        <p className="xs muted">偏好保存在本浏览器（localStorage），不会上传。</p>
      </div>
    </Dialog>
  )
}

/* ---------- performance summary (GET /api/data/perf-metrics/summary?hours=24) ---------- */
interface PerfModel { model_name: string; success_rate: number; avg_latency_ms: number; avg_tps: number; request_count?: number }
interface PerfData { summary?: { success_rate: number; avg_latency_ms: number; avg_tps: number } | null; models?: PerfModel[] }
export const fmtPct = (v?: number) => (Number.isFinite(v) ? `${(v as number).toFixed(2)}%` : '—')
export const fmtLatency = (ms?: number) => (!ms || !Number.isFinite(ms) || ms <= 0 ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`)
export const fmtTps = (v?: number) => (!v || !Number.isFinite(v) || v <= 0 ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)}K t/s` : `${v.toFixed(v < 10 ? 2 : 1)} t/s`)
export const rateClass = (r?: number) => (!Number.isFinite(r) ? 'muted' : (r as number) >= 90 ? 'rate-ok' : (r as number) >= 70 ? 'rate-warn' : 'rate-bad')

export function PerformancePanel({ compact }: { compact?: boolean }) {
  const q = useApi<PerfData>('/api/data/perf-metrics/summary', { hours: 24 })
  const models = (q.data?.models ?? []).slice(0, 6)
  const s = q.data?.summary
  const body = q.loading ? <Loading rows={2} />
    : q.error ? <p className="small muted" role="status">性能数据暂不可用：{q.error}</p>
      : !models.length ? <p className="small muted" role="status">近 24 小时暂无性能数据。</p>
        : compact ? (
          <div className="perf-row">
            <span className="m"><span className="muted">成功率</span><b className={rateClass(s?.success_rate)}>{fmtPct(s?.success_rate)}</b></span>
            <span className="m"><span className="muted">平均延迟</span><b>{fmtLatency(s?.avg_latency_ms)}</b></span>
            <span className="m"><span className="muted">吞吐</span><b>{fmtTps(s?.avg_tps)}</b></span>
            {models.map((m) => <span key={m.model_name} className="badge"><span className="mono">{m.model_name}</span><span className={rateClass(m.success_rate)}>{fmtPct(m.success_rate)}</span></span>)}
          </div>
        ) : (
          <div className="stack-sm">
            <div className="perf-grid">
              <div><div className="xs muted">成功率</div><div className={`mono ${rateClass(s?.success_rate)}`}>{fmtPct(s?.success_rate)}</div></div>
              <div><div className="xs muted">平均延迟</div><div className="mono">{fmtLatency(s?.avg_latency_ms)}</div></div>
              <div><div className="xs muted">吞吐</div><div className="mono">{fmtTps(s?.avg_tps)}</div></div>
            </div>
            <div className="xs muted">流量最高的模型</div>
            <div className="perf-models">{models.map((m) => <div key={m.model_name}><span className="mono ellipsis">{m.model_name}</span><span className={`mono ${rateClass(m.success_rate)}`}>{fmtPct(m.success_rate)}</span></div>)}</div>
          </div>
        )
  if (compact) return <section className="card" aria-label="性能概览"><div className="card-body">{body}</div></section>
  return <section className="card"><div className="card-head"><h2>性能健康</h2><span className="spacer" /><span className="xs muted">近 24 小时</span></div><div className="card-body">{body}</div></section>
}

/** Download rows as a UTF-8 CSV with formula-injection guard (rc.52 usage-logs/lib/export.ts toCsvLine). */
export function csvLine(cells: (string | number | undefined | null)[]) {
  return cells.map((c) => { const t = String(c ?? ''); const s = /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? `'${t}` : t; return `"${s.replace(/"/g, '""')}"` }).join(',') + '\r\n'
}
export function downloadCsv(filename: string, lines: string[]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', ...lines], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url)
}
