// /playground — chat playground.
// Contract (rc.52 web/src/features/playground): groups GET /api/user/self/groups
// ({ [group]: { desc, ratio } }), models GET /api/user/models?group=,
// completions POST /pg/chat/completions (UserAuth; Bearer access token; SSE
// when stream=true). Payload = { model, group, messages, stream } + only the
// parameters whose switch is on. Defaults/ranges copied from constants.ts and
// lib/parameters/playground-parameters.ts. Route is redirected to the dashboard
// when SidebarModulesAdmin.chat.playground is off.
// Demo mode: the request goes to the in-browser mock (lib/demo), which returns a
// locally generated, explicitly labelled reply; streaming is simulated here.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Navigate } from 'react-router'
import { api, getAccessToken, refreshSession } from '../../lib/api'
import { getMode, isDemo } from '../../lib/mode'
import { copyText } from '../../lib/format'
import { useSession, type Status } from '../../lib/session'
import { useApi, useTitle } from '../../hooks'
import { Drawer, PageHead, Switch, useConfirm, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { Rich } from './PlaygroundRich'
import { autoTitle, dropMessages, HistoryList, loadMessages, loadSessions, newSessionId, saveCurrent, saveMessages, saveSessions, type SessionMeta } from './PlaygroundHistory'
import '../../styles/console-chat.css'

/* ---------------- types & constants ---------------- */
type Role = 'user' | 'assistant'
type MsgStatus = 'loading' | 'streaming' | 'complete' | 'error' | 'stopped'
interface Usage { prompt_tokens: number; completion_tokens: number; total_tokens: number }
interface Msg { id: string; role: Role; content: string; reasoning?: string; status?: MsgStatus; error?: string; errorCode?: string; model?: string; demo?: boolean; durationMs?: number; usage?: Usage }
interface Config { model: string; group: string; temperature: number; top_p: number; max_tokens: number; frequency_penalty: number; presence_penalty: number; seed: number | null; stream: boolean; system: string }
type ParamKey = 'temperature' | 'top_p' | 'frequency_penalty' | 'presence_penalty' | 'max_tokens' | 'seed'
type Enabled = Record<ParamKey, boolean>

const PG_ENDPOINT = '/pg/chat/completions'
const DEFAULT_CONFIG: Config = { model: '', group: 'default', temperature: 0.7, top_p: 1, max_tokens: 4096, frequency_penalty: 0, presence_penalty: 0, seed: null, stream: true, system: '' }
const DEFAULT_ENABLED: Enabled = { temperature: true, top_p: true, max_tokens: false, frequency_penalty: true, presence_penalty: true, seed: false }
const PARAMS: { key: ParamKey; label: string; desc: string; kind: 'slider' | 'number'; min: number; max: number; step: number }[] = [
  { key: 'temperature', label: '温度 Temperature', desc: '控制随机性与创造性', kind: 'slider', min: 0.1, max: 1, step: 0.1 },
  { key: 'top_p', label: 'Top P', desc: '把采样限制在一定的概率质量内', kind: 'slider', min: 0.1, max: 1, step: 0.1 },
  { key: 'frequency_penalty', label: '频率惩罚', desc: '减少重复用词', kind: 'slider', min: -2, max: 2, step: 0.1 },
  { key: 'presence_penalty', label: '存在惩罚', desc: '鼓励谈论新话题', kind: 'slider', min: -2, max: 2, step: 0.1 },
  { key: 'max_tokens', label: '最大 Tokens', desc: '限制回复长度', kind: 'number', min: 0, max: 200000, step: 1 },
  { key: 'seed', label: '随机种子 Seed', desc: '让兼容的模型输出更可复现', kind: 'number', min: 0, max: 2147483647, step: 1 },
]
const SUGGESTIONS = ['用三句话介绍你自己', '写一个 Python 快速排序并解释', '把这句话翻译成英文：莫等闲，白了少年头']

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const storeKey = (k: string) => `kbq.pg.${getMode()}.${k}`
function load<T>(k: string, def: T): T {
  try { const raw = localStorage.getItem(storeKey(k)); return raw ? JSON.parse(raw) as T : def } catch { return def }
}
function save(k: string, v: unknown) { try { localStorage.setItem(storeKey(k), JSON.stringify(v)) } catch { /* quota / private mode */ } }

function clampParam(key: ParamKey, raw: string | number): number | null {
  if (raw === '') return key === 'seed' ? null : 0
  const c = PARAMS.find((p) => p.key === key)!
  const n = typeof raw === 'number' ? raw : Number.parseFloat(raw)
  if (Number.isNaN(n)) return key === 'seed' ? null : 0
  const v = Math.min(c.max, Math.max(c.min, n))
  return c.step >= 1 ? Math.trunc(v) : Number(v.toFixed(1))
}

function playgroundAllowed(status: Status) {
  const raw = status?.SidebarModulesAdmin ?? status?.sidebar_modules_admin
  if (!raw) return true
  try { const c = typeof raw === 'string' ? JSON.parse(raw) : raw; return c?.chat?.enabled !== false && c?.chat?.playground !== false } catch { return true }
}

class PgError extends Error { code?: string; constructor(m: string, code?: string) { super(m); this.code = code } }

function buildPayload(history: Msg[], cfg: Config, on: Enabled) {
  const messages: { role: string; content: string }[] = []
  if (cfg.system.trim()) messages.push({ role: 'system', content: cfg.system.trim() })
  history.filter((m) => m.status !== 'error' && m.content.trim()).forEach((m) => messages.push({ role: m.role, content: m.content }))
  const p: Record<string, unknown> = { model: cfg.model, group: cfg.group, messages, stream: cfg.stream }
  if (on.temperature) p.temperature = cfg.temperature
  if (on.top_p) p.top_p = cfg.top_p
  if (on.max_tokens) p.max_tokens = cfg.max_tokens
  if (on.frequency_penalty) p.frequency_penalty = cfg.frequency_penalty
  if (on.presence_penalty) p.presence_penalty = cfg.presence_penalty
  if (on.seed && cfg.seed !== null) p.seed = cfg.seed
  return p
}

/* ---------------- transports ---------------- */
type Patch = (f: (m: Msg) => Msg) => void
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Batches stream chunks into one state update every 50ms. */
function flusher(patch: Patch) {
  let c = '', r = '', t: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    if (t) { clearTimeout(t); t = null }
    if (!c && !r) return
    const dc = c, dr = r; c = ''; r = ''
    patch((m) => ({ ...m, status: 'streaming', content: m.content + dc, reasoning: dr ? (m.reasoning ?? '') + dr : m.reasoning }))
  }
  return { push(type: 'content' | 'reasoning', s: string) { if (type === 'content') c += s; else r += s; if (!t) t = setTimeout(flush, 50) }, flush }
}

