import { useEffect, useState } from 'react'
import { useApi, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { uptimePct } from '../../lib/format'
import { Empty, ErrorState, Loading } from '../../components/ui'
import '../../styles/public.css'

/** One Uptime Kuma group as returned by GET /api/uptime/status (rc.52 controller/uptime_kuma.go). */
interface Monitor { name: string; uptime: number; status: number; group?: string }
interface Group { categoryName: string; monitors: Monitor[] | null }

/** Uptime Kuma heartbeat status codes. */
const STATUS: Record<number, { label: string; cls: string }> = {
  1: { label: '正常', cls: 'badge-ok' },
  0: { label: '异常', cls: 'badge-danger' },
  2: { label: '检测中', cls: 'badge-warn' },
  3: { label: '维护中', cls: 'badge-info' },
}

/** /monitor — public service status from the admin-configured Uptime Kuma groups. */
export default function MonitorPage() {
  useTitle('模型监控')
  const { status } = useSession()
  const enabled = status.uptime_kuma_enabled !== false
  const { data, loading, error, reload } = useApi<Group[]>(enabled ? '/api/uptime/status' : null)
  const [auto, setAuto] = useState(true)
  const [at, setAt] = useState(() => Date.now())

  // Refresh every 60s while the tab is visible (the backend proxies Kuma on each call).
  useEffect(() => {
    if (!enabled || !auto) return
    const t = setInterval(() => { if (!document.hidden) { reload(); setAt(Date.now()) } }, 60_000)
    return () => clearInterval(t)
  }, [enabled, auto, reload])

  const groups = (data ?? []).filter((g) => g && g.categoryName)
  const all = groups.flatMap((g) => g.monitors ?? [])
  const down = all.filter((m) => m.status === 0).length
  const overall = !all.length ? null : down === 0 ? { t: '所有服务运行正常', cls: 'ok' } : { t: `${down} 项服务异常`, cls: 'danger' }

  return (
    <div className="stack" style={{ maxWidth: 960, margin: '0 auto' }}>
      <header className="stack-sm">
        <h1 style={{ fontSize: 'var(--fs-2xl)' }}>模型监控</h1>
        <p className="text-2">各线路与上游模型服务的实时可用状态，数据来自站点配置的 Uptime Kuma 状态页。</p>
      </header>

      {!enabled ? <Empty title="站点未启用服务状态">管理员可在「系统设置 → 内容 → Uptime Kuma」中配置监控分组。</Empty>
        : loading && !data ? <Loading rows={6} />
        : error ? <ErrorState message={error} onRetry={reload} />
        : !groups.length ? <Empty title="暂无监控数据">管理员尚未配置 Uptime Kuma 分组，或状态页暂时无法访问。</Empty>
        : <>
          <div className={`alert ${overall?.cls === 'danger' ? 'alert-danger' : ''}`} role="status" aria-live="polite">
            <span className={overall?.cls === 'danger' ? 'danger-text' : 'ok-text'}><span className="dot" /></span>
            <strong>{overall?.t ?? '暂无监控项'}</strong>
            <span className="spacer" />
            <span className="xs muted">共 {all.length} 项 · 更新于 {new Date(at).toLocaleTimeString('zh-CN', { hour12: false })}</span>
          </div>
          <div className="row-wrap small">
            <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />每分钟自动刷新</label>
            <span className="spacer" />
            <button className="btn btn-sm" onClick={() => { reload(); setAt(Date.now()) }} disabled={loading}>{loading ? '刷新中…' : '立即刷新'}</button>
          </div>
          {groups.map((g) => {
            const ms = g.monitors ?? []
            return (
              <section key={g.categoryName} className="card" aria-labelledby={`mon-${g.categoryName}`}>
                <div className="card-head"><h2 id={`mon-${g.categoryName}`}>{g.categoryName}</h2><span className="spacer" /><span className="xs muted">{ms.length} 项</span></div>
                <div className="card-body">
                  {!ms.length ? <p className="small muted">该分组没有可显示的监控项。</p> : (
                    <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {ms.map((m) => {
                        const st = STATUS[m.status] ?? { label: '未知', cls: '' }
                        return (
                          <li key={m.name} className="row small" style={{ minHeight: 36, minWidth: 0 }}>
                            <span className={m.status === 1 ? 'ok-text' : m.status === 0 ? 'danger-text' : 'muted'}><span className="dot" /></span>
                            <span className="ellipsis" style={{ minWidth: 0 }}>{m.name}</span>
                            <span className="spacer" />
                            <span className="num muted" title="可用率">{uptimePct(m.uptime)}</span>
                            <span className={`badge ${st.cls}`}>{st.label}</span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </section>
            )
          })}
        </>}
    </div>
  )
}
