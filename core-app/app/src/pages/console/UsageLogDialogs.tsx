// Usage-log dialogs (rc.52 usage-logs/components/dialogs/*): prompt, fail
// reason, image preview, audio preview, user info (admin), channel-affinity
// cache stats (admin) and the log export dialog. Media previews only load the
// URL given by the log, with referrerPolicy=no-referrer where the element
// supports it; demo data uses local data: URLs.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, getAccessToken } from '../../lib/api'
import { getMode } from '../../lib/mode'
import { useApi } from '../../hooks'
import { useSession } from '../../lib/session'
import { compact, dt, fmtQuota } from '../../lib/format'
import { CopyButton, Dialog, Empty, ErrorState, Field, Loading, useToast } from '../../components/ui'
import { csvLine, downloadCsv } from './DashboardShared'
import '../../styles/console-data.css'

/** Only http(s) URLs (and data: media in demo mode) are ever loaded. */
export function safeMediaUrl(url: unknown, kind: 'image' | 'audio' | 'video' = 'image'): string | null {
  if (typeof url !== 'string' || !url.trim()) return null
  const u = url.trim()
  if (getMode() === 'demo' && u.startsWith(`data:${kind}/`)) return u
  try { const p = new URL(u, location.origin); return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : null } catch { return null }
}

export function TextDialog({ open, onClose, title, text, textEn, danger }: { open: boolean; onClose: () => void; title: string; text: string; textEn?: string; danger?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="stack">
        <div className="stack-sm"><div className="row"><span className="label small">{danger ? '错误信息' : '提示词'}</span><span className="spacer" /><CopyButton text={text || ''} /></div><pre className={`pre-box${danger ? ' danger' : ''}`}>{text || '-'}</pre></div>
        {textEn && <div className="stack-sm"><div className="row"><span className="label small">提示词（英文）</span><span className="spacer" /><CopyButton text={textEn} /></div><pre className="pre-box">{textEn}</pre></div>}
      </div>
    </Dialog>
  )
}

