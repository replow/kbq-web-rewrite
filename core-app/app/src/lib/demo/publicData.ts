// Demo-only generated data for public pages: /api/rankings snapshot and /api/perf-metrics(/summary).
// Deterministic (seeded by model name) so reloads look stable. Every payload carries `demo: true`
// and the pages label it as 演示数据. Nothing here is used in api mode.
import * as S from './seed'

type Resp = { success: boolean; message?: string; data?: any }
const ok = (data: any): Resp => ({ success: true, message: '', data })

function seed(str: string) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
function rng(s: number) { return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const vendorName = (id: number) => (S.VENDORS as any[]).find((v) => v.id === id)?.name ?? '未知'
const NOW = () => Math.floor(Date.now() / 1000)

const PERIOD = { today: { buckets: 24, step: 3600, mult: 1 }, week: { buckets: 7, step: 86400, mult: 7 }, month: { buckets: 30, step: 86400, mult: 30 }, year: { buckets: 12, step: 86400 * 30, mult: 365 } } as const

export function demoRankings(periodRaw: string): Resp {
  const period = (periodRaw in PERIOD ? periodRaw : 'week') as keyof typeof PERIOD
  const p = PERIOD[period]
  const token = S.PRICING.filter((m) => m.quota_type === 0)
  const rows = token.map((m) => {
    const r = rng(seed(m.model_name + period))
    return { model_name: m.model_name, vendor: vendorName(m.vendor_id), total_tokens: Math.floor((2e7 + r() * 1.6e8) * p.mult), growth_pct: Math.round((r() * 80 - 30) * 10) / 10, prevJitter: Math.floor(r() * 5) - 2 }
  }).sort((a, b) => b.total_tokens - a.total_tokens)
  const total = rows.reduce((s, x) => s + x.total_tokens, 0) || 1
  const models = rows.map((x, i) => {
    const prev = Math.max(1, i + 1 + x.prevJitter)
    return { rank: i + 1, previous_rank: i === rows.length - 1 ? undefined : prev, model_name: x.model_name, vendor: x.vendor, category: 'all', total_tokens: x.total_tokens, share: x.total_tokens / total, growth_pct: x.growth_pct }
  })
  const vmap = new Map<string, { total: number; models: number; top: string; growth: number }>()
  for (const m of models) {
    const v = vmap.get(m.vendor) ?? { total: 0, models: 0, top: m.model_name, growth: 0 }
    v.total += m.total_tokens; v.models += 1; v.growth += m.growth_pct
    vmap.set(m.vendor, v)
  }
  const vendors = [...vmap.entries()].sort((a, b) => b[1].total - a[1].total).map(([vendor, v], i) => ({ rank: i + 1, vendor, total_tokens: v.total, share: v.total / total, growth_pct: Math.round((v.growth / v.models) * 10) / 10, models_count: v.models, top_model: v.top }))
  const movers = models.filter((m) => m.previous_rank && m.previous_rank > m.rank).map((m) => ({ model_name: m.model_name, vendor: m.vendor, rank_delta: m.previous_rank! - m.rank, current_rank: m.rank, growth_pct: m.growth_pct })).sort((a, b) => b.rank_delta - a.rank_delta).slice(0, 5)
  const droppers = models.filter((m) => m.previous_rank && m.previous_rank < m.rank).map((m) => ({ model_name: m.model_name, vendor: m.vendor, rank_delta: m.previous_rank! - m.rank, current_rank: m.rank, growth_pct: m.growth_pct })).sort((a, b) => a.rank_delta - b.rank_delta).slice(0, 5)
  const end = NOW()
  const label = (ts: number) => { const d = new Date(ts * 1000); return period === 'today' ? `${String(d.getHours()).padStart(2, '0')}:00` : period === 'year' ? `${d.getMonth() + 1}月` : `${d.getMonth() + 1}/${d.getDate()}` }
  const top = models.slice(0, 6)
  const points: any[] = []
  const vpoints: any[] = []
  for (let b = 0; b < p.buckets; b++) {
    const ts = end - (p.buckets - 1 - b) * p.step
    const iso = new Date(ts * 1000).toISOString()
    const bucket: Record<string, number> = {}
    for (const m of models) {
      const r = rng(seed(m.model_name + period + b))
      const t = Math.floor((m.total_tokens / p.buckets) * (0.6 + r() * 0.8))
      if (top.includes(m)) points.push({ ts: iso, label: label(ts), model: m.model_name, vendor: m.vendor, tokens: t })
      bucket[m.vendor] = (bucket[m.vendor] ?? 0) + t
    }
    const bt = Object.values(bucket).reduce((s, x) => s + x, 0) || 1
    for (const [vendor, t] of Object.entries(bucket)) vpoints.push({ ts: iso, label: label(ts), vendor, share: t / bt, tokens: t })
  }
  return ok({
    demo: true, models, vendors, top_movers: movers, top_droppers: droppers,
    models_history: { points, models: top.map((m) => ({ name: m.model_name, vendor: m.vendor, total: m.total_tokens })), buckets: p.buckets },
    vendor_share_history: { points: vpoints, vendors: vendors.map((v) => ({ name: v.vendor, total: v.total_tokens, share: v.share })), buckets: p.buckets },
  })
}

function perfFor(name: string, group = '') {
  const r = rng(seed(name + group))
  return { avg_latency_ms: Math.round(600 + r() * 2400), avg_ttft_ms: Math.round(200 + r() * 900), success_rate: Math.round((97 + r() * 3) * 100) / 100, avg_tps: Math.round((25 + r() * 90) * 10) / 10 }
}
function series(name: string, hours: number, group = '') {
  const end = Math.floor(NOW() / 3600) * 3600
  const base = perfFor(name, group)
  return Array.from({ length: hours }, (_, i) => {
    const r = rng(seed(`${name}${group}${i}`))
    const sr = Math.min(100, Math.round((base.success_rate - 1.5 + r() * 2.5) * 100) / 100)
    return { ts: end - (hours - 1 - i) * 3600, avg_ttft_ms: Math.round(base.avg_ttft_ms * (0.7 + r() * 0.6)), avg_latency_ms: Math.round(base.avg_latency_ms * (0.7 + r() * 0.6)), success_rate: r() < 0.06 ? Math.round((90 + r() * 6) * 100) / 100 : sr, avg_tps: Math.round(base.avg_tps * (0.8 + r() * 0.4) * 10) / 10, request_count: Math.floor(50 + r() * 900) }
  })
}

export function demoPerfSummary(b: any): Resp {
  const hours = Math.min(168, Math.max(1, Number(b?.hours) || 24))
  const names: string[] = Array.isArray(b?.recent_model) ? b.recent_model : b?.recent_model ? [b.recent_model] : []
  const models = S.PRICING.filter((m) => m.quota_type === 0).map((m) => ({ model_name: m.model_name, ...perfFor(m.model_name) }))
  const recent: Record<string, { ts: number; success_rate: number }[]> = {}
  for (const n of names) recent[n] = series(n, 24).map((p) => ({ ts: p.ts, success_rate: p.success_rate }))
  const end = NOW()
  return ok({ demo: true, window_start: end - hours * 3600, window_end: end, models, recent_success_series: recent })
}

export function demoPerfMetrics(b: any): Resp {
  const name = String(b?.model ?? '')
  if (!name) return { success: false, message: 'model is required' }
  const m = S.PRICING.find((x) => x.model_name === name)
  if (!m || m.quota_type !== 0) return ok({ demo: true, summary: null, series: [], groups: [] })
  const hours = Math.min(168, Math.max(1, Number(b?.hours) || 24))
  const groups = m.enable_groups.map((g) => ({ group: g, ...perfFor(name, g), series: series(name, hours, g) }))
  return ok({ demo: true, summary: perfFor(name), series: series(name, hours), groups })
}

export function handleDemoPublicData(path: string, b: any): Resp | null {
  if (path === '/api/rankings') return demoRankings(String(b?.period ?? 'week'))
  if (path === '/api/perf-metrics/summary') return demoPerfSummary(b)
  if (path === '/api/perf-metrics') return demoPerfMetrics(b)
  return null
}
