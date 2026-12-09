/**
 * 渠道编辑抽屉的辅助对话框与规则（对齐 rc.52 features/channels 的非视觉契约）：
 * - 状态码高风险确认：lib/status-code-risk-guard.ts（504/524 改写为其他状态码视为高风险，仅对新增规则拦截）
 * - 透传警告：components/dialogs/passthrough-warning-dialog.tsx（请求体 / 请求头透传）
 * - 请求头透传：lib/header-passthrough.ts（header_override 中的 "*" 规则）
 * - 缺失模型确认：dialogs/missing-models-confirmation-dialog.tsx（模型映射中的请求模型不在模型列表）
 * - 批量模型映射：components/model-mapping-batch-dialog.tsx + lib/model-mapping-rules.ts
 * - 高级自定义编辑器：dialogs/advanced-custom-editor-dialog.tsx + lib/advanced-custom.ts（类型 58）
 */
import { useId, useMemo, useState } from 'react'
import { Dialog, Field, Seg, Switch } from '../../../components/ui'
import { Icon } from '../../../components/Icon'

/* ======================= 规则 ======================= */
const NON_REDIRECTABLE = new Set([504, 524])
const codeOf = (v: unknown): number | null => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  return /^[1-5]\d{2}$/.test(s) ? Number(s) : null
}
function riskyRedirects(json: string): string[] {
  if (!json?.trim()) return []
  let o: unknown
  try { o = JSON.parse(json) } catch { return [] }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return []
  const out: string[] = []
  for (const [k, v] of Object.entries(o)) {
    const from = codeOf(k), to = codeOf(v)
    if (from === null || to === null || !NON_REDIRECTABLE.has(from) || from === to) continue
    out.push(`${from} -> ${to}`)
  }
  return [...new Set(out)].sort()
}
/** 只拦截相对原值新增的高风险改写（原版 collectNewDisallowedStatusCodeRedirects） */
export function newRiskyRedirects(original: string, current: string): string[] {
  const old = new Set(riskyRedirects(original))
  return riskyRedirects(current).filter((x) => !old.has(x))
}

export const HEADER_PASSTHROUGH_KEY = '*'
export function headerPassthroughState(h: string): 'enabled' | 'disabled' | 'invalid' {
  const t = h.trim()
  if (!t) return 'disabled'
  try {
    const o = JSON.parse(t)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return 'invalid'
    return Object.keys(o).some((k) => k.trim() === HEADER_PASSTHROUGH_KEY) ? 'enabled' : 'disabled'
  } catch { return 'invalid' }
}
export function setHeaderPassthrough(h: string, on: boolean): string {
  if (headerPassthroughState(h) === 'invalid') return h
  const o = h.trim() ? (JSON.parse(h) as Record<string, unknown>) : {}
  const rest = Object.fromEntries(Object.entries(o).filter(([k]) => k.trim() !== HEADER_PASSTHROUGH_KEY))
  if (!on) return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : ''
  return JSON.stringify({ [HEADER_PASSTHROUGH_KEY]: true, ...rest }, null, 2)
}

/** 模型映射里请求模型名（键）不在模型列表中的条目 */
export function missingMappedModels(mapping: string, models: string[]): string[] {
  if (!mapping.trim()) return []
  try {
    const o = JSON.parse(mapping)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return []
    return Object.keys(o).map((k) => k.trim()).filter((k) => k && !models.includes(k))
  } catch { return [] }
}

