/**
 * 无依赖 SVG 图表：折线/面积、堆叠柱、横向条形、环形占比。
 * - 宽度自适应（ResizeObserver），键盘可聚焦数据点，tooltip 可读。
 * - 空数据显示零值轴而不是 NaN。
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatCompact } from './format';

export const SERIES_COLORS = ['var(--kbq-u-c1)', 'var(--kbq-u-c2)', 'var(--kbq-u-c3)', 'var(--kbq-u-c4)', 'var(--kbq-u-c5)', 'var(--kbq-u-c6)', 'var(--kbq-u-c7)', 'var(--kbq-u-c8)'];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setW(Math.max(240, el.clientWidth));
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface Series {
  name: string;
  values: number[];
}

/** 堆叠柱 / 折线 二合一；labels 与 values 等长 */
export function TrendChart({ labels, series, height = 240, kind = 'bar', format = formatCompact, ariaLabel }: { labels: string[]; series: Series[]; height?: number; kind?: 'bar' | 'line'; format?: (n: number) => string; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 44, r: 12, t: 12, b: 28 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const n = labels.length;
  const totals = useMemo(() => labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0)), [labels, series]);
  const max = useMemo(() => {
    const m = kind === 'bar' ? Math.max(0, ...totals) : Math.max(0, ...series.flatMap((s) => s.values));
    if (m <= 0) return 1;
    const mag = Math.pow(10, Math.floor(Math.log10(m)));
    return Math.ceil(m / mag) * mag;
  }, [totals, series, kind]);
  const step = n > 0 ? iw / n : iw;
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const tid = useId();

  return (
    <div className="kbq-u-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="kbq-u-chart__grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="kbq-u-chart__axis">{format(t)}</text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % labelEvery === 0 ? (
            <text key={i} x={pad.l + step * i + step / 2} y={height - 8} textAnchor="middle" className="kbq-u-chart__axis">{l}</text>
          ) : null,
        )}
        {kind === 'bar' &&
          labels.map((_, i) => {
            let acc = 0;
            const bw = Math.max(2, Math.min(28, step * 0.62));
            const x = pad.l + step * i + (step - bw) / 2;
            return (
              <g key={i} opacity={hover === null || hover === i ? 1 : 0.45}>
                {series.map((s, si) => {
                  const v = s.values[i] || 0;
                  if (!v) return null;
                  const y0 = y(acc);
                  acc += v;
                  const y1 = y(acc);
                  return <rect key={si} x={x} y={y1} width={bw} height={Math.max(0, y0 - y1)} fill={SERIES_COLORS[si % SERIES_COLORS.length]} />;
                })}
              </g>
            );
          })}
        {kind === 'line' &&
          series.map((s, si) => {
            const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${pad.l + step * i + step / 2},${y(v || 0)}`).join(' ');
            return <path key={si} d={d} fill="none" stroke={SERIES_COLORS[si % SERIES_COLORS.length]} strokeWidth={1.75} />;
          })}
        {hover !== null && <line x1={pad.l + step * hover + step / 2} x2={pad.l + step * hover + step / 2} y1={pad.t} y2={pad.t + ih} className="kbq-u-chart__cursor" />}
        {labels.map((_, i) => (
          <rect
            key={i}
            x={pad.l + step * i}
            y={pad.t}
            width={step}
            height={ih}
            fill="transparent"
            tabIndex={0}
            aria-describedby={hover === i ? tid : undefined}
            aria-label={`${labels[i]}：${format(totals[i])}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            className="kbq-u-chart__hit"
          />
        ))}
      </svg>
      {hover !== null && (
        <div id={tid} role="tooltip" className="kbq-u-chart__tip" style={{ left: Math.min(width - 180, Math.max(0, pad.l + step * hover + step / 2 - 90)) }}>
          <div className="kbq-u-chart__tip-title">{labels[hover]}</div>
          {series
            .map((s, si) => ({ s, si, v: s.values[hover] || 0 }))
            .filter((x) => x.v > 0)
            .sort((a, b) => b.v - a.v)
            .slice(0, 6)
            .map(({ s, si, v }) => (
              <div key={si} className="kbq-u-chart__tip-row">
                <span className="kbq-u-swatch" style={{ background: SERIES_COLORS[si % SERIES_COLORS.length] }} />
                <span className="kbq-u-chart__tip-name">{s.name}</span>
                <span className="kbq-u-mono">{format(v)}</span>
              </div>
            ))}
          {kind === 'bar' && <div className="kbq-u-chart__tip-row kbq-u-chart__tip-total"><span>合计</span><span className="kbq-u-mono">{format(totals[hover])}</span></div>}
        </div>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { name: string; value?: ReactNode }[] }) {
  return (
    <ul className="kbq-u-legend">
      {items.map((it, i) => (
        <li key={it.name}>
          <span className="kbq-u-swatch" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
          <span>{it.name}</span>
          {it.value !== undefined && <span className="kbq-u-muted kbq-u-mono">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}

/** 环形占比 */
export function Donut({ data, size = 168, format = formatCompact, centerLabel }: { data: { name: string; value: number }[]; size?: number; format?: (n: number) => string; centerLabel: string }) {
  const total = data.reduce((a, b) => a + b.value, 0);
  const r = size / 2 - 14;
  const c = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="kbq-u-donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${centerLabel}占比：` + data.map((d) => `${d.name} ${total ? ((d.value / total) * 100).toFixed(1) : 0}%`).join('，')}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="kbq-u-donut__track" strokeWidth={16} />
        {total > 0 &&
          data.map((d, i) => {
            const len = (d.value / total) * c;
            const el = <circle key={d.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={16} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />;
            off += len;
            return el;
          })}
        <text x="50%" y="47%" textAnchor="middle" className="kbq-u-donut__value">{format(total)}</text>
        <text x="50%" y="60%" textAnchor="middle" className="kbq-u-chart__axis">{centerLabel}</text>
      </svg>
    </div>
  );
}

/** 横向排行条 */
export function RankBars({ rows, format = formatCompact }: { rows: { name: string; value: number; sub?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="kbq-u-rank">
      {rows.map((r, i) => (
        <li key={r.name} className="kbq-u-rank__row">
          <span className="kbq-u-rank__idx">{i + 1}</span>
          <div className="kbq-u-rank__main">
            <div className="kbq-u-rank__line">
              <span className="kbq-u-rank__name" title={r.name}>{r.name}</span>
              <span className="kbq-u-mono">{format(r.value)}</span>
            </div>
            <div className="kbq-u-rank__track">
              <div className="kbq-u-rank__bar" style={{ width: `${(r.value / max) * 100}%`, background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
            </div>
            {r.sub && <div className="kbq-u-rank__sub kbq-u-muted">{r.sub}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 时间分桶工具 */
export function bucketize<T extends { t: number }>(points: T[], start: number, end: number, gran: 'hour' | 'day' | 'week') {
  const size = gran === 'hour' ? 3600 : gran === 'day' ? 86400 : 86400 * 7;
  const offset = new Date().getTimezoneOffset() * 60;
  const align = (t: number) => (gran === 'hour' ? Math.floor(t / size) * size : Math.floor((t - offset) / size) * size + offset);
  const first = align(start);
  const buckets: number[] = [];
  for (let t = first; t <= end; t += size) buckets.push(t);
  const idx = (t: number) => Math.floor((align(t) - first) / size);
  const fmt = (t: number) => {
    const d = new Date(t * 1000);
    const p = (x: number) => String(x).padStart(2, '0');
    return gran === 'hour' ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}时` : `${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  return { buckets, labels: buckets.map(fmt), idx, points };
}