async function authHeaders() {
  // Reuse the in-memory access token; refresh only when none is held.
  let token = getAccessToken()
  if (!token) token = (await refreshSession())?.access_token ?? null
  if (!token) throw new PgError('登录状态已失效，请重新登录后再试')
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}
async function httpError(res: Response) {
  let j: any = null
  try { j = await res.json() } catch { /* not json */ }
  return new PgError(j?.error?.message || j?.message || `HTTP ${res.status}：连接已关闭`, j?.error?.code)
}

async function runDemo(payload: Record<string, unknown>, signal: AbortSignal, patch: Patch) {
  const r = await api<any>('POST', PG_ENDPOINT, payload)
  if (signal.aborted) return
  if (!r.success) throw new PgError(r.message || '请求出错')
  const m = r.data?.choices?.[0]?.message
  if (!m) throw new PgError('请求出错：响应中没有回复内容')
  patch((x) => ({ ...x, demo: true, usage: r.data.usage }))
  if (!payload.stream) { patch((x) => ({ ...x, content: m.content ?? '', reasoning: m.reasoning_content ?? undefined })); return }
  const f = flusher(patch)
  for (const [type, text] of [['reasoning', m.reasoning_content ?? ''], ['content', m.content ?? '']] as const) {
    for (let i = 0; i < text.length; i += 6) {
      if (signal.aborted) { f.flush(); return }
      f.push(type, text.slice(i, i + 6))
      await sleep(18)
    }
  }
  f.flush()
}