export type MappingPair = { from: string; to: string }
type Rule = 'strip-suffix' | 'strip-prefix' | 'add-suffix' | 'add-prefix' | 'replace'
function derive(models: string[], direction: 'upstream' | 'request', rule: Rule, affix: string, find: string, replaceWith: string) {
  const seen = new Set<string>(), taken = new Set<string>()
  const pairs: MappingPair[] = [], unchanged: string[] = [], conflicts: string[] = []
  const affixes = affix.split(',').map((x) => x.trim()).filter(Boolean)
  for (const raw of models) {
    const m = raw.trim()
    if (!m || seen.has(m)) continue
    seen.add(m)
    let d = m
    if (rule === 'strip-prefix') { const p = affixes.find((a) => m.startsWith(a)); if (p) d = m.slice(p.length) }
    else if (rule === 'strip-suffix') { const s = affixes.find((a) => m.endsWith(a)); if (s) d = m.slice(0, -s.length) }
    else if (rule === 'add-prefix') d = `${affix}${m}`
    else if (rule === 'add-suffix') d = `${m}${affix}`
    else if (find) d = m.split(find).join(replaceWith)
    d = d.trim()
    if (!d || d === m) { unchanged.push(m); continue }
    const pair = direction === 'upstream' ? { from: d, to: m } : { from: m, to: d }
    if (taken.has(pair.from)) { conflicts.push(m); continue }
    taken.add(pair.from); pairs.push(pair)
  }
  return { pairs, unchanged, conflicts }
}
/** 合并到现有映射 JSON；现有映射不合法时返回 null */
export function mergeMapping(current: string, pairs: MappingPair[]): string | null {
  const map: Record<string, string> = {}
  if (current.trim()) {
    try {
      const o = JSON.parse(current)
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null
      for (const [k, v] of Object.entries(o)) { if (typeof v !== 'string') return null; map[k] = v }
    } catch { return null }
  }
  for (const p of pairs) map[p.from] = p.to
  return Object.keys(map).length ? JSON.stringify(map, null, 2) : ''
}

/* ======================= 状态码高风险确认 ======================= */
const RISK_CHECKS = [
  '我理解：504 / 524 表示上游已超时，请求可能已经在上游执行并计费。',
  '我理解：把它们改写为可重试的状态码会让网关重新发起请求，可能造成重复扣费或重复执行。',
  '我已确认上游具备幂等保护，或业务可以接受重复执行的后果。',
  '我会在开启后观察日志，发现异常时立即撤销这条规则。',
]
const RISK_TEXT = '我已了解风险并确认开启'

export function StatusCodeRiskDialog({ items, onCancel, onConfirm }: { items: string[]; onCancel: () => void; onConfirm: () => void }) {
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [text, setText] = useState('')
  const id = useId()
  const ok = checked.size === RISK_CHECKS.length && text.trim() === RISK_TEXT
  return (
    <Dialog open onClose={onCancel} title={<span className="row danger-text"><Icon name="info" />高风险操作确认</span>} wide
      footer={<><button className="btn" onClick={onCancel}>返回修改</button><button className="btn btn-danger" disabled={!ok} onClick={onConfirm}>我确认开启高风险重试</button></>}>
      <div className="stack">
        <div className="alert alert-warn" role="note"><Icon name="info" /><div>
          <p style={{ margin: 0 }}>状态码映射正在把<strong>超时类状态码（504 / 524）</strong>改写为其他状态码。超时请求在上游可能已执行完成，改写后会触发重试或自动禁用判断，导致重复计费与渠道状态误判。</p>
        </div></div>
        <div className="kbq-a-result fail">
          <p className="small" style={{ margin: '0 0 4px' }}>检测到新增的高风险改写规则：</p>
          <ul className="small mono" style={{ margin: 0, paddingLeft: 20 }}>{items.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ marginBottom: 4 }}>请逐项确认：</legend>
          {RISK_CHECKS.map((t, i) => <label key={t} className="check"><input type="checkbox" checked={checked.has(i)}
            onChange={() => setChecked((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n })} />{t}</label>)}
        </fieldset>
        <Field label={<>请输入 <code className="inline-code">{RISK_TEXT}</code> 以确认</>} htmlFor={`${id}-t`} error={text && text.trim() !== RISK_TEXT ? '输入内容不一致' : undefined}>
          <input id={`${id}-t`} className="input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </Field>
      </div>
    </Dialog>
  )
}

