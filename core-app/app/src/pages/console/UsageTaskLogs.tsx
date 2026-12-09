// Drawing (Midjourney proxy) and async task logs — rc.52 usage-logs drawing /
// task sections. Endpoints: GET /api/mj | /api/mj/self (mj_id, channel_id,
// start/end, p, page_size; submit_time in ms) and GET /api/task | /api/task/self
// (task_id, channel_id, start/end); task outputs via GET /api/task/:id/artifacts.
import { useState } from 'react'
import { api } from '../../lib/api'
import { useApi, useQueryState } from '../../hooks'
import { useSession } from '../../lib/session'
import { isAdmin } from '../../lib/roles'
import { dt, fmtQuota } from '../../lib/format'
import { DataTable, Dialog, Empty, Pager, Seg } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { AudioDialog, ImageDialog, safeMediaUrl, TextDialog, type AudioClip } from './UsageLogDialogs'

const TASK_STATUS: Record<string, [string, string]> = { SUCCESS: ['成功', 'badge-ok'], FAILURE: ['失败', 'badge-danger'], IN_PROGRESS: ['进行中', 'badge-info'], SUBMITTED: ['已提交', ''], QUEUED: ['排队中', ''], NOT_START: ['未开始', ''], MODAL: ['等待操作', 'badge-warn'], UNKNOWN: ['未知', ''] }
const statusBadge = (s: string) => { const [l, c] = TASK_STATUS[s] ?? [s, '']; return <span className={`badge ${c}`}>{l}</span> }
const toTs = (s: string) => (s ? Math.floor(new Date(s).getTime() / 1000) : undefined)
const msToSec = (v?: number) => (v ? Math.floor(v / 1000) : 0)

function parseClips(data: unknown): AudioClip[] {
  let v: unknown = data
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return [] } }
  return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as AudioClip[] : []
}