async function runLive(payload: Record<string, unknown>, signal: AbortSignal, patch: Patch) {
  const headers = await authHeaders()
  let res = await fetch(PG_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(payload), signal, credentials: 'include' })
  if (res.status === 401) {
    // access token expired: single refresh + replay, same policy as lib/api.ts
    const fresh = (await refreshSession())?.access_token
    if (!fresh) throw new PgError('登录状态已失效，请重新登录后再试')
    res = await fetch(PG_ENDPOINT, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${fresh}` }, body: JSON.stringify(payload), signal, credentials: 'include' })
  }
  if (!res.ok) throw await httpError(res)
  const isSse = (res.headers.get('content-type') ?? '').includes('text/event-stream')
  if (!payload.stream || !isSse || !res.body) {
    const j: any = await res.json().catch(() => null)
    if (!j) throw new PgError('解析响应数据出错')
    if (j.error || j.success === false) throw new PgError(j.error?.message || j.message || '请求出错', j.error?.code)
    const m = j.choices?.[0]?.message
    if (!m) throw new PgError('请求出错：响应中没有回复内容')
    patch((x) => ({ ...x, content: m.content ?? '', reasoning: m.reasoning_content ?? m.reasoning ?? undefined, usage: j.usage }))
    return
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  const f = flusher(patch)
  let buf = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data) continue
        if (data === '[DONE]') return
        let j: any
        try { j = JSON.parse(data) } catch { throw new PgError('解析响应数据出错') }
        if (j.error) throw new PgError(j.error.message || '请求出错', j.error.code)
        if (j.usage) patch((x) => ({ ...x, usage: j.usage }))
        const d = j.choices?.[0]?.delta
        if (!d) continue
        const r = d.reasoning_content ?? d.reasoning
        if (r) f.push('reasoning', r)
        if (d.content) f.push('content', d.content)
      }
    }
  } finally { f.flush() }
}

/* ---------------- page ---------------- */
export default function Playground() {
  const { status } = useSession()
  if (!playgroundAllowed(status)) return <Navigate to="/dashboard/overview" replace />
  return <PlaygroundInner />
}

function PlaygroundInner() {
  useTitle('操练场')
  const toast = useToast()
  const confirm = useConfirm()
  const demo = isDemo()
  const [cfg, setCfg] = useState<Config>(() => ({ ...DEFAULT_CONFIG, ...load<Partial<Config>>('config', {}) }))
  const [on, setOn] = useState<Enabled>(() => ({ ...DEFAULT_ENABLED, ...load<Partial<Enabled>>('enabled', {}) }))
  const [hist, setHist] = useState(() => loadSessions())
  const sid = hist.current
  const restore = (id: string) => loadMessages<Msg>(id).map((m) => m.status === 'loading' || m.status === 'streaming' ? { ...m, status: 'stopped' as const } : m)
  const [msgs, setMsgs] = useState<Msg[]>(() => restore(hist.current))
  const loaded = useRef<Msg[] | null>(msgs)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
  const [panel, setPanel] = useState(false)
  const [say, setSay] = useState('')
  const ctrl = useRef<AbortController | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const groups = useApi<Record<string, { desc: string; ratio: number | string }>>('/api/user/self/groups')
  const models = useApi<string[]>(cfg.group ? '/api/user/models' : null, { group: cfg.group })
  const groupKeys = Object.keys(groups.data ?? {})
  const modelList = models.data ?? []

  useEffect(() => { save('config', cfg) }, [cfg])
  useEffect(() => { save('enabled', on) }, [on])
  useEffect(() => {
    if (busy) return
    saveMessages(sid, msgs)
    if (loaded.current === msgs) return // just switched/loaded: do not bump updatedAt
    setHist((h) => {
      const s = h.sessions.find((x) => x.id === sid)
      if (!s) return h
      const firstUser = msgs.find((m) => m.role === 'user')
      const title = s.title === '新对话' && firstUser ? autoTitle(firstUser.content) : s.title
      const last = msgs.length ? Date.now() : s.updatedAt
      if (title === s.title && (last === s.updatedAt || !msgs.length)) return h
      const sessions = h.sessions.map((x) => x.id === sid ? { ...x, title, updatedAt: last } : x)
      saveSessions(sessions)
      return { ...h, sessions }
    })
  }, [msgs, busy, sid])
  useEffect(() => { saveCurrent(sid) }, [sid])
  useEffect(() => () => ctrl.current?.abort(), [])
  useEffect(() => {
    if (!groups.data) return
    const keys = Object.keys(groups.data)
    if (keys.length && !keys.includes(cfg.group)) setCfg((c) => ({ ...c, group: keys.includes('default') ? 'default' : keys[0] }))
  }, [groups.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!models.data) return
    if (!models.data.includes(cfg.model)) setCfg((c) => ({ ...c, model: models.data![0] ?? '' }))
  }, [models.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = logRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [msgs])

  const run = useCallback(async (history: Msg[], aid: string) => {
    ctrl.current?.abort()
    const c = new AbortController(); ctrl.current = c
    setBusy(true); setSay('正在生成回复…'); stick.current = true
    const t0 = performance.now()
    const patch: Patch = (f) => setMsgs((prev) => prev.map((m) => m.id === aid ? f(m) : m))
    const end = (st: MsgStatus, extra: Partial<Msg> = {}) => {
      patch((m) => ({ ...m, status: st, durationMs: Math.round(performance.now() - t0), ...extra }))
      if (ctrl.current === c) { ctrl.current = null; setBusy(false) }
    }
    try {
      const payload = buildPayload(history, cfg, on)
      await (demo ? runDemo(payload, c.signal, patch) : runLive(payload, c.signal, patch))
      if (c.signal.aborted) return
      end('complete'); setSay('回复已生成')
    } catch (e) {
      if (c.signal.aborted) return
      const err = e as PgError
      const msg = err.name === 'TypeError' ? '网络连接失败或服务器无响应' : err.message || '请求出错'
      end('error', { error: msg, errorCode: err.code }); setSay(`请求失败：${msg}`)
    }
  }, [cfg, on, demo])

  const stop = () => {
    ctrl.current?.abort(); ctrl.current = null; setBusy(false)
    setMsgs((prev) => prev.map((m) => m.status === 'loading' || m.status === 'streaming' ? { ...m, status: 'stopped' } : m))
    setSay('已停止生成')
  }
  const newAssistant = (): Msg => ({ id: uid(), role: 'assistant', content: '', status: 'loading', model: cfg.model })
  const send = (text = input) => {
    if (busy || !text.trim()) return
    if (!cfg.model) { toast('请先选择模型', 'warn'); setPanel(true); return }
    const history = [...msgs, { id: uid(), role: 'user' as const, content: text.trim(), status: 'complete' as const }]
    const a = newAssistant()
    setMsgs([...history, a]); setInput(''); run(history, a.id)
  }
  const regenerate = (id: string) => {
    if (busy) return
    if (!cfg.model) { toast('请先选择模型', 'warn'); return }
    const idx = msgs.findIndex((m) => m.id === id)
    const history = msgs.slice(0, idx)
    if (!history.some((m) => m.role === 'user')) return
    const a = newAssistant()
    setMsgs([...history, a]); run(history, a.id)
  }
  const saveEdit = (id: string, text: string, resend: boolean) => {
    const idx = msgs.findIndex((m) => m.id === id)
    const m = msgs[idx]
    if (!m || !text.trim()) return
    if (resend && m.role === 'user') {
      if (!cfg.model) { toast('请先选择模型', 'warn'); return }
      const history = [...msgs.slice(0, idx), { ...m, content: text.trim() }]
      const a = newAssistant()
      setMsgs([...history, a]); run(history, a.id)
    } else setMsgs((prev) => prev.map((x) => x.id === id ? { ...x, content: text } : x))
  }
  const remove = (id: string) => setMsgs((prev) => prev.filter((m) => m.id !== id))
  const clear = async () => {
    if (!msgs.length) return
    if (!await confirm({ title: '清空对话', body: '将删除当前全部消息（保存在本浏览器中的记录也会清除），此操作无法撤销。', danger: true, confirmText: '清空' })) return
    stop(); setMsgs([]); setSay('对话已清空')
  }
  const switchTo = (id: string, sessions?: SessionMeta[]) => {
    if (busy && id !== sid) return
    const next = restore(id)
    loaded.current = next
    setHist((h) => ({ sessions: sessions ?? h.sessions, current: id }))
    setMsgs(next)
    setSay(`已切换到「${(sessions ?? hist.sessions).find((s) => s.id === id)?.title ?? '会话'}」`)
  }
  const newSession = () => {
    if (busy) return
    const cur = hist.sessions.find((s) => s.id === sid)
    if (cur && !msgs.length) { setSay('当前已是空白会话'); inputRef.current?.focus(); return }
    const t = Date.now()
    const s: SessionMeta = { id: newSessionId(), title: '新对话', createdAt: t, updatedAt: t }
    const sessions = [s, ...hist.sessions]
    saveSessions(sessions); switchTo(s.id, sessions)
  }
  const renameSession = (id: string, title: string) => {
    setHist((h) => { const sessions = h.sessions.map((s) => s.id === id ? { ...s, title } : s); saveSessions(sessions); return { ...h, sessions } })
    setSay('会话已重命名')
  }
  const deleteSession = (id: string) => {
    dropMessages(id)
    let sessions = hist.sessions.filter((s) => s.id !== id)
    if (!sessions.length) { const t = Date.now(); sessions = [{ id: newSessionId(), title: '新对话', createdAt: t, updatedAt: t }] }
    saveSessions(sessions)
    if (id === sid) switchTo([...sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0].id, sessions)
    else setHist((h) => ({ ...h, sessions }))
    toast('会话已删除')
  }

  const settings = <>
    <HistoryList sessions={hist.sessions} current={sid} busy={busy} onNew={newSession} onSwitch={(id) => { switchTo(id); setPanel(false) }} onRename={renameSession} onDelete={deleteSession} />
    <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '12px 0' }} />
    <SettingsPanel cfg={cfg} setCfg={setCfg} on={on} setOn={setOn} groups={groups} groupKeys={groupKeys} models={models} modelList={modelList} />
  </>
  const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant')?.id

  return (
    <>
      <PageHead title="操练场" desc={demo ? '演示模式：回复由本地生成并明确标注，不会调用任何模型，也不消耗额度。' : '直接调用当前账户可用的模型，按实际用量计费。'}
        actions={<>
          <button className="btn kbq-c-only-narrow" onClick={() => setPanel(true)} aria-haspopup="dialog"><Icon name="settings" />会话与参数</button>
          <button className="btn" onClick={newSession} disabled={busy}>新建会话</button>
          <button className="btn" onClick={clear} disabled={!msgs.length}><Icon name="trash" />清空</button>
        </>} />
      <div className="kbq-c-pg">
        <section className="card kbq-c-chat" aria-label="对话">
          <div className="kbq-c-chat-head">
            <span className="kbq-c-model" title={cfg.model}>{cfg.model || '未选择模型'}</span>
            <span className="badge badge-outline">{cfg.group || '—'}</span>
            <span className="badge badge-outline">{cfg.stream ? '流式' : '非流式'}</span>
            {demo && <span className="badge badge-warn">演示</span>}
          </div>
          <div ref={logRef} className="kbq-c-log" role="log" aria-label="消息列表" tabIndex={0}
            onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
            {!msgs.length ? (
              <div className="kbq-c-empty">
                <Icon name="flask" size={28} />
                <h2>开始对话</h2>
                <p>在右侧选择分组与模型、调整参数，然后在下方输入消息。{demo && ' 演示模式下回复由本地生成，不会调用任何模型；消息中包含「演示错误」可体验错误与重试。'}</p>
                <div className="kbq-c-suggest">{SUGGESTIONS.map((s) => <button key={s} className="btn btn-sm" onClick={() => { setInput(s); inputRef.current?.focus() }}>{s}</button>)}</div>
              </div>
            ) : msgs.map((m) => (
              <MessageItem key={m.id} m={m} busy={busy} canRegen={m.role === 'assistant'} isLast={m.id === lastAssistant}
                onRegen={() => regenerate(m.id)} onSave={(t, r) => saveEdit(m.id, t, r)} onDelete={() => remove(m.id)} />
            ))}
          </div>
          <form className="kbq-c-composer" onSubmit={(e) => { e.preventDefault(); send() }}>
            <label htmlFor="pg-input" className="sr-only">输入消息</label>
            <textarea id="pg-input" ref={inputRef} className="textarea" rows={1} value={input} placeholder={busy ? '正在生成，可点击停止' : '输入消息，Enter 发送，Shift+Enter 换行'}
              onChange={(e) => { setInput(e.target.value); const t = e.target; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 200)}px` }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
            {busy
              ? <button type="button" className="btn btn-danger" onClick={stop}>停止</button>
              : <button type="submit" className="btn btn-primary" disabled={!input.trim() || !cfg.model}>发送</button>}
          </form>
          <div className="kbq-c-hint">{demo ? '演示回复，未调用模型。' : '对话记录仅保存在本浏览器中。'}</div>
        </section>
        <aside className="card kbq-c-side" aria-label="会话与参数"><div className="card-body">{settings}</div></aside>
      </div>
      <Drawer open={panel} onClose={() => setPanel(false)} title="会话与参数" footer={<button className="btn btn-primary" onClick={() => setPanel(false)}>完成</button>}>
        {settings}
      </Drawer>
      <div className="sr-only" role="status" aria-live="polite">{say}</div>
    </>
  )
}