/* ======================= 透传警告 ======================= */
export type PassthroughKind = 'body' | 'headers'
export function PassthroughWarningDialog({ kind, advancedCustom, onCancel, onConfirm }: { kind: PassthroughKind; advancedCustom: boolean; onCancel: () => void; onConfirm: () => void }) {
  const body = kind === 'body'
  const effects = body
    ? ['模型映射不再生效', '参数覆盖与系统提示词不再生效', '不做格式转换：客户端必须使用上游支持的接口格式']
    : ['客户端的 User-Agent、IP 等信息会暴露给上游', '客户端请求头会覆盖网关默认值，可能导致上游报错', '「请求头覆盖」中配置的条目仍然优先']
  return (
    <Dialog open onClose={onCancel} title={<span className="row danger-text"><Icon name="info" />{body ? '开启请求体透传？' : '开启请求头透传？'}</span>}
      footer={<><button className="btn" onClick={onCancel}>取消</button><button className="btn btn-danger" onClick={onConfirm} data-autofocus>开启透传</button></>}>
      <div className="stack-sm small">
        <p style={{ margin: 0 }}>{body
          ? '仅在客户端与上游使用相同接口格式、且需要保留网关尚未支持的上游专有字段时开启。通常保持关闭。'
          : '仅在上游需要来自客户端（如 Codex、Claude Code）的 User-Agent、版本号或会话头时开启。通常保持关闭。'}</p>
        <p style={{ margin: 0 }}>{body ? '开启后，原始请求体将不经网关改写直接转发给上游：' : '开启后，客户端请求头会转发给上游（标准鉴权头、Cookie 与传输层头除外）：'}</p>
        <ul style={{ margin: 0, paddingLeft: 20 }}>{effects.map((x) => <li key={x}>{x}</li>)}</ul>
        {body && advancedCustom && <p style={{ margin: 0 }}>渠道级请求体透传对所有路由生效，需要格式转换的路由请求会失败。如只需部分路由透传，请改用高级自定义中的路由级开关。</p>}
        <p style={{ margin: 0, fontWeight: 500 }}>请确认已了解上述影响后再开启。</p>
      </div>
    </Dialog>
  )
}

/* ======================= 缺失模型确认 ======================= */
export function MissingModelsDialog({ models, onAction }: { models: string[]; onAction: (a: 'cancel' | 'submit' | 'add') => void }) {
  return (
    <Dialog open onClose={() => onAction('cancel')} title="映射中的模型不在模型列表"
      footer={<><button className="btn" onClick={() => onAction('cancel')}>返回修改</button>
        <button className="btn" onClick={() => onAction('submit')}>直接保存</button>
        <button className="btn btn-primary" onClick={() => onAction('add')} data-autofocus>添加并保存</button></>}>
      <div className="stack-sm small">
        <p style={{ margin: 0 }}>模型映射中的以下请求模型尚未加入「模型」列表，用户调用时可能因找不到可用模型而失败：</p>
        <div className="kbq-a-result fail mono" style={{ wordBreak: 'break-all' }}>{models.join(', ')}</div>
        <p style={{ margin: 0 }}>可返回手动添加，或选择「添加并保存」自动加入模型列表后保存。</p>
      </div>
    </Dialog>
  )
}

