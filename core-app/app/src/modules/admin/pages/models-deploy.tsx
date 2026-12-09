/**
 * 部署详情与日志（对齐 rc.52 features/models/components/dialogs/view-details-dialog.tsx、view-logs-dialog.tsx）：
 * GET /api/deployments/:id、/:id/containers、/:id/logs?container_id&stream&limit=500。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CopyButton, DemoNote, Dialog, Empty, ErrorState, Loading, Switch } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import type { AdminApi } from '../api'
import type { Deployment, DeploymentContainer } from '../types'

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined)

function useContainers(api: AdminApi, id: string) {
  const [list, setList] = useState<DeploymentContainer[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => { setErr(null); try { setList(await api.deploymentContainers(id)) } catch (e) { setErr(errMsg(e)) } }, [api, id])
  useEffect(() => { load() }, [load])
  return { list, err, load }
}

export function DeploymentDetailDialog({ api, demo, d, onClose, onLogs }: { api: AdminApi; demo: boolean; d: Deployment; onClose: () => void; onLogs: () => void }) {
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const ct = useContainers(api, d.id)
  const load = useCallback(async () => { setErr(null); try { setDetail(await api.deploymentDetail(d.id)) } catch (e) { setErr(errMsg(e)) } }, [api, d.id])
  useEffect(() => { load() }, [load])
  const locs = Array.isArray(detail?.locations) ? (detail!.locations as Record<string, unknown>[]).map((x) => `${String(x?.name ?? x?.id ?? '')}${x?.iso2 ? ` (${String(x.iso2)})` : ''}`).filter(Boolean) : []
  const json = useMemo(() => (detail ? JSON.stringify(detail, null, 2) : ''), [detail])
  return (
    <Dialog open onClose={onClose} title={`部署详情 · ${d.name}`} wide
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn" onClick={onLogs}>查看日志</button>
        <button className="btn btn-primary" onClick={() => { load(); ct.load() }}><Icon name="refresh" />刷新</button></>}>
      <div className="stack">
        <div className="row-wrap small"><span className="muted">部署 ID</span><span className="mono">{d.id}</span><CopyButton text={d.id} label="复制部署 ID" iconOnly /></div>
        {demo && <DemoNote>演示部署没有调用算力平台，详情来自本地记录，没有容器。</DemoNote>}
        {err ? <ErrorState message={`获取部署详情失败：${err}`} onRetry={load} /> : !detail ? <Loading rows={3} /> : <>
          <div className="kbq-a-grid2">
            <div className="kbq-a-tile"><div className="k">状态</div><div className="v">{String(detail.status ?? d.status_text ?? d.status)}</div></div>
            <div className="kbq-a-tile"><div className="k">硬件</div><div className="v">{[detail.brand_name, detail.hardware_name].filter(Boolean).map(String).join(' ') || d.hardware || '—'}</div></div>
            <div className="kbq-a-tile"><div className="k">GPU 总数</div><div className="v num">{String(detail.total_gpus ?? detail.hardware_qty ?? d.gpu_count)}</div></div>
            <div className="kbq-a-tile"><div className="k">容器</div><div className="v num">{ct.list?.length ?? '—'}</div></div>
          </div>
          {locs.length > 0 && <div className="kbq-a-tile"><div className="k">部署位置</div><div className="row-wrap" style={{ marginTop: 4 }}>{locs.map((l) => <span key={l} className="badge">{l}</span>)}</div></div>}
        </>}
        <div className="stack-sm"><strong className="small">容器</strong>
          {ct.err ? <ErrorState message={`获取容器失败：${ct.err}`} onRetry={ct.load} /> : !ct.list ? <Loading rows={2} /> : !ct.list.length ? <p className="small muted" style={{ margin: 0 }}>没有容器。</p>
            : <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{ct.list.map((c) => <li key={c.container_id} className="kbq-a-tile row-wrap">
              <span className="mono small ellipsis" style={{ flex: 1 }}>{c.container_id}</span>{c.status && <span className="badge">{c.status}</span>}
              {safeUrl(c.public_url) && <a className="btn btn-sm" href={safeUrl(c.public_url)} target="_blank" rel="noopener noreferrer">打开</a>}
            </li>)}</ul>}
        </div>
        {json && <details><summary className="small">原始 JSON</summary><pre className="kbq-a-log">{json}</pre></details>}
      </div>
    </Dialog>
  )
}

export function DeploymentLogsDialog({ api, demo, d, onClose }: { api: AdminApi; demo: boolean; d: Deployment; onClose: () => void }) {
  const ct = useContainers(api, d.id)
  const [cid, setCid] = useState('')
  const [stream, setStream] = useState<'stdout' | 'stderr' | 'all'>('stdout')
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(false)
  const [follow, setFollow] = useState(true)
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => { if (!cid && ct.list?.[0]) setCid(ct.list[0].container_id) }, [ct.list, cid])
  const load = useCallback(async () => {
    if (!cid) return
    setBusy(true)
    try { setText(await api.deploymentLogs(d.id, { container_id: cid, stream, limit: 500 })); setErr(null) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }, [api, d.id, cid, stream])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (!auto) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [auto, load])
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [text, follow])
  const download = () => {
    if (!text) return
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a'); a.href = url; a.download = `deployment-${d.id}-${cid || 'logs'}.txt`; a.click(); URL.revokeObjectURL(url)
  }
  return (
    <Dialog open onClose={onClose} title={`部署日志 · ${d.name}`} wide
      footer={<><Switch checked={auto} onChange={setAuto} label="每 5 秒刷新" /><span className="spacer" /><button className="btn" onClick={onClose}>关闭</button>
        <button className="btn" disabled={!text} onClick={download}><Icon name="download" />下载</button>
        <button className="btn btn-primary" disabled={busy || !cid} onClick={() => { ct.load(); load() }}>{busy ? '读取中…' : '刷新'}</button></>}>
      <div className="stack">
        {demo && <DemoNote>演示部署没有真实容器，无法读取日志。</DemoNote>}
        <div className="row-wrap">
          <select className="select" aria-label="容器" value={cid} disabled={!ct.list?.length} onChange={(e) => setCid(e.target.value)} style={{ flex: 1, minWidth: 200 }}>
            {!ct.list ? <option value="">加载中…</option> : !ct.list.length ? <option value="">没有容器</option> : ct.list.map((c) => <option key={c.container_id} value={c.container_id}>{c.container_id}{c.status ? `（${c.status}）` : ''}</option>)}
          </select>
          <select className="select" aria-label="输出流" value={stream} onChange={(e) => setStream(e.target.value as typeof stream)}><option value="stdout">stdout</option><option value="stderr">stderr</option><option value="all">全部</option></select>
        </div>
        {ct.err && <ErrorState message={`获取容器失败：${ct.err}`} onRetry={ct.load} />}
        {ct.list && !ct.list.length ? <Empty title="没有容器" /> : err ? <ErrorState message={`读取日志失败：${err}`} onRetry={load} /> : text === null ? (cid ? <Loading rows={4} /> : null)
          : !text.trim() ? <Empty title="暂无日志" /> : <pre ref={box} className="kbq-a-log" tabIndex={0} aria-label="日志内容"
            onScroll={(e) => { const t = e.currentTarget; setFollow(t.scrollHeight - t.scrollTop - t.clientHeight < 50) }}>{text}</pre>}
      </div>
    </Dialog>
  )
}
