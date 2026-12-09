// Formatting helpers. Quota units follow new-api: 500000 quota = $1 by default
// (QuotaPerUnit), configurable via /api/status `quota_per_unit`.
export const QUOTA_PER_UNIT = 500000

export function quotaToUSD(q: number, perUnit = QUOTA_PER_UNIT) {
  return q / perUnit
}

export function money(v: number, cur = '$') {
  if (!Number.isFinite(v)) return `${cur}0.00`
  const abs = Math.abs(v)
  const digits = abs !== 0 && abs < 0.01 ? 4 : 2
  return `${v < 0 ? '-' : ''}${cur}${abs.toFixed(digits)}`
}

export const fmtQuota = (q: number) => money(quotaToUSD(q))

export function compact(n: number) {
  if (!Number.isFinite(n)) return '0'
  const a = Math.abs(n)
  if (a >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (a >= 1e6) return (n / 1e6).toFixed(2) + 'M'
  if (a >= 1e4) return (n / 1e3).toFixed(1) + 'K'
  return String(Math.round(n * 100) / 100)
}

export function dt(ts?: number | null) {
  if (!ts || ts < 0) return '—'
  const d = new Date(ts < 1e12 ? ts * 1000 : ts)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function relTime(ts: number) {
  const s = Math.floor(Date.now() / 1000) - ts
  if (s < 60) return '刚刚'
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`
  return `${Math.floor(s / 86400)} 天前`
}

export function maskKey(k: string) {
  if (!k) return ''
  const s = k.startsWith('sk-') ? k : `sk-${k}`
  return s.length <= 12 ? s : `${s.slice(0, 7)}${'•'.repeat(8)}${s.slice(-4)}`
}

export const now = () => Math.floor(Date.now() / 1000)

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    ta.remove()
    return ok
  }
}

/** Uptime Kuma uptimeList values are ratios (0–1); tolerate percentages too. */
export const uptimePct = (v: number) => (Number.isFinite(v) ? `${(v <= 1 ? v * 100 : v).toFixed(2)}%` : '—')