/* ======================= 批量模型映射 ======================= */
const RULES: { value: Rule; label: string }[] = [
  { value: 'strip-suffix', label: '去掉后缀' }, { value: 'strip-prefix', label: '去掉前缀' },
  { value: 'add-suffix', label: '添加后缀' }, { value: 'add-prefix', label: '添加前缀' }, { value: 'replace', label: '替换文本' },
]
export function ModelMappingBatchDialog({ channelModels, upstreamModels, onClose, onApply }: {
  channelModels: string[]; upstreamModels: string[]; onClose: () => void
  onApply: (r: { pairs: MappingPair[]; syncModels: boolean }) => void
}) {
  const id = useId()
  const hasUp = upstreamModels.length > 0
  const [source, setSource] = useState<'upstream' | 'channel'>(hasUp ? 'upstream' : 'channel')
  const [direction, setDirection] = useState<'upstream' | 'request'>(hasUp ? 'upstream' : 'request')
  const [rule, setRule] = useState<Rule>(hasUp ? 'strip-suffix' : 'add-suffix')
  const [affix, setAffix] = useState('')
  const [find, setFind] = useState('')
  const [rep, setRep] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [sync, setSync] = useState(true)
  const cands = source === 'upstream' ? upstreamModels : channelModels
  const shown = cands.filter((m) => !filter || m.toLowerCase().includes(filter.toLowerCase()))
  const r = useMemo(() => derive(sel, direction, rule, affix, find, rep), [sel, direction, rule, affix, find, rep])
  const hasRule = rule === 'replace' ? find.length > 0 : affix.trim().length > 0
  const isStrip = rule.startsWith('strip')
  return (
    <Dialog open onClose={onClose} title="批量添加模型映射" wide
      footer={<><button className="btn" onClick={onClose}>取消</button>
        <button className="btn btn-primary" disabled={!hasRule || !r.pairs.length} onClick={() => { onApply({ pairs: r.pairs, syncModels: direction === 'upstream' && sync }); onClose() }}>添加 {r.pairs.length} 条映射</button></>}>
      <div className="stack">
        <p className="small text-2" style={{ margin: 0 }}>用户调用左侧的模型名，平台把请求转发到右侧的上游模型名。规则在本地展开为逐条映射，后端按键精确匹配。</p>
        <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ marginBottom: 4, fontWeight: 500 }}>要改什么？</legend>
          <label className="check"><input type="radio" name={`${id}-dir`} checked={direction === 'upstream'} onChange={() => { setDirection('upstream'); setRule('strip-suffix'); setAffix('') }} />
            <span>为用户创建别名<span className="muted">：保留上游模型名，设置用户调用的名称</span></span></label>
          <label className="check"><input type="radio" name={`${id}-dir`} checked={direction === 'request'} onChange={() => { setDirection('request'); setRule('add-suffix'); setAffix('') }} />
            <span>改写上游模型名<span className="muted">：保留用户调用的名称，修改发给上游的名称</span></span></label>
        </fieldset>
        <div className="kbq-a-grid2">
          <section className="stack-sm" aria-labelledby={`${id}-s1`}>
            <h3 id={`${id}-s1`} className="small" style={{ margin: 0 }}>1. {direction === 'upstream' ? '选择上游模型' : '选择用户调用的模型'}</h3>
            {hasUp && <Seg label="模型来源" value={source} onChange={(v) => { setSource(v); setSel([]) }}
              options={[{ value: 'upstream', label: `上游模型（${upstreamModels.length}）` }, { value: 'channel', label: `渠道模型（${channelModels.length}）` }]} />}
            <div className="row"><input className="input" type="search" placeholder="筛选" aria-label="筛选模型" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSel([...new Set([...sel, ...shown])])}>全选</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSel([])}>清空</button></div>
            {cands.length === 0 ? <p className="small muted">没有可选模型。{!hasUp && '可先在「连接与模型」中从上游获取模型列表。'}</p>
              : <div className="kbq-a-pick" role="group" aria-label="可选模型">{shown.map((m) => <label key={m}>
                <input type="checkbox" checked={sel.includes(m)} onChange={(e) => setSel(e.target.checked ? [...sel, m] : sel.filter((x) => x !== m))} />
                <span className="mono small">{m}</span></label>)}</div>}
            <span className="xs muted">已选 {sel.length} 个</span>
          </section>
          <section className="stack-sm" aria-labelledby={`${id}-s2`}>
            <h3 id={`${id}-s2`} className="small" style={{ margin: 0 }}>2. {direction === 'upstream' ? '设置用户调用的名称' : '设置上游模型名'}</h3>
            <Field label="规则" htmlFor={`${id}-rule`}>
              <select id={`${id}-rule`} className="select" value={rule} onChange={(e) => setRule(e.target.value as Rule)}>{RULES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
            </Field>
            {rule === 'replace' ? <div className="form-grid">
              <Field label="查找" htmlFor={`${id}-f`}><input id={`${id}-f`} className="input mono" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
              <Field label="替换为" htmlFor={`${id}-r`}><input id={`${id}-r`} className="input mono" value={rep} onChange={(e) => setRep(e.target.value)} /></Field>
            </div> : <Field label={isStrip ? '要去掉的文本' : '要添加的文本'} htmlFor={`${id}-a`} hint={isStrip ? '可用逗号分隔多个，命中第一个即去掉。' : undefined}>
              <input id={`${id}-a`} className="input mono" value={affix} onChange={(e) => setAffix(e.target.value)} />
            </Field>}
            {direction === 'upstream' && <Switch checked={sync} onChange={setSync} label="同步模型列表：加入别名，移除原始上游名" />}
            <div className="stack-sm" aria-live="polite">
              <strong className="small">预览（{r.pairs.length}）</strong>
              {r.pairs.length ? <div className="kbq-a-pick">{r.pairs.slice(0, 100).map((p) => <div key={p.from} className="row small mono" style={{ minHeight: 28, padding: '0 8px' }}>
                <span className="ellipsis" style={{ flex: 1, minWidth: 0 }}>{p.from}</span><span aria-label="转发到">→</span><span className="ellipsis" style={{ flex: 1, minWidth: 0 }}>{p.to}</span></div>)}</div>
                : <p className="small muted" style={{ margin: 0 }}>{sel.length ? '规则没有改变所选模型名。' : '先选择模型并设置规则。'}</p>}
              {r.unchanged.length > 0 && <span className="xs muted">{r.unchanged.length} 个模型名未变化，不生成映射。</span>}
              {r.conflicts.length > 0 && <span className="xs kbq-a-warn-text">{r.conflicts.length} 个模型生成的请求名与前面的重复，已跳过。</span>}
            </div>
          </section>
        </div>
      </div>
    </Dialog>
  )
}

