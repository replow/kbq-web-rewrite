// Dependency-free SVG charts for the console data pages (adapted from
// modules/user/charts.tsx): stacked bar / line trend, donut share, rank bars
// and a layered flow (Sankey-style) graph. All charts size to their container,
// expose focusable data points with readable labels, and use CSS variables only.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { compact } from '../lib/format'
import '../styles/console-data.css'

export const SERIES_COLORS = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)', 'var(--ch-4)', 'var(--ch-5)', 'var(--ch-6)', 'var(--ch-7)', 'var(--ch-8)']
export const seriesColor = (i: number) => SERIES_COLORS[i % SERIES_COLORS.length]

function useWidth<T extends HTMLElement>(min = 240) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => setW(Math.max(min, el.clientWidth))
    set()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [min])
  return [ref, w] as const
}

export interface Series { name: string; values: number[] }

/** Stacked bar / line / area trend. `labels` and every `values` array have equal length. */
export function TrendChart({ labels, series, height = 240, kind = 'bar', format = compact, ariaLabel }: {
  labels: string[]; series: Series[]; height?: number; kind?: 'bar' | 'line' | 'area'; format?: (n: number) => string; ariaLabel: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 52, r: 12, t: 12, b: 28 }
  const iw = width - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const n = labels.length
  const stacked = kind !== 'line'
  const totals = useMemo(() => labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0)), [labels, series])
  const max = useMemo(() => {
    const m = stacked ? Math.max(0, ...totals) : Math.max(0, ...series.flatMap((s) => s.values))
    if (m <= 0) return 1
    const mag = Math.pow(10, Math.floor(Math.log10(m)))
    return Math.ceil(m / mag) * mag
  }, [totals, series, stacked])
  const step = n > 0 ? iw / n : iw
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const cx = (i: number) => pad.l + step * i + step / 2
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 72))))
  const tid = useId()
  // cumulative baselines for stacked area
  const cum = useMemo(() => {
    const acc = labels.map(() => 0)
    return series.map((s) => s.values.map((v, i) => { const lo = acc[i]; acc[i] += v || 0; return [lo, acc[i]] as const }))
  }, [labels, series])

  return (
    <div className="ch" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="ch-grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="ch-axis">{format(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => i % labelEvery === 0 ? <text key={i} x={cx(i)} y={height - 8} textAnchor="middle" className="ch-axis">{l}</text> : null)}
        {kind === 'bar' && labels.map((_, i) => {
          let acc = 0
          const bw = Math.max(2, Math.min(28, step * 0.62))
          const x = pad.l + step * i + (step - bw) / 2
          return (
            <g key={i} opacity={hover === null || hover === i ? 1 : 0.45}>
              {series.map((s, si) => {
                const v = s.values[i] || 0
                if (!v) return null
                const y0 = y(acc); acc += v; const y1 = y(acc)
                return <rect key={si} x={x} y={y1} width={bw} height={Math.max(0, y0 - y1)} fill={seriesColor(si)} />
              })}
            </g>
          )
        })}
        {kind === 'area' && series.map((s, si) => {
          if (!n) return null
          const top = cum[si].map(([, hi], i) => `${i ? 'L' : 'M'}${cx(i)},${y(hi)}`).join(' ')
          const bottom = cum[si].map(([lo], i) => `L${cx(i)},${y(lo)}`).reverse().join(' ')
          return <path key={si} d={`${top} ${bottom} Z`} fill={seriesColor(si)} fillOpacity={0.35} stroke={seriesColor(si)} strokeWidth={1.25} />
        })}
        {kind === 'line' && series.map((s, si) => {
          const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${cx(i)},${y(v || 0)}`).join(' ')
          return <path key={si} d={d} fill="none" stroke={seriesColor(si)} strokeWidth={1.75} />
        })}
        {hover !== null && <line x1={cx(hover)} x2={cx(hover)} y1={pad.t} y2={pad.t + ih} className="ch-cursor" />}
        {labels.map((_, i) => (
          <rect key={i} x={pad.l + step * i} y={pad.t} width={step} height={ih} fill="transparent" tabIndex={0}
            aria-describedby={hover === i ? tid : undefined} aria-label={`${labels[i]}：${format(totals[i])}`}
            onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className="ch-hit" />
        ))}
      </svg>
      {hover !== null && (
        <div id={tid} role="tooltip" className="ch-tip" style={{ left: Math.min(width - 190, Math.max(0, cx(hover) - 95)) }}>
          <div className="ch-tip-title">{labels[hover]}</div>
          {series.map((s, si) => ({ s, si, v: s.values[hover] || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 6).map(({ s, si, v }) => (
            <div key={si} className="ch-tip-row"><span className="ch-swatch" style={{ background: seriesColor(si) }} /><span className="ch-tip-name">{s.name}</span><span className="mono">{format(v)}</span></div>
          ))}
          {stacked && series.length > 1 && <div className="ch-tip-row ch-tip-total"><span>合计</span><span className="mono">{format(totals[hover])}</span></div>}
        </div>
      )}
    </div>
  )
}

export function Legend({ items }: { items: { name: string; value?: ReactNode }[] }) {
  return (
    <ul className="ch-legend">
      {items.map((it, i) => <li key={it.name}><span className="ch-swatch" style={{ background: seriesColor(i) }} /><span className="ellipsis">{it.name}</span>{it.value !== undefined && <span className="muted mono">{it.value}</span>}</li>)}
    </ul>
  )
}

/** Donut share chart. */
export function Donut({ data, size = 168, format = compact, centerLabel }: { data: { name: string; value: number }[]; size?: number; format?: (n: number) => string; centerLabel: string }) {
  const total = data.reduce((a, b) => a + b.value, 0)
  const r = size / 2 - 14
  const c = 2 * Math.PI * r
  let off = 0
  return (
    <svg className="ch-donut" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
      aria-label={`${centerLabel}占比：` + data.map((d) => `${d.name} ${total ? ((d.value / total) * 100).toFixed(1) : 0}%`).join('，')}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="ch-donut-track" strokeWidth={16} />
      {total > 0 && data.map((d, i) => {
        const len = (d.value / total) * c
        const el = <circle key={d.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={seriesColor(i)} strokeWidth={16} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        off += len
        return el
      })}
      <text x="50%" y="47%" textAnchor="middle" className="ch-donut-value">{format(total)}</text>
      <text x="50%" y="60%" textAnchor="middle" className="ch-axis">{centerLabel}</text>
    </svg>
  )
}

/** Horizontal rank bars. */
export function RankBars({ rows, format = compact }: { rows: { name: string; value: number; sub?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ol className="ch-rank">
      {rows.map((r, i) => (
        <li key={r.name}>
          <span className="ch-rank-idx">{i + 1}</span>
          <div className="ch-rank-main">
            <div className="ch-rank-line"><span className="ellipsis" title={r.name}>{r.name}</span><span className="mono">{format(r.value)}</span></div>
            <div className="ch-rank-track"><div style={{ width: `${(r.value / max) * 100}%`, background: seriesColor(i) }} /></div>
            {r.sub && <div className="xs muted">{r.sub}</div>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export type Granularity = 'hour' | 'day' | 'week'
/** Align timestamps (seconds) into local hour/day/week buckets between start and end. */
export function bucketize(start: number, end: number, gran: Granularity) {
  const size = gran === 'hour' ? 3600 : gran === 'day' ? 86400 : 86400 * 7
  const offset = new Date().getTimezoneOffset() * 60
  const align = (t: number) => (gran === 'hour' ? Math.floor(t / size) * size : Math.floor((t - offset) / size) * size + offset)
  const first = align(start)
  const buckets: number[] = []
  for (let t = first; t <= end && buckets.length < 2000; t += size) buckets.push(t)
  const idx = (t: number) => Math.floor((align(t) - first) / size)
  const p = (x: number) => String(x).padStart(2, '0')
  const fmt = (t: number) => { const d = new Date(t * 1000); return gran === 'hour' ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}时` : `${p(d.getMonth() + 1)}-${p(d.getDate())}` }
  return { buckets, labels: buckets.map(fmt), idx }
}

/* ---------------- layered flow graph ---------------- */
export interface FlowNode { id: string; label: string; stage: number; value: number }
export interface FlowLink { source: string; target: string; value: number }

/**
 * Sankey-style layered graph. Nodes are placed in columns by `stage`, sized by
 * value; links are bands whose width follows the link value. Hovering or
 * focusing a node highlights its links; activating it calls onSelect.
 */
export function FlowGraph({ nodes, links, stages, format = compact, ariaLabel, selected, onSelect }: {
  nodes: FlowNode[]; links: FlowLink[]; stages: string[]; format?: (n: number) => string; ariaLabel: string
  selected?: string | null; onSelect?: (id: string | null) => void
}) {
  const [ref, width] = useWidth<HTMLDivElement>(stages.length * 150)
  const [hover, setHover] = useState<string | null>(null)
  const focus = hover ?? selected ?? null
  const nodeW = 10, gap = 10, padT = 22, labelW = 120
  const cols = stages.map((_, s) => nodes.filter((n) => n.stage === s).sort((a, b) => b.value - a.value))
  const maxColN = Math.max(1, ...cols.map((c) => c.length))
  const height = Math.max(220, Math.min(720, maxColN * 34 + padT + 10))
  const colTotal = cols.map((c) => c.reduce((a, n) => a + n.value, 0))
  const usable = height - padT - 10
  const scale = Math.min(...cols.map((c, i) => (c.length ? (usable - gap * (c.length - 1)) / Math.max(1, colTotal[i]) : Infinity)))
  const k = Number.isFinite(scale) ? scale : 1
  const xs = stages.map((_, i) => (stages.length === 1 ? 0 : (i * (width - labelW - nodeW)) / (stages.length - 1)))
  const pos = new Map<string, { x: number; y: number; h: number; n: FlowNode }>()
  cols.forEach((c, i) => {
    let yy = padT
    c.forEach((n) => { const h = Math.max(2, n.value * k); pos.set(n.id, { x: xs[i], y: yy, h, n }); yy += h + gap })
  })
  const outOff = new Map<string, number>(), inOff = new Map<string, number>()
  const sortedLinks = links.slice().sort((a, b) => (pos.get(a.target)?.y ?? 0) - (pos.get(b.target)?.y ?? 0))
  const paths = sortedLinks.map((l) => {
    const s = pos.get(l.source), t = pos.get(l.target)
    if (!s || !t) return null
    const w = Math.max(1, l.value * k)
    const so = outOff.get(l.source) ?? 0, to = inOff.get(l.target) ?? 0
    outOff.set(l.source, so + w); inOff.set(l.target, to + w)
    const x0 = s.x + nodeW, x1 = t.x, y0 = s.y + so + w / 2, y1 = t.y + to + w / 2, xm = (x0 + x1) / 2
    const on = !focus || l.source === focus || l.target === focus
    return <path key={`${l.source}>${l.target}`} d={`M${x0},${y0} C${xm},${y0} ${xm},${y1} ${x1},${y1}`} fill="none" stroke={seriesColor(s.n.stage)} strokeWidth={w}
      strokeOpacity={on ? 0.38 : 0.06}><title>{`${s.n.label} → ${t.n.label}：${format(l.value)}`}</title></path>
  })
  const related = (id: string) => !focus || id === focus || links.some((l) => (l.source === focus && l.target === id) || (l.target === focus && l.source === id))
  return (
    <div className="ch ch-flow-wrap" ref={ref}>
      <svg width={width} height={height} role="group" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {stages.map((s, i) => <text key={s} x={xs[i]} y={12} className="ch-axis">{s}</text>)}
        {paths}
        {[...pos.values()].map(({ x, y, h, n }) => (
          <g key={n.id} opacity={related(n.id) ? 1 : 0.35} className="ch-flow-node" tabIndex={0} role="button"
            aria-pressed={selected === n.id} aria-label={`${stages[n.stage]} ${n.label}：${format(n.value)}`}
            onMouseEnter={() => setHover(n.id)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}
            onClick={() => onSelect?.(selected === n.id ? null : n.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(selected === n.id ? null : n.id) } }}>
            <rect x={x} y={y} width={nodeW} height={h} fill={seriesColor(n.stage)} rx={2} />
            <text x={x + nodeW + 4} y={y + Math.min(h, 24) / 2 + 4} className="ch-flow-label">{n.label.length > 16 ? n.label.slice(0, 15) + '…' : n.label}<tspan className="ch-axis"> {format(n.value)}</tspan></text>
          </g>
        ))}
      </svg>
    </div>
  )
}
