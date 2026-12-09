/**
 * 超管系统页（系统信息 / 插件 / 请求处理）共享的小工具：
 * - useLoad：基于 AdminApi 的加载/错误/重载状态（AdminApi 抛错即视为失败，含 success:false）。
 * - 请求处理实例配置表单：按 rc.52 meta.configSchema（JSON Schema 子集）动态渲染；
 *   format=password 字段只写不回显，留空 = 保持原值（整表保存时原样带回服务端返回的不透明值）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Field, Switch } from '../../../components/ui'
import type { LocalizedText, RequestPluginConfigField, RequestPluginConfigSchema } from '../types'

export function errMsg(e: unknown, fallback = '操作失败'): string {
  if (e instanceof Error) return e.message || fallback
  if (typeof e === 'string') return e
  return fallback
}

/** 演示态或接口声明 simulated 时，写操作提示追加「演示」标注。 */
export function demoTag(mode: 'demo' | 'live', simulated?: boolean): string {
  return mode === 'demo' || simulated ? '（演示，未写入真实后端）' : ''
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    const id = ++seq.current
    setLoading(true)
    setError(null)
    try {
      const r = await fn()
      if (id === seq.current) setData(r)
    } catch (e) {
      if (id === seq.current) setError(errMsg(e, '加载失败'))
    } finally {
      if (id === seq.current) setLoading(false)
    }
  }, deps)
  useEffect(() => { void load() }, [load])
  return { data, loading, error, reload: load, setData }
}

export function fmtMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return `${m} 分 ${s} 秒`
}

/** 秒级时长 → “3 天 4 小时” */
export function fmtSpan(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—'
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60)
  if (d) return `${d} 天 ${h} 小时`
  if (h) return `${h} 小时 ${m} 分`
  return `${Math.max(m, 0)} 分钟`
}

export function fmtBytes(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0, v = n
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}

export function isHttpsUrl(s: string, allowHttp = false): boolean {
  try {
    const u = new URL(s.trim())
    return u.protocol === 'https:' || (allowHttp && u.protocol === 'http:')
  } catch {
    return false
  }
}

/** 本地化文本：优先中文，其次英文，最后任一 */
export function loc(t: LocalizedText | null | undefined, fallback = ''): string {
  if (!t) return fallback
  if (typeof t === 'string') return t
  return t.zh ?? t['zh-CN'] ?? t.zh_CN ?? t.en ?? Object.values(t)[0] ?? fallback
}

/* ---------------- 请求处理实例配置表单 ---------------- */
export type ConfigDraft = Record<string, string | boolean>

export const isConfigured = (v: unknown) => v !== undefined && v !== null && v !== '' && v !== false
const isSecret = (f: RequestPluginConfigField) => f.format === 'password'
const isLines = (f: RequestPluginConfigField) => f.type === 'array' && (!f.items || f.items.type === 'string' || f.items.type === 'number' || f.items.type === 'integer')

/** 实际值 → 表单草稿（字符串化）；密钥字段永远从空串开始 */
export function initConfigDraft(schema: RequestPluginConfigSchema | undefined, config: Record<string, unknown> = {}): ConfigDraft {
  const d: ConfigDraft = {}
  for (const [k, f] of Object.entries(schema?.properties ?? {})) {
    const v = config[k] ?? f.default
    if (isSecret(f)) d[k] = ''
    else if (f.type === 'boolean') d[k] = v === true
    else if (isLines(f)) d[k] = Array.isArray(v) ? v.map(String).join('\n') : ''
    else if (f.type === 'array' || f.type === 'object') d[k] = v === undefined || v === null ? '' : JSON.stringify(v, null, 2)
    else d[k] = v === undefined || v === null ? '' : String(v)
  }
  return d
}

const visible = (f: RequestPluginConfigField, draft: ConfigDraft) =>
  !f.visibleWhen || Object.entries(f.visibleWhen).every(([k, vals]) => vals.map(String).includes(String(draft[k])))