/* ======================= 高级自定义编辑器（类型 58） ======================= */
const CONVERTERS: { value: string; label: string }[] = [
  { value: 'none', label: '原生转发' },
  { value: 'anthropic_messages_to_openai_chat_completions', label: 'Anthropic Messages → OpenAI Chat' },
  { value: 'claude_messages_to_openai_responses', label: 'Anthropic Messages → OpenAI Responses' },
  { value: 'openai_chat_completions_to_anthropic_messages', label: 'OpenAI Chat → Anthropic Messages' },
  { value: 'openai_chat_completions_to_openai_responses', label: 'OpenAI Chat → OpenAI Responses' },
  { value: 'openai_responses_to_openai_chat_completions', label: 'OpenAI Responses → OpenAI Chat' },
  { value: 'openai_responses_to_gemini_generate_content', label: 'OpenAI Responses → Gemini Generate Content' },
  { value: 'openai_responses_to_claude_messages', label: 'OpenAI Responses → Anthropic Messages' },
  { value: 'gemini_generate_content_to_openai_chat_completions', label: 'Gemini Generate Content → OpenAI Chat' },
  { value: 'gemini_generate_content_to_openai_responses', label: 'Gemini Generate Content → OpenAI Responses' },
  { value: 'openai_chat_completions_to_gemini_generate_content', label: 'OpenAI Chat → Gemini Generate Content' },
]
const INCOMING = ['/v1/chat/completions', '/v1/responses', '/v1/responses/compact', '/v1/alpha/search', '/v1/embeddings', '/v1/images/generations',
  '/v1/images/edits', '/v1/completions', '/v1/audio/speech', '/v1/audio/transcriptions', '/v1/audio/translations', '/v1/rerank', '/v1/realtime',
  '/v1/messages', '/v1beta/models/{model}:generateContent', '/v1beta/models/{model}:embedContent', '/v1beta/models/{model}:batchEmbedContents',
  '/v1/tools/search', '/v1/tools/fetch', '/v1/models', '/v1/dashboard/billing/credit_grants']
