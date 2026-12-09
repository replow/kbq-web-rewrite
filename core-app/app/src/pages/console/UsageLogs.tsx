import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useApi, useQueryState, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { isAdmin } from '../../lib/roles'
import { compact, dt, fmtQuota } from '../../lib/format'
import { DataTable, Dialog, Empty, PageHead, Pager, Seg } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { cacheTokens, CacheStatsDialog, ExportLogsDialog, parseOther, TextDialog, UserInfoDialog, type AffinityTarget } from './UsageLogDialogs'
import { TaskLogs } from './UsageTaskLogs'

const LOG_TYPES: Record<string, string> = { '0': '未知', '1': '充值', '2': '消费', '3': '管理', '4': '系统', '5': '错误', '6': '退款', '7': '签到' }
const TYPE_BADGE: Record<number, string> = { 1: 'badge-ok', 2: '', 3: 'badge-info', 4: '', 5: 'badge-danger', 6: 'badge-warn', 7: 'badge-ok' }

export default function UsageLogs() {
  const { section = 'common' } = useParams()
  const title = section === 'common' ? '使用日志' : section === 'drawing' ? '绘图日志' : '任务日志'
  useTitle(title)
  return (
    <>
      <PageHead title={title} desc={section === 'common' ? '每次 API 调用的模型、tokens、耗时与费用' : '异步任务（绘图 / 音乐 / 视频）的提交与执行状态'} />
      <nav className="tabs subnav" aria-label="日志类型">
        {[['common', '调用日志'], ['drawing', '绘图'], ['task', '任务']].map(([id, l]) => <Link key={id} to={`/usage-logs/${id}`} className={`tab${id === section ? ' active' : ''}`} aria-current={id === section ? 'page' : undefined}>{l}</Link>)}
        <Link to="/usage-logs/audit" className="tab">审计</Link>
      </nav>
      {section === 'common' ? <CommonLogs /> : <TaskLogs kind={section === 'drawing' ? 'drawing' : 'task'} />}
    </>
  )
}

const FILTER_KEYS = ['type', 'model', 'token', 'group', 'requestId', 'upstreamRequestId', 'username', 'channel', 'start', 'end'] as const