export function ImageDialog({ open, onClose, url, taskId }: { open: boolean; onClose: () => void; url: string; taskId?: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading')
  useEffect(() => { if (open) setState('loading') }, [open, url])
  const src = safeMediaUrl(url, 'image')
  return (
    <Dialog open={open} onClose={onClose} title="图片预览" wide>
      <div className="stack-sm">
        {taskId && <div className="xs muted">任务 ID：<span className="mono">{taskId}</span></div>}
        <div className="media-box" aria-busy={state === 'loading'}>
          {src ? <img src={src} alt={taskId ? `任务 ${taskId} 的生成图片` : '生成图片'} referrerPolicy="no-referrer" loading="lazy" onLoad={() => setState('ok')} onError={() => setState('err')} style={{ opacity: state === 'ok' ? 1 : 0 }} /> : null}
          {(!src || state !== 'ok') && <div className="state-msg" role="status">{!src ? '地址不可预览（仅支持 http/https）' : state === 'err' ? '图片加载失败' : '加载中…'}</div>}
        </div>
        {src && !src.startsWith('data:') && <div className="row" style={{ minWidth: 0 }}><code className="inline-code ellipsis mono xs">{src}</code><span className="spacer" /><CopyButton text={src} label="复制链接" /></div>}
      </div>
    </Dialog>
  )
}

export interface AudioClip { clip_id?: string; id?: string; title?: string; tags?: string; duration?: number; audio_url?: string; image_url?: string; image_large_url?: string; metadata?: { tags?: string; duration?: number } }
const fmtDur = (s?: number) => (!s || s <= 0 ? '--:--' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`)

function AudioClipCard({ clip }: { clip: AudioClip }) {
  const [err, setErr] = useState(false)
  const src = safeMediaUrl(clip.audio_url, 'audio')
  const img = safeMediaUrl(clip.image_url || clip.image_large_url, 'image')
  const title = clip.title || '未命名'
  if (!src) return null
  return (
    <div className="audio-clip">
      {img && <img src={img} alt="" referrerPolicy="no-referrer" onError={(e) => { (e.target as HTMLElement).style.display = 'none' }} />}
      <div style={{ minWidth: 0, flex: 1 }} className="stack-sm">
        <div className="row" style={{ minWidth: 0 }}><span className="ellipsis small" style={{ fontWeight: 500 }}>{title}</span><span className="badge">{fmtDur(clip.duration || clip.metadata?.duration)}</span></div>
        {(clip.tags || clip.metadata?.tags) && <div className="xs muted ellipsis">{clip.tags || clip.metadata?.tags}</div>}
        {err ? <div className="row-wrap xs"><span className="danger-text">音频播放失败</span>{!src.startsWith('data:') && <><a href={src} target="_blank" rel="noreferrer noopener">新标签页打开</a><CopyButton text={src} label="复制链接" /></>}</div>
          : <audio src={src} controls preload="none" onError={() => setErr(true)} aria-label={`播放 ${title}`} />}
      </div>
    </div>
  )
}

export function AudioDialog({ open, onClose, clips, loading, error }: { open: boolean; onClose: () => void; clips: AudioClip[]; loading?: boolean; error?: string }) {
  const playable = clips.filter((c) => safeMediaUrl(c.audio_url, 'audio'))
  return (
    <Dialog open={open} onClose={onClose} title="音频预览">
      {loading ? <Loading rows={2} /> : error ? <ErrorState message={error} /> : !playable.length ? <Empty title="无可播放的音频" /> : <div className="stack-sm">{playable.map((c, i) => <AudioClipCard key={c.clip_id || c.id || i} clip={c} />)}</div>}
    </Dialog>
  )
}

/** GET /api/user/:id (admin) — rc.52 user-info-dialog. */
export function UserInfoDialog({ userId, onClose }: { userId: number | null; onClose: () => void }) {
  const q = useApi<any>(userId ? `/api/user/${userId}` : null)
  const u = q.data
  const item = (k: string, v: ReactNode) => <><dt>{k}</dt><dd>{v}</dd></>
  return (
    <Dialog open={!!userId} onClose={onClose} title="用户信息">
      {q.loading ? <Loading rows={3} /> : q.error ? <ErrorState message={q.error} onRetry={q.reload} /> : !u ? <Empty title="暂无用户信息" /> :
        <dl className="kv-list">
          {item('用户名', u.username)}{u.display_name && item('显示名称', u.display_name)}
          {item('余额', fmtQuota(u.quota))}{item('已用额度', fmtQuota(u.used_quota))}
          {item('请求次数', compact(u.request_count ?? 0))}{u.group && item('用户分组', u.group)}
          {u.aff_code && item('邀请码', <span className="mono">{u.aff_code}</span>)}{u.aff_count !== undefined && item('邀请人数', compact(u.aff_count))}
          {u.aff_quota > 0 && item('邀请奖励', fmtQuota(u.aff_quota))}{u.remark && item('备注', u.remark)}
        </dl>}
    </Dialog>
  )
}

export interface AffinityTarget { rule_name: string; using_group: string; key_hint: string; key_fp: string }
/** GET /api/log/channel_affinity_usage_cache (admin) — rc.52 channel-affinity cache-stats-dialog. */
export function CacheStatsDialog({ target, onClose }: { target: AffinityTarget | null; onClose: () => void }) {
  const q = useApi<Record<string, any>>(target?.rule_name && target.key_fp ? '/api/log/channel_affinity_usage_cache' : null, target ? { ...target } : undefined)
  const s = q.data ?? {}
  const rate = (h: number, t: number) => (t > 0 ? `${((h / t) * 100).toFixed(2)}%` : '-')
  const rows: [string, ReactNode][] = []
  if (s.rule_name || target?.rule_name) rows.push(['规则', s.rule_name || target?.rule_name])
  if (s.using_group || target?.using_group) rows.push(['分组', s.using_group || target?.using_group])
  if (target?.key_hint) rows.push(['Key 摘要', target.key_hint])
  if (s.key_fp || target?.key_fp) rows.push(['Key 指纹', <span className="mono">{s.key_fp || target?.key_fp}</span>])
  if (Number(s.window_seconds) > 0) rows.push(['TTL（秒）', s.window_seconds])
  if (Number(s.total) > 0) rows.push(['命中率', `${s.hit}/${s.total} (${rate(Number(s.hit), Number(s.total))})`])
  if (Number(s.last_seen_at) > 0) rows.push(['最近出现', dt(s.last_seen_at)])
  for (const [k, l] of [['prompt_tokens', 'Prompt tokens'], ['cached_tokens', 'Cached tokens'], ['completion_tokens', 'Completion tokens'], ['total_tokens', 'Total tokens']]) if (Number(s[k]) > 0) rows.push([l, compact(Number(s[k]))])
  return (
    <Dialog open={!!target} onClose={onClose} title="渠道亲和：上游缓存命中">
      <div className="stack-sm">
        <p className="xs muted">命中判定：usage 中存在 cached tokens 即计为命中。</p>
        {q.loading ? <Loading rows={3} /> : q.error ? <ErrorState message={q.error} onRetry={q.reload} /> : !q.data ? <Empty title="暂无数据" /> :
          <dl className="kv-list">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>}
      </div>
    </Dialog>
  )
}

/* ---------------- export (rc.52 export-logs-dialog + lib/export.ts) ---------------- */
const LOG_TYPE_LABEL: Record<string, string> = { '0': '未知', '1': '充值', '2': '消费', '3': '管理', '4': '系统', '5': '错误', '6': '退款', '7': '签到' }
export function parseOther(o: unknown): Record<string, any> { if (o && typeof o === 'object') return o as any; try { return JSON.parse(String(o || '{}')) || {} } catch { return {} } }
export function cacheTokens(l: any) {
  const o = parseOther(l.other)
  const write = (Number(o.cache_creation_tokens_5m) || 0) + (Number(o.cache_creation_tokens_1h) || 0) || Number(o.cache_creation_tokens) || 0
  return { read: Number(o.cache_tokens) || 0, write }
}
function csvHeader(admin: boolean) { return ['时间', '类型', ...(admin ? ['用户'] : []), '令牌', '分组', '模型', ...(admin ? ['渠道'] : []), '流式', '输入 Tokens', '输出 Tokens', '缓存读取', '缓存写入', '费用', '耗时', 'IP', '请求 ID', '详情'] }
function csvRow(l: any, admin: boolean) {
  const usage = l.type === 2 || l.type === 5
  const c = cacheTokens(l)
  return [dt(l.created_at), LOG_TYPE_LABEL[String(l.type)] ?? String(l.type), ...(admin ? [l.username ?? ''] : []), l.token_name ?? '', l.group ?? '', l.model_name ?? '',
    ...(admin ? [l.channel ? (l.channel_name ? `#${l.channel} ${l.channel_name}` : `#${l.channel}`) : ''] : []),
    usage ? (l.is_stream ? '是' : '否') : '', usage ? l.prompt_tokens ?? 0 : '', usage ? l.completion_tokens ?? 0 : '', usage ? c.read : '', usage ? c.write : '',
    usage ? fmtQuota(l.quota ?? 0) : '', usage ? `${l.use_time ?? 0}s` : '', l.ip ?? '', l.request_id ?? '', l.content ?? '']
}