const MGMT = new Set(['/v1/models', '/v1/dashboard/billing/credit_grants'])

type AcAuth = { type?: 'none' | 'header' | 'query'; name?: string; value?: string }
type AcRoute = { incoming_path?: string; upstream_path?: string; converter?: string; models?: string[]; auth?: AcAuth; pass_through_body_enabled?: boolean }
const bearer = (): AcAuth => ({ type: 'header', name: 'Authorization', value: 'Bearer {api_key}' })
const TEMPLATES: Record<string, { label: string; routes: () => AcRoute[] }> = {
  openai: { label: 'OpenAI 兼容（原生）', routes: () => ['/v1/chat/completions', '/v1/completions', '/v1/responses', '/v1/embeddings', '/v1/images/generations'].map((p) => ({ incoming_path: p, upstream_path: p, converter: 'none', auth: bearer() })) },
  claude: { label: 'Claude（原生）', routes: () => [{ incoming_path: '/v1/messages', upstream_path: '/v1/messages', converter: 'none', auth: { type: 'header', name: 'x-api-key', value: '{api_key}' } }] },
  gemini: { label: 'Gemini（原生）', routes: () => ['/v1beta/models/{model}:generateContent', '/v1beta/models/{model}:embedContent'].map((p) => ({ incoming_path: p, upstream_path: p, converter: 'none', auth: { type: 'query', name: 'key', value: '{api_key}' } })) },
  chat2claude: { label: 'OpenAI Chat → Claude Messages', routes: () => [{ incoming_path: '/v1/chat/completions', upstream_path: '/v1/messages', converter: 'openai_chat_completions_to_anthropic_messages', auth: { type: 'header', name: 'x-api-key', value: '{api_key}' } }] },
}

