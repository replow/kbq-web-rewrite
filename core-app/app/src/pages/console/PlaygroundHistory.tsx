// Playground conversation history (local only). Isolated per mode:
//   localStorage['kbq.pg.<mode>.sessions'] = [{ id, title, createdAt, updatedAt }]
//   localStorage['kbq.pg.<mode>.msgs.<id>'] = Msg[]
//   localStorage['kbq.pg.<mode>.current']  = id
// The pre-history single list ('kbq.pg.<mode>.messages') is migrated into the first session.
import { useState } from 'react'
import { getMode } from '../../lib/mode'
import { Dialog, useConfirm } from '../../components/ui'

export interface SessionMeta { id: string; title: string; createdAt: number; updatedAt: number }

const key = (k: string) => `kbq.pg.${getMode()}.${k}`
function read<T>(k: string, def: T): T { try { const r = localStorage.getItem(key(k)); return r ? JSON.parse(r) as T : def } catch { return def } }
function write(k: string, v: unknown) { try { localStorage.setItem(key(k), JSON.stringify(v)) } catch { /* quota / private mode */ } }
function drop(k: string) { try { localStorage.removeItem(key(k)) } catch { /* ignore */ } }
export const newSessionId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

export function loadSessions(): { sessions: SessionMeta[]; current: string } {
  let sessions = read<SessionMeta[]>('sessions', [])
  if (!Array.isArray(sessions)) sessions = []
  if (!sessions.length) {
    const id = newSessionId(), t = Date.now()
    const legacy = read<unknown[]>('messages', [])
    sessions = [{ id, title: '新对话', createdAt: t, updatedAt: t }]
    write('sessions', sessions)
    if (Array.isArray(legacy) && legacy.length) { write(`msgs.${id}`, legacy); drop('messages') }
  }
  const cur = read<string>('current', '')
  return { sessions, current: sessions.some((s) => s.id === cur) ? cur : sessions[0].id }
}
export const loadMessages = <T,>(id: string): T[] => { const v = read<T[]>(`msgs.${id}`, []); return Array.isArray(v) ? v : [] }
export const saveMessages = (id: string, msgs: unknown[]) => write(`msgs.${id}`, msgs)
export const saveSessions = (s: SessionMeta[]) => write('sessions', s)
export const saveCurrent = (id: string) => write('current', id)
export const dropMessages = (id: string) => drop(`msgs.${id}`)

/** First user message, trimmed, as automatic title. */
export function autoTitle(text: string) { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 24 ? `${t.slice(0, 24)}…` : t || '新对话' }

export function HistoryList({ sessions, current, busy, onNew, onSwitch, onRename, onDelete }: {
  sessions: SessionMeta[]; current: string; busy: boolean
  onNew: () => void; onSwitch: (id: string) => void; onRename: (id: string, title: string) => void; onDelete: (id: string) => void
}) {
  const confirm = useConfirm()
  const [renaming, setRenaming] = useState<SessionMeta | null>(null)
  const [title, setTitle] = useState('')
  const [err, setErr] = useState('')
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  const submitRename = () => {
    const t = title.trim()
    if (!t) { setErr('请输入名称'); return }
    if (t.length > 40) { setErr('最多 40 个字'); return }
    onRename(renaming!.id, t); setRenaming(null)
  }
  return (
    <div className="stack-sm">
      <div className="row"><b className="small">历史会话</b><span className="xs muted">（{sessions.length}）</span><span className="spacer" /><button type="button" className="btn btn-sm" disabled={busy} onClick={onNew}>新建</button></div>
      <ul className="stack-sm" aria-label="历史会话" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 240, overflowY: 'auto' }}>
        {sorted.map((s) => {
          const active = s.id === current
          return <li key={s.id} className="row" style={{ gap: 4, borderRadius: 'var(--r-md)', background: active ? 'var(--bg-muted)' : undefined, padding: '2px 4px' }}>
            <button type="button" className="btn btn-ghost btn-sm ellipsis" style={{ flex: 1, justifyContent: 'flex-start', minWidth: 0, minHeight: 36 }} aria-current={active ? 'true' : undefined} disabled={busy && !active} onClick={() => onSwitch(s.id)} title={s.title}>
              <span className="ellipsis">{s.title}</span></button>
            <button type="button" className="btn btn-ghost btn-sm" aria-label={`重命名「${s.title}」`} disabled={busy} onClick={() => { setRenaming(s); setTitle(s.title); setErr('') }}>改名</button>
            <button type="button" className="btn btn-ghost btn-sm danger-text" aria-label={`删除「${s.title}」`} disabled={busy} onClick={async () => { if (await confirm({ title: '删除会话', body: `将删除「${s.title}」及其全部消息（仅本浏览器中的记录），无法撤销。`, danger: true, confirmText: '删除' })) onDelete(s.id) }}>删除</button>
          </li>
        })}
      </ul>
      <p className="xs muted">会话只保存在本浏览器中，{getMode() === 'demo' ? '演示与真实模式分开保存。' : '与演示模式的记录互不影响。'}</p>
      <Dialog open={!!renaming} onClose={() => setRenaming(null)} title="重命名会话" footer={<><button className="btn" onClick={() => setRenaming(null)}>取消</button><button className="btn btn-primary" onClick={submitRename}>保存</button></>}>
        <form onSubmit={(e) => { e.preventDefault(); submitRename() }} className="field">
          <label htmlFor="pg-rename">会话名称</label>
          <input id="pg-rename" className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} data-autofocus aria-invalid={!!err} />
          {err && <div className="err" role="alert">{err}</div>}
        </form>
      </Dialog>
    </div>
  )
}