export function TaskLogs({ kind }: { kind: 'drawing' | 'task' }) {
  const { user } = useSession()
  const admin = isAdmin(user?.role)
  const q = useQueryState()
  const scope = admin ? q.get('scope', 'all') : 'self'
  const all = scope === 'all'
  const page = Number(q.get('p', '1')), size = Number(q.get('size', '10'))
  const base = kind === 'drawing' ? '/api/mj' : '/api/task'
  const idKey = kind === 'drawing' ? 'mj_id' : 'task_id'
  const params = { p: page, page_size: size, [idKey]: q.get('taskId'), channel_id: all ? q.get('channel') : '', start_timestamp: toTs(q.get('start')), end_timestamp: toTs(q.get('end')) }
  const list = useApi<{ items: any[]; total: number }>(all ? base : `${base}/self`, params)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const v = (k: string) => draft[k] ?? q.get(k)
  const d = (k: string) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  const [detail, setDetail] = useState<any>(null)
  const [prompt, setPrompt] = useState<{ text: string; en?: string } | null>(null)
  const [fail, setFail] = useState<string | null>(null)
  const [image, setImage] = useState<{ url: string; id?: string } | null>(null)
  const [audio, setAudio] = useState<{ clips: AudioClip[]; loading?: boolean; error?: string } | null>(null)
  const [artifacts, setArtifacts] = useState<{ id: string; loading: boolean; error?: string; items: { key: string; type: string; content_url: string }[] } | null>(null)

  const openOutputs = async (t: any) => {
    const legacy = parseClips(t.data)
    if (legacy.some((c) => c.audio_url)) { setAudio({ clips: legacy }); return }
    setArtifacts({ id: t.task_id, loading: true, items: [] })
    const r = await api<{ artifacts?: any[]; legacy_audio_clips?: unknown; legacy_content_url?: string }>('GET', `/api/task/${encodeURIComponent(t.task_id)}/artifacts`)
    if (!r.success) { setArtifacts({ id: t.task_id, loading: false, error: r.message || '获取产物失败', items: [] }); return }
    const clips = parseClips(r.data?.legacy_audio_clips)
    if (clips.length) { setArtifacts(null); setAudio({ clips }); return }
    const items = (Array.isArray(r.data?.artifacts) ? r.data!.artifacts : []).filter((a: any) => a && typeof a.key === 'string' && ['image', 'video', 'audio', 'file'].includes(a.type))
    if (r.data?.legacy_content_url) items.push({ key: 'content', type: 'video', content_url: r.data.legacy_content_url })
    setArtifacts({ id: t.task_id, loading: false, items })
  }

  const drawingCols = [
    { key: 'time', title: '提交时间', render: (t: any) => <span className="num nowrap">{dt(msToSec(t.submit_time))}</span> },
    { key: 'img', title: '图片', mobile: false as const, render: (t: any) => { const src = safeMediaUrl(t.image_url); return src ? <button type="button" className="thumb-btn" onClick={() => setImage({ url: t.image_url, id: t.mj_id })} aria-label={`预览任务 ${t.mj_id} 的图片`}><img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" /></button> : <span className="muted">—</span> } },
    { key: 'id', title: '任务 ID', mobile: 'title' as const, render: (t: any) => <span className="mono small">{t.mj_id}</span> },
    { key: 'act', title: '动作', render: (t: any) => t.action },
    ...(all ? [{ key: 'ch', title: '渠道', render: (t: any) => `#${t.channel_id}` }] : []),
    { key: 'st', title: '状态', render: (t: any) => statusBadge(t.status) },
    { key: 'pg', title: '进度', render: (t: any) => <div style={{ minWidth: 80 }}><div className="progress" aria-label={`进度 ${t.progress}`}><span style={{ width: t.progress || '0%' }} /></div><span className="xs muted">{t.progress}</span></div> },
    { key: 'pr', title: '提示词', render: (t: any) => t.prompt ? <button type="button" className="btn btn-ghost btn-sm" style={{ maxWidth: 200 }} onClick={() => setPrompt({ text: t.prompt, en: t.prompt_en })}><span className="ellipsis">{t.prompt}</span></button> : '—' },
  ]
  const taskCols = [
    { key: 'time', title: '提交时间', render: (t: any) => <span className="num nowrap">{dt(t.submit_time)}</span> },
    { key: 'id', title: '任务 ID', mobile: 'title' as const, render: (t: any) => <span className="mono small">{t.task_id}</span> },
    ...(all ? [{ key: 'u', title: '用户', render: (t: any) => t.username || `#${t.user_id}` }, { key: 'ch', title: '渠道', render: (t: any) => `#${t.channel_id}` }] : []),
    { key: 'pf', title: '平台 / 动作', render: (t: any) => `${t.platform} · ${t.action}` },
    { key: 'st', title: '状态', render: (t: any) => statusBadge(t.status) },
    { key: 'pg', title: '进度', render: (t: any) => <div style={{ minWidth: 80 }}><div className="progress" aria-label={`进度 ${t.progress}`}><span style={{ width: t.progress || '0%' }} /></div><span className="xs muted">{t.progress}</span></div> },
    { key: 'q', title: '费用', render: (t: any) => fmtQuota(t.quota) },
  ]

  return (
    <div className="card">
      <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set(draft); setDraft({}) }}>
        {admin && <Seg label="数据范围" value={scope} onChange={(s) => q.set({ scope: s })} options={[{ value: 'all', label: '全站' }, { value: 'self', label: '仅自己' }]} />}
        <input className="input mono" placeholder="任务 ID" aria-label="任务 ID" value={v('taskId')} onChange={d('taskId')} />
        {all && <input className="input" placeholder="渠道 ID" aria-label="渠道 ID" inputMode="numeric" value={v('channel')} onChange={d('channel')} />}
        <input className="input" type="datetime-local" aria-label="开始时间" value={v('start')} onChange={d('start')} />
        <input className="input" type="datetime-local" aria-label="结束时间" value={v('end')} onChange={d('end')} />
        <button className="btn btn-sm btn-primary" type="submit">查询</button>
        <button className="btn btn-sm" type="button" onClick={() => { setDraft({}); q.set({ taskId: '', channel: '', start: '', end: '' }) }}>重置</button>
        <span className="spacer" /><button className="btn btn-sm btn-ghost" type="button" onClick={list.reload}><Icon name="refresh" />刷新</button>
      </form>
      <DataTable label={kind === 'drawing' ? '绘图任务' : '异步任务'} rows={list.data?.items ?? []} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<Empty title={kind === 'drawing' ? '暂无绘图任务' : '暂无任务'} />}
        cols={kind === 'drawing' ? drawingCols : taskCols}
        actions={(t) => <>
          {t.status === 'FAILURE' && t.fail_reason && <button className="btn btn-ghost btn-sm" onClick={() => setFail(t.fail_reason)}>失败原因</button>}
          {kind === 'task' && t.status === 'SUCCESS' && !t.result_discarded && <button className="btn btn-ghost btn-sm" onClick={() => openOutputs(t)}>{parseClips(t.data).length ? '试听' : '产物'}</button>}
          <button className="btn btn-ghost btn-sm" onClick={() => setDetail(t)}>详情</button>
        </>} />
      <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />

      <Dialog open={!!detail} onClose={() => setDetail(null)} title="任务详情">
        {detail && <dl className="kv-list">
          <dt>任务 ID</dt><dd className="mono">{detail.mj_id ?? detail.task_id}</dd>
          <dt>平台 / 动作</dt><dd>{detail.platform ?? 'midjourney'} · {detail.action}</dd>
          <dt>状态</dt><dd>{statusBadge(detail.status)} {detail.progress}</dd>
          {(detail.prompt || detail.properties?.input) && <><dt>提示词</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{detail.prompt || detail.properties?.input}</dd></>}
          {detail.prompt_en && <><dt>提示词（英文）</dt><dd>{detail.prompt_en}</dd></>}
          <dt>提交</dt><dd>{dt(kind === 'drawing' ? msToSec(detail.submit_time) : detail.submit_time)}</dd>
          <dt>完成</dt><dd>{dt(kind === 'drawing' ? msToSec(detail.finish_time) : detail.finish_time)}</dd>
          {detail.quota !== undefined && <><dt>费用</dt><dd>{fmtQuota(detail.quota)}</dd></>}
          {detail.fail_reason && <><dt>失败原因</dt><dd className="danger-text">{detail.fail_reason}</dd></>}
        </dl>}
      </Dialog>
      <TextDialog open={!!prompt} onClose={() => setPrompt(null)} title="提示词详情" text={prompt?.text ?? ''} textEn={prompt?.en} />
      <TextDialog open={fail !== null} onClose={() => setFail(null)} title="失败原因" text={fail ?? ''} danger />
      <ImageDialog open={!!image} onClose={() => setImage(null)} url={image?.url ?? ''} taskId={image?.id} />
      <AudioDialog open={!!audio} onClose={() => setAudio(null)} clips={audio?.clips ?? []} loading={audio?.loading} error={audio?.error} />
      <Dialog open={!!artifacts} onClose={() => setArtifacts(null)} title="任务产物" wide>
        {artifacts && (artifacts.loading ? <p className="small muted" role="status">加载中…</p> : artifacts.error ? <p className="danger-text" role="alert">{artifacts.error}</p> : !artifacts.items.length ? <Empty title="该任务没有可预览的产物" /> :
          <div className="stack">{artifacts.items.map((a) => {
            const src = safeMediaUrl(a.content_url, a.type === 'video' ? 'video' : a.type === 'audio' ? 'audio' : 'image')
            return <div key={a.key} className="stack-sm"><div className="xs muted">{a.key} · {a.type}</div>
              {!src ? <span className="muted small">地址不可预览</span>
                : a.type === 'image' ? <div className="media-box"><img src={src} alt={`产物 ${a.key}`} referrerPolicy="no-referrer" /></div>
                  : a.type === 'video' ? <div className="media-box"><video src={src} controls preload="metadata" aria-label={`产物 ${a.key}`} /></div>
                    : a.type === 'audio' ? <audio src={src} controls preload="none" aria-label={`产物 ${a.key}`} style={{ width: '100%' }} />
                      : <a href={src} target="_blank" rel="noreferrer noopener">下载文件</a>}
            </div>
          })}</div>)}
      </Dialog>
    </div>
  )
}
