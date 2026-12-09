import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useApi, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { compact, dt, fmtQuota, uptimePct } from '../../lib/format'
import { isAdmin } from '../../lib/roles'
import { CopyButton, Dialog, Empty, ErrorState, Loading, PageHead } from '../../components/ui'
import { PerformancePanel } from './DashboardShared'
import DashboardModels from './DashboardModels'
import DashboardFlow from './DashboardFlow'
import DashboardUsers from './DashboardUsers'
import '../../styles/console-data.css'

type Section = 'overview' | 'models' | 'flow' | 'users'
const TABS: { id: Section; label: string; admin?: boolean }[] = [
  { id: 'overview', label: '概览' }, { id: 'models', label: '模型调用' }, { id: 'flow', label: '流量' }, { id: 'users', label: '用户分析', admin: true },
]

export default function Dashboard({ section }: { section: Section }) {
  const { user } = useSession()
  const title = TABS.find((t) => t.id === section)!.label
  useTitle(title)
  return (
    <>
      <PageHead title={section === 'overview' ? `你好，${user?.display_name || user?.username}` : '数据看板'} desc={section === 'overview' ? '账户余额、用量与站点公告' : '调用量、费用与模型分布'} />
      <nav className="tabs subnav" aria-label="看板分区">
        {TABS.filter((t) => !t.admin || isAdmin(user?.role)).map((t) => <Link key={t.id} to={`/dashboard/${t.id}`} className={`tab${t.id === section ? ' active' : ''}`} aria-current={t.id === section ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      {section === 'overview' && <Overview />}
      {section === 'models' && <DashboardModels />}
      {section === 'flow' && <DashboardFlow />}
      {section === 'users' && <DashboardUsers />}
    </>
  )
}

interface Announcement { id?: number; content: string; publishDate?: string | number; type?: string; extra?: string }
const pubDate = (v?: string | number) => (v === undefined || v === '' ? '—' : dt(typeof v === 'number' ? v : Date.parse(v)))
interface Faq { id?: number; question: string; answer: string }
interface ApiInfo { url: string; route: string; description?: string; color?: string }

/**
 * rc.52 overview: announcements / FAQ / API info come from GET /api/status
 * (fields announcements, faq, api_info, gated by *_enabled); uptime from
 * GET /api/uptime/status; performance health from /api/data/perf-metrics/summary.
 */
function Overview() {
  const session = useSession()
  const { user } = session
  const st = useApi<Record<string, any>>('/api/status')
  const status = st.data ?? session.status
  const up = useApi<any[]>(status.uptime_kuma_enabled !== false ? '/api/uptime/status' : null)
  const [detail, setDetail] = useState<Announcement | null>(null)
  const panels = (() => { try { return JSON.parse(localStorage.getItem('kbq.dash.panels') || 'null') } catch { return null } })() ?? { ann: true, faq: true, api: true, up: true, perf: true }
  const [show, setShow] = useState<Record<string, boolean>>({ perf: true, ...panels })
  const toggle = (k: string) => { const n = { ...show, [k]: !show[k] }; setShow(n); localStorage.setItem('kbq.dash.panels', JSON.stringify(n)) }
  const list = <T,>(enabled: string, key: string): T[] => (status[enabled] !== false && Array.isArray(status[key]) ? status[key] : [])
  const ann = list<Announcement>('announcements_enabled', 'announcements')
  const faq = list<Faq>('faq_enabled', 'faq')
  const info = list<ApiInfo>('api_info_enabled', 'api_info')
  const statusState = (empty: string, n: number, body: ReactNode) => st.loading && !n ? <Loading rows={2} /> : st.error && !n ? <ErrorState message={st.error} onRetry={st.reload} /> : !n ? <Empty title={empty} /> : body
  return (
    <div className="stack">
      <div className="grid-stats">
        <div className="stat"><div className="k">当前余额</div><div className="v">{fmtQuota(user!.quota)}</div><div className="d"><Link to="/wallet">充值 / 兑换</Link></div></div>
        <div className="stat"><div className="k">历史消耗</div><div className="v">{fmtQuota(user!.used_quota)}</div></div>
        <div className="stat"><div className="k">请求次数</div><div className="v">{compact(user!.request_count ?? 0)}</div></div>
        <div className="stat"><div className="k">分组</div><div className="v" style={{ fontSize: 'var(--fs-lg)' }}>{user!.group || 'default'}</div></div>
      </div>
      <div className="row-wrap small muted" role="group" aria-label="面板显示">
        面板：{[['api', 'API 地址'], ['ann', '公告'], ['faq', 'FAQ'], ['up', '服务状态'], ['perf', '性能健康']].map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={!!show[k]} onChange={() => toggle(k)} />{l}</label>)}
      </div>
      <div className="grid-2">
        {show.api && status.api_info_enabled !== false && <section className="card"><div className="card-head"><h2>API 地址</h2></div><div className="card-body stack-sm">
          {statusState('未配置 API 地址', info.length, info.map((a, i) => <div key={`${a.url}-${i}`} className="row" style={{ minWidth: 0 }}><span className="badge">{a.route}</span><code className="inline-code ellipsis" title={a.description}>{a.url}</code><span className="spacer" /><CopyButton text={a.url} iconOnly label={`复制 ${a.url}`} /></div>))}
        </div></section>}
        {show.ann && status.announcements_enabled !== false && <section className="card"><div className="card-head"><h2>公告</h2></div><div className="card-body">
          {statusState('暂无公告', ann.length, <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>{ann.map((a, i) => (
            <li key={a.id ?? i}><button className="btn btn-ghost" style={{ height: 'auto', padding: '6px 8px', textAlign: 'left', justifyContent: 'flex-start', whiteSpace: 'normal', width: '100%' }} onClick={() => setDetail(a)}>
              <span className={`badge ${a.type === 'warning' || a.type === 'error' ? 'badge-warn' : a.type === 'success' ? 'badge-ok' : ''}`}>{pubDate(a.publishDate).slice(5, 10) || '—'}</span><span style={{ fontWeight: 400 }}>{a.content}</span></button></li>))}</ul>)}
        </div></section>}
        {show.faq && status.faq_enabled !== false && <section className="card"><div className="card-head"><h2>常见问题</h2></div><div className="card-body">
          {statusState('暂无 FAQ', faq.length, faq.map((f, i) => <details key={f.id ?? i} className="faq"><summary>{f.question}</summary><div>{f.answer}</div></details>))}
        </div></section>}
        {show.up && status.uptime_kuma_enabled !== false && <section className="card"><div className="card-head"><h2>服务状态</h2></div><div className="card-body stack">
          {up.loading ? <Loading rows={3} /> : up.error ? <ErrorState message={up.error} onRetry={up.reload} /> : !(up.data ?? []).length ? <Empty title="未配置 Uptime Kuma" /> :
            up.data!.map((c) => <div key={c.categoryName} className="stack-sm"><div className="xs muted">{c.categoryName}</div>{(c.monitors ?? []).map((m: any) => (
              <div key={m.name} className="row small"><span className={m.status === 1 ? 'ok-text' : m.status === 0 ? 'danger-text' : 'muted'}><span className="dot" /></span>{m.name}<span className="spacer" /><span className="num muted">{uptimePct(Number(m.uptime))}</span><span className={`badge ${m.status === 1 ? 'badge-ok' : m.status === 0 ? 'badge-danger' : 'badge-warn'}`}>{m.status === 1 ? '正常' : m.status === 0 ? '异常' : m.status === 3 ? '维护中' : '检测中'}</span></div>))}</div>)}
        </div></section>}
        {show.perf && <PerformancePanel />}
      </div>
      <Dialog open={!!detail} onClose={() => setDetail(null)} title="公告详情">
        {detail && <div className="stack-sm"><div className="xs muted">{pubDate(detail.publishDate)}</div><p style={{ whiteSpace: 'pre-wrap' }}>{detail.content}</p>{detail.extra && <p className="text-2 small" style={{ whiteSpace: 'pre-wrap' }}>{detail.extra}</p>}</div>}
      </Dialog>
    </div>
  )
}