function CommonLogs() {
  const { user, status } = useSession()
  const admin = isAdmin(user?.role)
  const q = useQueryState()
  const scope = admin ? q.get('scope', 'all') : 'self'
  const all = scope === 'all'
  const page = Number(q.get('p', '1')), size = Number(q.get('size', '20'))
  const toTs = (s: string) => (s ? Math.floor(new Date(s).getTime() / 1000) : undefined)
  // rc.52 GetLogsParams
  const filterParams = {
    type: q.get('type'), model_name: q.get('model'), token_name: q.get('token'), group: q.get('group'),
    request_id: q.get('requestId'), upstream_request_id: q.get('upstreamRequestId'),
    username: all ? q.get('username') : '', channel: all ? q.get('channel') : '',
    start_timestamp: toTs(q.get('start')), end_timestamp: toTs(q.get('end')),
  }
  const path = all ? '/api/log/' : '/api/log/self'
  const list = useApi<{ items: any[]; total: number }>(path, { p: page, page_size: size, ...filterParams })
  const stat = useApi<{ quota: number; rpm: number; tpm: number }>(all ? '/api/log/stat' : '/api/log/self/stat', filterParams)
  const [detail, setDetail] = useState<any>(null)
  const [failText, setFailText] = useState<string | null>(null)
  const [userId, setUserId] = useState<number | null>(null)
  const [affinity, setAffinity] = useState<AffinityTarget | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const v = (k: string) => draft[k] ?? q.get(k)
  const d = (k: string) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  const apply = () => { q.set(draft); setDraft({}) }
  const reset = () => { setDraft({}); q.set(Object.fromEntries(FILTER_KEYS.map((k) => [k, '']))) }
  const canExport = admin || status.log_export_enabled !== false
  const affinityOf = (l: any): AffinityTarget | null => {
    const a = parseOther(l.other)?.admin_info?.channel_affinity
    return a ? { rule_name: a.rule_name || '', using_group: a.using_group || a.selected_group || '', key_hint: a.key_hint || '', key_fp: a.key_fp || '' } : null
  }

  return (
    <div className="stack">
      <div className="grid-stats">
        <div className="stat"><div className="k">筛选范围消耗</div><div className="v">{stat.data ? fmtQuota(stat.data.quota) : '—'}</div></div>
        <div className="stat"><div className="k">RPM</div><div className="v">{stat.data?.rpm ?? '—'}</div></div>
        <div className="stat"><div className="k">TPM</div><div className="v">{stat.data ? compact(stat.data.tpm) : '—'}</div></div>
      </div>
      <div className="card">
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); apply() }}>
          {admin && <Seg label="数据范围" value={scope} onChange={(s) => q.set({ scope: s })} options={[{ value: 'all', label: '全站' }, { value: 'self', label: '仅自己' }]} />}
          <select className="select" aria-label="日志类型" value={v('type')} onChange={d('type')}><option value="">全部类型</option>{Object.entries(LOG_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="input" placeholder="模型" aria-label="模型" value={v('model')} onChange={d('model')} />
          <input className="input" placeholder="令牌名称" aria-label="令牌名称" value={v('token')} onChange={d('token')} />
          <input className="input" placeholder="分组" aria-label="分组" value={v('group')} onChange={d('group')} />
          <input className="input mono" placeholder="请求 ID" aria-label="请求 ID" value={v('requestId')} onChange={d('requestId')} />
          <input className="input mono" placeholder="上游请求 ID" aria-label="上游请求 ID" value={v('upstreamRequestId')} onChange={d('upstreamRequestId')} />
          {all && <><input className="input" placeholder="用户名" aria-label="用户名" value={v('username')} onChange={d('username')} />
            <input className="input" placeholder="渠道 ID" aria-label="渠道 ID" inputMode="numeric" value={v('channel')} onChange={d('channel')} /></>}
          <input className="input" type="datetime-local" aria-label="开始时间" value={v('start')} onChange={d('start')} />
          <input className="input" type="datetime-local" aria-label="结束时间" value={v('end')} onChange={d('end')} />
          <button className="btn btn-sm btn-primary" type="submit">查询</button>
          <button className="btn btn-sm" type="button" onClick={reset}>重置</button>
          <span className="spacer" />
          {canExport && <button className="btn btn-sm" type="button" onClick={() => setExportOpen(true)}><Icon name="download" />导出</button>}
        </form>
        <DataTable label="调用日志" rows={list.data?.items ?? []} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={<Empty title="没有符合条件的日志" />}
          cols={[
            { key: 't', title: '时间', render: (l) => <span className="nowrap num">{dt(l.created_at)}</span> },
            { key: 'type', title: '类型', render: (l) => <span className={`badge ${TYPE_BADGE[l.type] ?? ''}`}>{LOG_TYPES[l.type]}</span> },
            ...(all ? [
              { key: 'u', title: '用户', render: (l: any) => l.user_id ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUserId(l.user_id)} aria-label={`查看用户 ${l.username} 的信息`}>{l.username}</button> : (l.username || '—') },
              { key: 'c', title: '渠道', render: (l: any) => { const a = affinityOf(l); return <span className="row" style={{ gap: 4 }}><span className="num">{l.channel ? `#${l.channel}` : '—'}</span>{a && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAffinity(a)} aria-label={`渠道亲和缓存统计：${a.rule_name}`}>亲和</button>}</span> } },
            ] : []),
            { key: 'tok', title: '令牌', render: (l) => l.token_name || '—' },
            { key: 'm', title: '模型', mobile: 'title', render: (l) => l.model_name ? <span className="mono small">{l.model_name}</span> : <span className="muted">{l.content || '—'}</span> },
            { key: 'io', title: '输入 / 输出', render: (l) => { if (l.type !== 2) return '—'; const c = cacheTokens(l); return <span className="num">{l.prompt_tokens} / {l.completion_tokens}{(c.read > 0 || c.write > 0) && <span className="xs muted" style={{ display: 'block' }}>缓存{c.read > 0 ? ` ↓${compact(c.read)}` : ''}{c.write > 0 ? ` ↑${compact(c.write)}` : ''}</span>}</span> } },
            { key: 'time', title: '耗时', render: (l) => l.type === 2 ? <span className="num">{l.use_time}s{l.is_stream && <span className="badge" style={{ marginLeft: 4 }}>流</span>}</span> : '—' },
            { key: 'q', title: '费用', render: (l) => <span className="num">{l.quota ? fmtQuota(l.quota) : '—'}</span> },
          ]}
          actions={(l) => <>
            {l.type === 5 && l.content && <button className="btn btn-ghost btn-sm" onClick={() => setFailText(l.content)}>失败原因</button>}
            <button className="btn btn-ghost btn-sm" onClick={() => setDetail(l)}>详情</button>
          </>} />
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>
      <Dialog open={!!detail} onClose={() => setDetail(null)} title="日志详情" wide>
        {detail && (() => { const c = cacheTokens(detail); return <dl className="kv-list">
          <dt>时间</dt><dd>{dt(detail.created_at)}</dd><dt>类型</dt><dd>{LOG_TYPES[detail.type]}</dd>
          <dt>请求 ID</dt><dd className="mono">{detail.request_id || '—'}</dd>
          {detail.upstream_request_id && <><dt>上游请求 ID</dt><dd className="mono">{detail.upstream_request_id}</dd></>}
          <dt>模型</dt><dd className="mono">{detail.model_name || '—'}</dd>
          <dt>令牌 / 分组</dt><dd>{detail.token_name || '—'} / {detail.group || '—'}</dd>
          {detail.channel !== undefined && detail.channel !== null && <><dt>渠道</dt><dd>#{detail.channel}</dd></>}
          <dt>Tokens</dt><dd>输入 {detail.prompt_tokens} · 输出 {detail.completion_tokens}{(c.read || c.write) ? ` · 缓存读取 ${c.read} · 缓存写入 ${c.write}` : ''}</dd>
          <dt>耗时</dt><dd>{detail.use_time}s · {detail.is_stream ? '流式' : '非流式'}</dd><dt>费用</dt><dd>{fmtQuota(detail.quota)}</dd>
          {detail.content && <><dt>说明</dt><dd className={detail.type === 5 ? 'danger-text' : ''}>{detail.content}</dd></>}
          <dt>计费参数</dt><dd><pre className="mono xs" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{(() => { try { return JSON.stringify(JSON.parse(detail.other), null, 2) } catch { return detail.other } })()}</pre></dd>
        </dl> })()}
      </Dialog>
      <TextDialog open={failText !== null} onClose={() => setFailText(null)} title="失败原因" text={failText ?? ''} danger />
      {admin && <UserInfoDialog userId={userId} onClose={() => setUserId(null)} />}
      {admin && <CacheStatsDialog target={affinity} onClose={() => setAffinity(null)} />}
      <ExportLogsDialog open={exportOpen} onClose={() => setExportOpen(false)} admin={all} listPath={path} params={filterParams} defaultStart={filterParams.start_timestamp} defaultEnd={filterParams.end_timestamp} />
    </div>
  )
}
