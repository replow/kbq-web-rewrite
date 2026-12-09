// Pricing helpers shared by /pricing and /pricing/:modelId (原站 features/pricing/lib/price.ts,
// billing-mode.ts, cache-pricing, tier-expr display).
// Price per 1M tokens (USD) = model_ratio * 2 * group_ratio; output = input * completion_ratio;
// cache read = input * cache_ratio; cache create = input * create_cache_ratio.
export interface PriceRow {
  model_name: string; vendor_id: number; quota_type: number; model_ratio: number; completion_ratio: number; model_price: number
  cache_ratio?: number | null; create_cache_ratio?: number | null; image_ratio?: number | null; audio_ratio?: number | null; audio_completion_ratio?: number | null
  enable_groups: string[]; tags: string; supported_endpoint_types: string[]; description?: string
  billing_mode?: string; billing_expr?: string; billing_usage_schema?: Record<string, unknown>
  context_length?: number; max_output_tokens?: number; knowledge_cutoff?: string; release_date?: string
}
export interface PricingData {
  data: PriceRow[]; vendors: { id: number; name: string; icon?: string; description?: string }[]
  group_ratio: Record<string, number>
  usable_group: Record<string, string | { desc: string; ratio: number }>
  supported_endpoint?: Record<string, string | { path?: string; method?: string }>
  auto_groups?: string[]
}
export const groupDesc = (v: PricingData['usable_group'][string] | undefined) => (typeof v === 'string' ? v : v?.desc ?? '')

export type PriceKind = 'input' | 'output' | 'cache' | 'create_cache' | 'image' | 'audio_input' | 'audio_output'

const has = (v: unknown) => v !== undefined && v !== null && Number.isFinite(Number(v))

/** USD per 1M tokens for a price kind; NaN when the ratio is not configured (原站 calculateTokenPrice). */
export function tokenPrice(r: PriceRow, kind: PriceKind, groupRatio = 1): number {
  const base = r.model_ratio * 2 * groupRatio
  switch (kind) {
    case 'input': return base
    case 'output': return base * r.completion_ratio
    case 'cache': return has(r.cache_ratio) ? base * Number(r.cache_ratio) : NaN
    case 'create_cache': return has(r.create_cache_ratio) ? base * Number(r.create_cache_ratio) : NaN
    case 'image': return has(r.image_ratio) ? base * Number(r.image_ratio) : NaN
    case 'audio_input': return has(r.audio_ratio) ? base * Number(r.audio_ratio) : NaN
    case 'audio_output': return has(r.audio_ratio) && has(r.audio_completion_ratio) ? base * Number(r.audio_ratio) * Number(r.audio_completion_ratio) : NaN
  }
}

/** Recharge conversion (原站 applyRechargeRate): price × priceRate / usdExchangeRate. */
export interface Recharge { on: boolean; priceRate: number; usdRate: number }
export function rechargeOf(status: Record<string, any>, on: boolean): Recharge {
  const priceRate = Math.max(Number(status?.price ?? 1) || 1, 0.001)
  const usdRate = Math.max(Number(status?.usd_exchange_rate ?? priceRate) || priceRate, 0.001)
  return { on, priceRate, usdRate }
}
export const applyRecharge = (v: number, rc?: Recharge) => (rc?.on ? (v * rc.priceRate) / rc.usdRate : v)

export function priceOf(r: PriceRow, groupRatio = 1, unit: 'M' | 'K' = 'M', rc?: Recharge) {
  const div = unit === 'K' ? 1000 : 1
  if (r.quota_type === 1) return { perCall: applyRecharge(r.model_price * groupRatio, rc) }
  const f = (k: PriceKind) => { const v = tokenPrice(r, k, groupRatio); return Number.isNaN(v) ? undefined : applyRecharge(v, rc) / div }
  return { input: f('input'), output: f('output'), cache: f('cache'), createCache: f('create_cache') }
}

export const fmtPrice = (v?: number) => (v === undefined || Number.isNaN(v) ? '—' : v === 0 ? '免费' : `$${v < 0.01 ? v.toFixed(4) : v.toFixed(v < 1 ? 3 : 2)}`)

export const isDynamic = (r: PriceRow) => r.billing_mode === 'tiered_expr' && !!r.billing_expr
export const isTask = (r: PriceRow) => !!r.billing_usage_schema && Object.keys(r.billing_usage_schema).length > 0
/** 原站 getBillingModeLabelKey */
export function billingModeLabel(r: PriceRow): string {
  if (isTask(r)) return '任务计费'
  if (isDynamic(r)) return '动态计费'
  if (r.quota_type === 0) return '按量计费'
  return '按次计费'
}

/* ---------------- tiered expression (display only) ---------------- */
// Visual-editor output (原站 tier-expr.ts generateExprFromVisualConfig):
//   cond ? tier("label", p * 2 + c * 8 + cr * 0.2) : tier("label2", ...)
// cond: `p|c|len <op> number` joined with &&. Unit costs are USD per 1M tokens.
export const EXPR_VARS: Record<string, string> = {
  p: '输入', c: '输出', cr: '缓存读取', cc: '缓存创建', cc1h: '缓存创建（1h）', cc12h: '缓存创建（12h）',
  img: '图片输入', img_o: '图片输出', img_cr: '图片缓存输入', ai: '音频输入', ao: '音频输出', len: '输入长度',
}
export interface ExprTier { label: string; condition: string; prices: { v: string; cost: number }[]; fixed?: number }

function splitTop(s: string, sep: string): [string, string] | null {
  let depth = 0, q = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '"') q = !q
    if (q) continue
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (depth === 0 && ch === sep) return [s.slice(0, i), s.slice(i + 1)]
  }
  return null
}
function parseTierCall(s: string): Omit<ExprTier, 'condition'> | null {
  const m = s.trim().match(/^tier\(\s*"([^"]*)"\s*,\s*([\s\S]+)\)$/)
  const body = m ? m[2] : s.trim()
  const fixed = body.match(/^fixed\(\s*([\d.]+)\s*\)$/)
  if (fixed) return { label: m?.[1] ?? '', prices: [], fixed: Number(fixed[1]) }
  const prices: ExprTier['prices'] = []
  for (const term of body.split('+')) {
    const t = term.trim().match(/^([a-z_0-9]+)\s*\*\s*([\d.eE+-]+)$/)
    if (!t || !(t[1] in EXPR_VARS)) return null
    prices.push({ v: t[1], cost: Number(t[2]) })
  }
  return { label: m?.[1] ?? '', prices }
}
/** Returns null for expressions outside the ordered-tier shape ("特殊计费表达式"). */
export function parseTierExpr(expr: string): ExprTier[] | null {
  const out: ExprTier[] = []
  let rest = expr.trim()
  for (let guard = 0; guard < 32 && rest; guard++) {
    const q = splitTop(rest, '?')
    if (!q) { const t = parseTierCall(rest); if (!t) return null; out.push({ ...t, condition: '' }); return out }
    const c = splitTop(q[1], ':')
    if (!c) return null
    const t = parseTierCall(c[0]); if (!t) return null
    const cond = q[0].trim()
    if (!/^[\w\s<>=&|.]+$/.test(cond)) return null
    out.push({ ...t, condition: cond })
    rest = c[1].trim()
    if (/^p \* 0 \+ c \* 0$/.test(rest)) return out
  }
  return out.length ? out : null
}
export const describeCondition = (c: string) =>
  c.replace(/\blen\b/g, '输入长度').replace(/\bp\b/g, '输入 tokens').replace(/\bc\b/g, '输出 tokens').replace(/&&/g, '且').replace(/\|\|/g, '或')