/* ---------------- settings ---------------- */
function SettingsPanel({ cfg, setCfg, on, setOn, groups, groupKeys, models, modelList }: {
  cfg: Config; setCfg: Dispatch<SetStateAction<Config>>; on: Enabled; setOn: Dispatch<SetStateAction<Enabled>>
  groups: { loading: boolean; error: string | null; reload: () => void; data: Record<string, { desc: string; ratio: number | string }> | null }; groupKeys: string[]
  models: { loading: boolean; error: string | null; reload: () => void }; modelList: string[]
}) {
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setCfg((c) => ({ ...c, [k]: v }))
  return (
    <div className="kbq-c-panel">
      <div className="field">
        <label htmlFor="pg-group">分组</label>
        <select id="pg-group" className="select" value={cfg.group} disabled={groups.loading || !groupKeys.length} onChange={(e) => set('group', e.target.value)}>
          {!groupKeys.length && <option value={cfg.group}>{groups.loading ? '加载中…' : '无可用分组'}</option>}
          {groupKeys.map((g) => <option key={g} value={g}>{g} · {groups.data![g].desc} ×{groups.data![g].ratio}</option>)}
        </select>
        {groups.error && <div className="err" role="alert">加载分组失败：{groups.error} <button type="button" className="btn btn-ghost btn-sm" onClick={groups.reload}>重试</button></div>}
      </div>
      <div className="field">
        <label htmlFor="pg-model">模型</label>
        <select id="pg-model" className="select" value={cfg.model} disabled={models.loading || !modelList.length} onChange={(e) => set('model', e.target.value)}>
          {!modelList.length && <option value="">{models.loading ? '加载中…' : '该分组下无可用模型'}</option>}
          {modelList.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        {models.error ? <div className="err" role="alert">加载模型失败：{models.error} <button type="button" className="btn btn-ghost btn-sm" onClick={models.reload}>重试</button></div>
          : <div className="hint">{modelList.length ? `共 ${modelList.length} 个可用模型` : '切换分组可查看其他模型'}</div>}
      </div>
      <Switch checked={cfg.stream} onChange={(v) => set('stream', v)} label="流式输出" />
      <div className="field">
        <label htmlFor="pg-system">系统提示</label>
        <textarea id="pg-system" className="textarea" rows={3} value={cfg.system} placeholder="可选：设定助手的角色或回答风格" onChange={(e) => set('system', e.target.value)} />
        <div className="hint">留空则不发送 system 消息。</div>
      </div>
      {PARAMS.map((p) => {
        const id = `pg-p-${p.key}`
        const v = cfg[p.key]
        return (
          <div key={p.key} className="kbq-c-param" data-off={!on[p.key]}>
            <div className="kbq-c-param-head">
              <label htmlFor={`${id}-on`}><input id={`${id}-on`} type="checkbox" checked={on[p.key]} onChange={(e) => setOn((o) => ({ ...o, [p.key]: e.target.checked }))} />{p.label}</label>
              <span className="num">{on[p.key] ? (v === null ? '未设置' : String(v)) : '不发送'}</span>
            </div>
            {p.kind === 'slider'
              ? <input id={id} type="range" aria-label={p.label} min={p.min} max={p.max} step={p.step} value={Number(v)} disabled={!on[p.key]} onChange={(e) => set(p.key, clampParam(p.key, e.target.value) as never)} />
              : <input id={id} className="input" type="number" aria-label={p.label} min={p.min} max={p.max} step={p.step} value={v === null ? '' : Number(v)} placeholder={p.key === 'seed' ? '未设置' : undefined} disabled={!on[p.key]} onChange={(e) => set(p.key, clampParam(p.key, e.target.value) as never)} />}
            <div className="hint">{p.desc}（{p.min} – {p.max}）</div>
          </div>
        )
      })}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCfg((c) => ({ ...DEFAULT_CONFIG, model: c.model, group: c.group, system: c.system })); setOn(DEFAULT_ENABLED) }}>恢复默认参数</button>
    </div>
  )
}