function parseAc(text: string): { routes: AcRoute[] } | null {
  if (!text.trim()) return { routes: [] }
  try {
    const o = JSON.parse(text)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null
    return { routes: Array.isArray(o.advanced_routes) ? (o.advanced_routes as AcRoute[]) : [] }
  } catch { return null }
}
/** 原版 validateAdvancedCustomConfig 的子集：路径、管理路由、模型规则、鉴权 */
export function validateAdvancedCustom(text: string): { message: string; route?: number } | null {
  const c = parseAc(text)
  if (!c) return { message: 'JSON 格式错误，或顶层不是对象' }
  if (!c.routes.length) return { message: '高级自定义配置至少需要一条路由' }
  const seenMgmt = new Set<string>()
  const byPath = new Map<string, { catchAll: number | null; models: Set<string> }>()
  for (const [i, r] of c.routes.entries()) {
    const inc = r.incoming_path?.trim() ?? '', up = r.upstream_path?.trim() ?? '', conv = r.converter || 'none'
    const models = (r.models ?? []).map((m) => m.trim()).filter(Boolean)
    if (!inc) return { route: i, message: '请填写入站路径' }
    if (!inc.startsWith('/')) return { route: i, message: '入站路径必须以 / 开头' }
    if (inc.includes('?')) return { route: i, message: '入站路径不能包含查询参数' }
    if (MGMT.has(inc)) {
      if (seenMgmt.has(inc)) return { route: i, message: `${inc} 路由只能有一条` }
      seenMgmt.add(inc)
      if (models.length) return { route: i, message: `${inc} 路由不支持模型规则` }
      if (conv !== 'none') return { route: i, message: `${inc} 路由必须使用原生转发` }
      if (up.includes('{model}')) return { route: i, message: `${inc} 的上游路径不能包含 {model}` }
    }
    if (!up) return { route: i, message: '请填写上游路径' }
    if (!/^https?:\/\//i.test(up) && !up.startsWith('/')) return { route: i, message: '上游路径必须是完整 URL 或以 / 开头的路径' }
    for (const m of models) if (m.startsWith('re:')) { try { new RegExp(m.slice(3)) } catch { return { route: i, message: `正则模型规则不合法：${m}` } } }
    const g = byPath.get(inc) ?? { catchAll: null, models: new Set<string>() }
    if (g.catchAll !== null) return { route: i, message: '同一入站路径下，不限模型的路由必须放在最后' }
    if (!models.length) g.catchAll = i
    for (const m of models) { if (g.models.has(m)) return { route: i, message: '同一入站路径下模型规则不能重复' }; g.models.add(m) }
    byPath.set(inc, g)
    if (r.auth && r.auth.type && r.auth.type !== 'none') {
      if (!r.auth.name?.trim()) return { route: i, message: '鉴权参数名不能为空' }
      if (!r.auth.value?.trim()) return { route: i, message: '鉴权值不能为空（可使用 {api_key} 占位符）' }
    }
  }
  return null
}

export function AdvancedCustomEditor({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const id = useId()
  const init = parseAc(value)
  const [mode, setMode] = useState<'visual' | 'json'>(init ? 'visual' : 'json')
  const [routes, setRoutes] = useState<AcRoute[]>(init?.routes ?? [])
  const [text, setText] = useState(value.trim() ? value : JSON.stringify({ advanced_routes: [] }, null, 2))
  const toText = (rs: AcRoute[]) => JSON.stringify({ advanced_routes: rs }, null, 2)
  const current = mode === 'visual' ? toText(routes) : text
  const err = validateAdvancedCustom(current)
  const switchMode = (m: 'visual' | 'json') => {
    if (m === mode) return
    if (m === 'json') { setText(toText(routes)); setMode('json'); return }
    const p = parseAc(text)
    if (!p) return
    setRoutes(p.routes); setMode('visual')
  }
  const upd = (i: number, patch: Partial<AcRoute>) => setRoutes(routes.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const move = (i: number, d: -1 | 1) => { const n = [...routes]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setRoutes(n) }
  return (
    <Dialog open onClose={onClose} title="高级自定义路由" wide
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={!!err} onClick={() => onSave(JSON.stringify(JSON.parse(current), null, 2))}>应用到表单</button></>}>
      <div className="stack">
        <p className="small text-2" style={{ margin: 0 }}>按入站路径把请求路由到上游路径，可选格式转换、模型规则（精确名或 <code className="inline-code">re:</code> 开头的正则）与鉴权方式。鉴权值中的 <code className="inline-code">{'{api_key}'}</code> 会替换为渠道密钥。</p>
        <div className="row-wrap">
          <Seg label="编辑方式" value={mode} onChange={switchMode} options={[{ value: 'visual', label: '可视化' }, { value: 'json', label: 'JSON' }]} />
          <span className="spacer" />
          {mode === 'visual' && <select className="select" aria-label="套用模板" value="" onChange={(e) => { const t = TEMPLATES[e.target.value]; if (t) setRoutes([...routes, ...t.routes()]) }}>
            <option value="">追加模板…</option>{Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </select>}
        </div>
        {mode === 'json' && parseAc(text) === null && <p className="small danger-text" role="alert" style={{ margin: 0 }}>JSON 无法解析，修正后才能切回可视化编辑。</p>}
        {mode === 'json'
          ? <textarea className="textarea mono" rows={16} spellCheck={false} aria-label="高级自定义 JSON" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!err} />
          : <div className="stack-sm">
            {routes.length === 0 && <p className="small muted" style={{ margin: 0 }}>还没有路由。添加一条，或从模板追加。</p>}
            {routes.map((r, i) => {
              const auth = r.auth?.type ?? 'default'
              return <div key={i} className="kbq-a-route" aria-invalid={err?.route === i} role="group" aria-label={`路由 ${i + 1}`}>
                <div className="row"><strong className="small">路由 {i + 1}</strong><span className="spacer" />
                  <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`上移路由 ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`下移路由 ${i + 1}`} disabled={i === routes.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRoutes(routes.filter((_, j) => j !== i))}>删除</button></div>
                <div className="form-grid">
                  <Field label="入站路径" htmlFor={`${id}-in-${i}`}><input id={`${id}-in-${i}`} className="input mono" list={`${id}-paths`} value={r.incoming_path ?? ''} onChange={(e) => upd(i, { incoming_path: e.target.value })} /></Field>
                  <Field label="上游路径" htmlFor={`${id}-up-${i}`} hint="完整 URL 或以 / 开头（拼接 Base URL）"><input id={`${id}-up-${i}`} className="input mono" value={r.upstream_path ?? ''} onChange={(e) => upd(i, { upstream_path: e.target.value })} /></Field>
                  <Field label="格式转换" htmlFor={`${id}-cv-${i}`}><select id={`${id}-cv-${i}`} className="select" value={r.converter || 'none'} onChange={(e) => upd(i, { converter: e.target.value })}>{CONVERTERS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
                  <Field label="模型规则" htmlFor={`${id}-md-${i}`} hint="逗号分隔；留空 = 该路径的所有模型"><input id={`${id}-md-${i}`} className="input mono" value={(r.models ?? []).join(',')} onChange={(e) => upd(i, { models: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
                  <Field label="鉴权方式" htmlFor={`${id}-au-${i}`}><select id={`${id}-au-${i}`} className="select" value={auth} onChange={(e) => {
                    const v = e.target.value
                    upd(i, { auth: v === 'default' ? undefined : v === 'none' ? { type: 'none' } : { type: v as 'header' | 'query', name: r.auth?.name ?? (v === 'header' ? 'Authorization' : 'key'), value: r.auth?.value ?? (v === 'header' ? 'Bearer {api_key}' : '{api_key}') } })
                  }}><option value="default">默认 Bearer</option><option value="none">不鉴权</option><option value="header">请求头</option><option value="query">查询参数</option></select></Field>
                  {(auth === 'header' || auth === 'query') && <>
                    <Field label="参数名" htmlFor={`${id}-an-${i}`}><input id={`${id}-an-${i}`} className="input mono" value={r.auth?.name ?? ''} onChange={(e) => upd(i, { auth: { ...r.auth, name: e.target.value } })} /></Field>
                    <Field label="参数值" htmlFor={`${id}-av-${i}`}><input id={`${id}-av-${i}`} className="input mono" value={r.auth?.value ?? ''} onChange={(e) => upd(i, { auth: { ...r.auth, value: e.target.value } })} /></Field>
                  </>}
                </div>
                {(r.converter || 'none') === 'none' && !MGMT.has(r.incoming_path ?? '') && <Switch checked={!!r.pass_through_body_enabled} onChange={(v) => upd(i, { pass_through_body_enabled: v || undefined })} label="此路由请求体透传" />}
              </div>
            })}
            <div><button type="button" className="btn btn-sm" onClick={() => setRoutes([...routes, { incoming_path: '/v1/chat/completions', upstream_path: '/v1/chat/completions', converter: 'none' }])}><Icon name="plus" />添加路由</button></div>
            <datalist id={`${id}-paths`}>{INCOMING.map((p) => <option key={p} value={p} />)}</datalist>
          </div>}
        <div aria-live="polite">{err ? <p className="small danger-text" style={{ margin: 0 }}>{err.route !== undefined ? `路由 ${err.route + 1}：` : ''}{err.message}</p>
          : <p className="small ok-text" style={{ margin: 0 }}>配置校验通过，共 {parseAc(current)?.routes.length ?? 0} 条路由。</p>}</div>
      </div>
    </Dialog>
  )
}