/** 草稿 → 提交值与错误。密钥字段留空时沿用 prev 中服务端返回的值（不回显、不修改）。 */
export function buildConfig(schema: RequestPluginConfigSchema | undefined, draft: ConfigDraft, prev: Record<string, unknown> = {}): { value: Record<string, unknown>; errors: Record<string, string> } {
  const value: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  const required = new Set(schema?.required ?? [])
  for (const [k, f] of Object.entries(schema?.properties ?? {})) {
    const title = loc(f.title, k)
    const raw = draft[k]
    if (f.type === 'boolean') { value[k] = raw === true; continue }
    const s = typeof raw === 'string' ? raw.trim() : ''
    if (isSecret(f)) {
      if (s) value[k] = s
      else if (isConfigured(prev[k])) value[k] = prev[k]
      else if (required.has(k) && visible(f, draft)) errors[k] = `请填写${title}`
      continue
    }
    if (!s) { if (required.has(k) && visible(f, draft)) errors[k] = `请填写${title}`; continue }
    if (f.type === 'number' || f.type === 'integer') {
      const n = Number(s)
      if (!Number.isFinite(n) || (f.type === 'integer' && !Number.isInteger(n))) { errors[k] = `${title}必须是${f.type === 'integer' ? '整数' : '数字'}`; continue }
      if (f.minimum !== undefined && n < f.minimum) errors[k] = `${title}不能小于 ${f.minimum}`
      else if (f.maximum !== undefined && n > f.maximum) errors[k] = `${title}不能大于 ${f.maximum}`
      else value[k] = n
      continue
    }
    if (isLines(f)) {
      const items = s.split('\n').map((x) => x.trim()).filter(Boolean)
      const num = f.items?.type === 'number' || f.items?.type === 'integer'
      if (num && items.some((x) => !Number.isFinite(Number(x)))) { errors[k] = `${title}每行必须是数字`; continue }
      if (f.maxItems !== undefined && items.length > f.maxItems) { errors[k] = `${title}最多 ${f.maxItems} 项`; continue }
      if (f.minItems !== undefined && items.length < f.minItems) { errors[k] = `${title}至少 ${f.minItems} 项`; continue }
      value[k] = num ? items.map(Number) : items
      continue
    }
    if (f.type === 'array' || f.type === 'object' || f.format === 'json') {
      try {
        const j: unknown = JSON.parse(s)
        if (f.type === 'object' && (!j || typeof j !== 'object' || Array.isArray(j))) throw new Error('需要 JSON 对象')
        if (f.type === 'array' && !Array.isArray(j)) throw new Error('需要 JSON 数组')
        value[k] = j
      } catch (e) { errors[k] = `${title}：${errMsg(e, 'JSON 格式错误')}` }
      continue
    }
    if (f.enum) {
      const hit = f.enum.find((x) => String(x) === s)
      if (hit === undefined) errors[k] = `${title}取值无效`
      else value[k] = hit
      continue
    }
    if (f.minLength !== undefined && s.length < f.minLength) { errors[k] = `${title}至少 ${f.minLength} 个字符`; continue }
    if (f.maxLength !== undefined && s.length > f.maxLength) { errors[k] = `${title}最多 ${f.maxLength} 个字符`; continue }
    if (f.format === 'url' && !isHttpsUrl(s, true)) { errors[k] = `${title}必须是有效的网址`; continue }
    if (f.format === 'regex') { try { new RegExp(s) } catch { errors[k] = `${title}不是有效的正则表达式`; continue } }
    if (f.pattern) { try { if (!new RegExp(f.pattern).test(s)) { errors[k] = `${title}格式不正确`; continue } } catch { /* 服务端模式不可在浏览器解析时交给服务端校验 */ } }
    value[k] = s
  }
  return { value, errors }
}

export function ConfigForm({ schema, prev, draft, errors, onChange, idPrefix }: {
  schema: RequestPluginConfigSchema | undefined
  prev?: Record<string, unknown>
  draft: ConfigDraft
  errors: Record<string, string>
  onChange: (key: string, v: string | boolean) => void
  idPrefix: string
}) {
  const entries = Object.entries(schema?.properties ?? {})
  if (!entries.length) return <p className="small muted">该插件没有可配置项。</p>
  const required = new Set(schema?.required ?? [])
  return (
    <div className="stack">
      {entries.filter(([, f]) => visible(f, draft)).map(([k, f]) => {
        const id = `${idPrefix}-${k}`
        const title = loc(f.title, k)
        const help = loc(f.description)
        const v = draft[k]
        const sv = typeof v === 'string' ? v : ''
        const err = errors[k]
        if (f.type === 'boolean') {
          return <div key={k} className="field"><Switch id={id} checked={v === true} onChange={(x) => onChange(k, x)} label={title} />{help && <div className="hint">{help}</div>}</div>
        }
        if (isSecret(f)) {
          const set = isConfigured(prev?.[k])
          return (
            <Field key={k} label={<>{title} <span className={`badge ${set ? 'badge-ok' : 'badge-outline'}`}>{set ? '已配置' : '未配置'}</span></>} htmlFor={id} required={required.has(k) && !set} error={err}
              hint={`${help ? `${help} · ` : ''}只写字段，不会回显；留空则保持原值。`}>
              <input id={id} className="input mono" type="password" autoComplete="new-password" spellCheck={false} placeholder={set ? '已配置，输入新值以替换' : '未配置'} value={sv} onChange={(e) => onChange(k, e.target.value)} aria-invalid={!!err} />
            </Field>
          )
        }
        if (f.enum) {
          return (
            <Field key={k} label={title} htmlFor={id} required={required.has(k)} error={err} hint={help || undefined}>
              <select id={id} className="select" value={sv} onChange={(e) => onChange(k, e.target.value)} aria-invalid={!!err}>
                {!required.has(k) && <option value="">（不设置）</option>}
                {f.enum.map((o, i) => <option key={String(o)} value={String(o)}>{f.enumTitles?.[i] ? `${loc(f.enumTitles[i])}（${o}）` : String(o)}</option>)}
              </select>
            </Field>
          )
        }
        const multi = isLines(f) || f.type === 'array' || f.type === 'object' || f.format === 'textarea' || f.format === 'keywords' || f.format === 'json'
        const hint = [help, isLines(f) ? '每行一项' : '', f.type === 'object' || (f.type === 'array' && !isLines(f)) || f.format === 'json' ? 'JSON 格式' : ''].filter(Boolean).join(' · ')
        return (
          <Field key={k} label={title} htmlFor={id} required={required.has(k)} error={err} hint={hint || undefined}>
            {multi
              ? <textarea id={id} className={`textarea${f.type === 'object' || f.format === 'json' || f.type === 'array' ? ' mono' : ''}`} rows={4} spellCheck={false} value={sv} onChange={(e) => onChange(k, e.target.value)} aria-invalid={!!err} />
              : <input id={id} className={`input${f.type === 'number' || f.type === 'integer' ? ' num' : f.format === 'regex' || f.format === 'url' ? ' mono' : ''}`}
                  type={f.type === 'number' || f.type === 'integer' ? 'number' : f.format === 'url' ? 'url' : 'text'}
                  min={f.minimum} max={f.maximum} step={f.type === 'integer' ? 1 : undefined} maxLength={f.maxLength}
                  value={sv} onChange={(e) => onChange(k, e.target.value)} aria-invalid={!!err} />}
          </Field>
        )
      })}
    </div>
  )
}