/* ---------------- message ---------------- */
function MessageItem({ m, busy, canRegen, isLast, onRegen, onSave, onDelete }: {
  m: Msg; busy: boolean; canRegen: boolean; isLast: boolean; onRegen: () => void; onSave: (text: string, resend: boolean) => void; onDelete: () => void
}) {
  const toast = useToast()
  const [editing, setEditing] = useState<string | null>(null)
  const pending = m.status === 'loading' || m.status === 'streaming'
  const user = m.role === 'user'
  const copy = async () => {
    if (!m.content) { toast('没有可复制的内容', 'warn'); return }
    const ok = await copyText(m.content)
    toast(ok ? '已复制' : '复制失败，请手动选择复制', ok ? 'ok' : 'err')
  }
  const guard = busy ? '请等待当前生成完成' : undefined
  return (
    <article className={`kbq-c-msg kbq-c-msg-${m.role}`} aria-label={user ? '你的消息' : '助手回复'}>
      <div className="kbq-c-msg-meta">
        <strong>{user ? '你' : '助手'}</strong>
        {!user && m.model && <span className="mono">{m.model}</span>}
        {m.demo && <span className="badge badge-warn">演示回复，未调用模型</span>}
        {!user && m.status === 'complete' && m.durationMs !== undefined && <span>{(m.durationMs / 1000).toFixed(1)}s</span>}
        {!user && m.usage && <span>{m.usage.total_tokens} tokens</span>}
        {m.status === 'stopped' && <span className="badge badge-outline">已停止</span>}
      </div>
      {editing !== null ? (
        <div className="kbq-c-edit">
          <label className="sr-only" htmlFor={`edit-${m.id}`}>编辑消息</label>
          <textarea id={`edit-${m.id}`} className="textarea" rows={4} value={editing} onChange={(e) => setEditing(e.target.value)} autoFocus
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) } }} />
          <div className="row-wrap">
            <button className="btn btn-sm" onClick={() => setEditing(null)}>取消</button>
            <button className="btn btn-sm" disabled={!editing.trim() || busy} onClick={() => { onSave(editing, false); setEditing(null) }}>保存</button>
            {user && <button className="btn btn-sm btn-primary" disabled={!editing.trim() || busy} onClick={() => { onSave(editing, true); setEditing(null) }}>保存并重新生成</button>}
          </div>
          {user && <div className="hint">「保存并重新生成」会删除这条消息之后的所有内容。</div>}
        </div>
      ) : (
        <div className="kbq-c-bubble">
          {m.reasoning && <details className="kbq-c-reason" open={m.status === 'streaming' && !m.content}><summary>思考过程</summary><div>{m.reasoning}</div></details>}
          {m.status === 'loading' && !m.content && <span className="row muted"><span className="kbq-c-spin" aria-hidden />正在思考…</span>}
          {user ? <p className="kbq-c-p">{m.content}</p> : <Rich text={m.content} />}
          {m.status === 'streaming' && <span className="kbq-c-caret" aria-hidden />}
          {m.status === 'error' && (
            <div className="kbq-c-err" role="alert">
              <strong>请求出错</strong>{m.errorCode && <span className="mono small"> · {m.errorCode}</span>}
              <div>{m.error}</div>
              <div className="row-wrap" style={{ marginTop: 6 }}>
                <button className="btn btn-sm" onClick={onRegen} disabled={busy}><Icon name="refresh" />重试</button>
                <button className="btn btn-sm btn-ghost" onClick={async () => { await copyText(m.error ?? ''); toast('已复制错误详情') }}>复制错误详情</button>
              </div>
            </div>
          )}
        </div>
      )}
      {editing === null && !pending && (
        <div className="kbq-c-actions" role="group" aria-label="消息操作">
          <button className="btn btn-ghost btn-sm btn-icon" aria-label="复制消息" title="复制" onClick={copy}><Icon name="copy" /></button>
          <button className="btn btn-ghost btn-sm btn-icon" aria-label="编辑消息" title={guard ?? '编辑'} disabled={busy} onClick={() => setEditing(m.content)}><Icon name="edit" /></button>
          {canRegen && m.status !== 'error' && <button className="btn btn-ghost btn-sm btn-icon" aria-label={isLast ? '重新生成' : '从这里重新生成'} title={guard ?? '重新生成'} disabled={busy} onClick={onRegen}><Icon name="refresh" /></button>}
          <button className="btn btn-ghost btn-sm btn-icon" aria-label="删除消息" title={guard ?? '删除'} disabled={busy} onClick={onDelete}><Icon name="trash" /></button>
        </div>
      )}
    </article>
  )
}