async function streamExport(path: string, params: Record<string, unknown>, signal: AbortSignal, onLog: (l: any) => void): Promise<number> {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') qs.set(k, String(v)) })
  const tk = getAccessToken()
  const res = await fetch(`${path}?${qs}`, { credentials: 'include', headers: tk ? { Authorization: `Bearer ${tk}` } : {}, signal })
  if (!res.ok || !res.body) { const j = await res.json().catch(() => null); throw new Error(j?.message || `HTTP ${res.status}`) }
  const reader = res.body.getReader(), dec = new TextDecoder()
  let buf = '', result: any = null
  for (;;) {
    const { done, value } = await reader.read()
    buf += done ? dec.decode() : dec.decode(value, { stream: true })
    const lines = buf.split('\n'); buf = done ? '' : lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      let p: any
      try { p = JSON.parse(line) } catch { throw new Error('导出数据格式错误') }
      if (typeof p.success === 'boolean') result = p; else onLog(p)
    }
    if (done) break
  }
  if (result?.success !== true) throw new Error(result?.message || '导出未完成')
  return result.data?.count ?? 0
}

export function ExportLogsDialog({ open, onClose, admin, listPath, params, defaultStart, defaultEnd }: {
  open: boolean; onClose: () => void; admin: boolean; listPath: string; params: Record<string, unknown>; defaultStart?: number; defaultEnd?: number
}) {
  const { status } = useSession()
  const toast = useToast()
  const maxDays = Number(status.log_max_range_days) || 365
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return Math.floor(d.getTime() / 1000) }
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)
  const toLocal = (ts: number) => { const d = new Date(ts * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
  useEffect(() => {
    if (open) { setStart(toLocal(defaultStart ?? today0())); setEnd(toLocal(defaultEnd ?? Math.floor(Date.now() / 1000))); setCount(null) }
    else abort.current?.abort()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const s = start ? Math.floor(new Date(start).getTime() / 1000) : NaN, e = end ? Math.floor(new Date(end).getTime() / 1000) : NaN
  let rangeErr = ''
  if (Number.isFinite(s) && Number.isFinite(e)) {
    if (e < s) rangeErr = '结束时间必须晚于开始时间'
    else if (Math.min(e, Date.now() / 1000) - s > maxDays * 86400) rangeErr = `时间范围不能超过 ${maxDays} 天`
  }
  const exporting = count !== null
  const can = Number.isFinite(s) && Number.isFinite(e) && !rangeErr && !exporting
  const run = async () => {
    const ctrl = new AbortController(); abort.current = ctrl
    const lines = [csvLine(csvHeader(admin))]
    setCount(0)
    const p = { ...params, p: undefined, page_size: undefined, start_timestamp: s, end_timestamp: e }
    try {
      let n = 0
      if (getMode() === 'demo') {
        // demo: no streaming backend; page through the in-memory list
        for (let pg = 1; pg < 200; pg++) {
          const r = await api<{ items: any[]; total: number }>('GET', listPath, { ...p, p: pg, page_size: 100 })
          if (!r.success) throw new Error(r.message || '导出失败')
          r.data!.items.forEach((l) => lines.push(csvLine(csvRow(l, admin))))
          n += r.data!.items.length; setCount(n)
          if (ctrl.signal.aborted) throw new Error('已取消')
          if (n >= r.data!.total || !r.data!.items.length) break
        }
      } else {
        // rc.52: GET /api/log/export (admin) | /api/log/self/export — NDJSON, last line is the API result
        n = await streamExport(`${admin ? '/api/log' : '/api/log/self'}/export`, p, ctrl.signal, (l) => { lines.push(csvLine(csvRow(l, admin))); if (lines.length % 500 === 0) setCount(lines.length - 1) })
      }
      const ymd = (t: number) => new Date(t * 1000).toISOString().slice(0, 10).replace(/-/g, '')
      downloadCsv(`usage-logs-${ymd(s)}-${ymd(e)}.csv`, lines)
      toast(`已导出 ${n} 条日志${getMode() === 'demo' ? '（演示数据）' : ''}`)
      onClose()
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast((err as Error).message || '导出失败', 'err')
    } finally { abort.current = null; setCount(null) }
  }
  return (
    <Dialog open={open} onClose={onClose} title="导出日志"
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" onClick={run} disabled={!can} aria-busy={exporting}>{exporting ? '导出中…' : '导出'}</button></>}>
      <div className="stack">
        <p className="small muted">选择不超过 {maxDays} 天的时间范围；本页的其他筛选条件同样生效。导出文件在浏览器本地生成。</p>
        <div className="grid-2">
          <Field label="开始时间" htmlFor="ex-start"><input id="ex-start" className="input" type="datetime-local" value={start} onChange={(x) => setStart(x.target.value)} /></Field>
          <Field label="结束时间" htmlFor="ex-end"><input id="ex-end" className="input" type="datetime-local" value={end} onChange={(x) => setEnd(x.target.value)} /></Field>
        </div>
        {rangeErr && <div className="err" role="alert">{rangeErr}</div>}
        {exporting && <p className="small muted" aria-live="polite">已导出 {count} 条…</p>}
      </div>
    </Dialog>
  )
}
