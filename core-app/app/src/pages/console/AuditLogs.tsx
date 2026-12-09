// /usage-logs/audit — rc.52 usage-logs/audit. Endpoints: GET /api/audit (admin,
// AuditRead) | /api/audit/self; filters p, page_size, start/end timestamps,
// success, category, token_ref, username (admin), request_id. The details dialog
// shows the actor / request facts and a field-level diff built from
// other.op.params (rc.52 audit/lib/audit-details.ts).
import { Fragment, useState, type ReactNode } from 'react'
import { useApi, useQueryState, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { isAdmin } from '../../lib/roles'
import { dt, fmtQuota } from '../../lib/format'
import { CopyButton, DataTable, Dialog, Empty, PageHead, Pager, Seg } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { buildAuditDetails, CATEGORY_LABEL, describeAction, type AuditLog, type DiffRow } from './auditDetails'
import '../../styles/console-data.css'

export default function AuditLogs() {
  useTitle('审计日志')
  const { user } = useSession()
  const admin = isAdmin(user?.role)
  const q = useQueryState()
  const scope = admin ? q.get('scope', 'all') : 'self'
  const page = Number(q.get('p', '1')), size = Number(q.get('size', '20'))
  const toTs = (s: string) => (s ? Math.floor(new Date(s).getTime() / 1000) : undefined)
  const list = useApi<{ items: AuditLog[]; total: number }>(scope === 'all' ? '/api/audit' : '/api/audit/self', {
    p: page, page_size: size, start_timestamp: toTs(q.get('start')), end_timestamp: toTs(q.get('end')),
    success: q.get('success'), category: q.get('category'), token_ref: q.get('tokenRef'), request_id: q.get('requestId'),
    username: scope === 'all' ? q.get('username') : undefined,
  })
  const [detail, setDetail] = useState<AuditLog | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const v = (k: string) => draft[k] ?? q.get(k)
  const d = (k: string) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  return (
    <>
      <PageHead title="审计日志" desc={scope === 'all' ? '全站登录、账户安全、操作与访问令牌审计记录。' : '你的账户的登录、安全与操作记录（仅本人）。'} />
      <div className="card">
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set(draft); setDraft({}) }}>
          {admin && <Seg label="数据范围" value={scope} onChange={(s) => q.set({ scope: s })} options={[{ value: 'all', label: '全站' }, { value: 'self', label: '仅自己' }]} />}
          <select className="select" aria-label="结果" value={v('success')} onChange={d('success')}><option value="">全部结果</option><option value="true">成功</option><option value="false">失败</option></select>
          <select className="select" aria-label="类别" value={v('category')} onChange={d('category')}><option value="">全部类别</option>{Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {scope === 'all' && <input className="input" placeholder="用户名" aria-label="用户名" value={v('username')} onChange={d('username')} />}
          <input className="input mono" placeholder="令牌标识" aria-label="令牌标识" value={v('tokenRef')} onChange={d('tokenRef')} />
          <input className="input mono" placeholder="请求 ID" aria-label="请求 ID" value={v('requestId')} onChange={d('requestId')} />
          <input className="input" type="datetime-local" aria-label="开始时间" value={v('start')} onChange={d('start')} />
          <input className="input" type="datetime-local" aria-label="结束时间" value={v('end')} onChange={d('end')} />
          <button className="btn btn-sm btn-primary" type="submit">查询</button>
          <button className="btn btn-sm" type="button" onClick={() => { setDraft({}); q.set({ success: '', category: '', username: '', tokenRef: '', requestId: '', start: '', end: '' }) }}>重置</button>
          <span className="spacer" /><button className="btn btn-sm btn-ghost btn-icon" type="button" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
        </form>
        <DataTable label="审计日志" rows={list.data?.items ?? []} rowKey={(a) => a.event_id} loading={list.loading} error={list.error} onRetry={list.reload} empty={<Empty title="暂无审计记录" />}
          cols={[
            { key: 't', title: '时间', render: (a) => <span className="num nowrap">{dt(a.created_at)}</span> },
            ...(scope === 'all' ? [{ key: 'u', title: '用户', render: (a: AuditLog) => a.username || `#${a.user_id}` }] : []),
            { key: 'c', title: '类别', render: (a) => <span className="badge">{CATEGORY_LABEL[a.category] ?? a.category}</span> },
            { key: 'a', title: '操作', mobile: 'title', render: (a) => describeAction(a) },
            { key: 'r', title: '结果', render: (a) => <span className={`badge ${a.success ? 'badge-ok' : 'badge-danger'}`}>{a.success ? '成功' : '失败'} · {a.status}</span> },
            { key: 'ip', title: 'IP', mobile: false, render: (a) => <span className="mono small">{a.ip}</span> },
          ]}
          actions={(a) => <button className="btn btn-ghost btn-sm" onClick={() => setDetail(a)}>详情</button>} />
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>
      <Dialog open={!!detail} onClose={() => setDetail(null)} title="审计详情" wide>{detail && <AuditDetail entry={detail} />}</Dialog>
    </>
  )
}

function Value({ v }: { v: unknown }): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>
  if (typeof v === 'boolean') return v ? '是' : '否'
  if (Array.isArray(v)) return v.length ? v.map(String).join(', ') : <span className="muted">无</span>
  if (typeof v === 'object') return <div className="nested-fields"><dl className="kv-list">{Object.entries(v as Record<string, unknown>).map(([k, x]) => <Fragment key={k}><dt>{k}</dt><dd><Value v={x} /></dd></Fragment>)}</dl></div>
  return String(v)
}

function DiffTable({ rows }: { rows: DiffRow[] }) {
  return (
    <div className="table-wrap"><table className="diff-tbl" aria-label="字段变更">
      <colgroup><col style={{ width: '28%' }} /><col style={{ width: '36%' }} /><col style={{ width: '36%' }} /></colgroup>
      <thead><tr><th scope="col">字段</th><th scope="col">变更前</th><th scope="col">变更后</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key} className={r.changed ? 'changed' : ''}><th scope="row" style={{ color: 'var(--text-2)' }}>{r.label}</th>
        <td className={r.changed ? 'from' : ''}>{r.from}</td><td className="to">{r.to}{!r.changed && <span className="xs muted">（未变）</span>}</td></tr>)}</tbody>
    </table></div>
  )
}

function AuditDetail({ entry }: { entry: AuditLog }) {
  const det = buildAuditDetails(entry, (v) => fmtQuota(v))
  return (
    <div className="stack">
      <div className="row-wrap"><strong>{det.summary}</strong><span className={`badge ${entry.success ? 'badge-ok' : 'badge-danger'}`}>{entry.success ? '成功' : '失败'}</span></div>
      <dl className="kv-list">
        <dt>时间</dt><dd>{dt(entry.created_at)}</dd>
        <dt>类别</dt><dd>{CATEGORY_LABEL[entry.category] ?? entry.category}</dd>
        <dt>操作者</dt><dd>{det.actor}{det.actorRole && <span className="xs muted"> · {det.actorRole}</span>}</dd>
        {det.target && <><dt>对象</dt><dd>{det.target}</dd></>}
        {det.authentication && <><dt>认证方式</dt><dd>{det.authentication}</dd></>}
        <dt>请求</dt><dd className="mono small">{entry.method} {entry.route} → {entry.status}</dd>
        {entry.request_id && <><dt>请求 ID</dt><dd className="row"><span className="mono small">{entry.request_id}</span><CopyButton text={entry.request_id} iconOnly label="复制请求 ID" /></dd></>}
        {entry.token_ref && <><dt>令牌标识</dt><dd className="mono small">{entry.token_ref}</dd></>}
        <dt>IP</dt><dd className="mono small">{entry.ip}</dd>
        {entry.user_agent && <><dt>User-Agent</dt><dd className="xs">{entry.user_agent}</dd></>}
      </dl>
      {det.diff.length > 0 && <section className="stack-sm"><h3 className="small" style={{ margin: 0 }}>字段级变更</h3><DiffTable rows={det.diff} /></section>}
      {det.changedOnly.length > 0 && <p className="small"><span className="muted">变更字段：</span>{det.changedOnly.join('、')}<span className="xs muted">（未记录变更前后值）</span></p>}
      {det.fields.length > 0 && <section className="stack-sm"><h3 className="small" style={{ margin: 0 }}>参数</h3>
        <dl className="kv-list">{det.fields.map((f) => <Fragment key={f.label}><dt>{f.label}</dt><dd><Value v={f.value} /></dd></Fragment>)}</dl></section>}
      {det.metadataUnavailable && <p className="small muted">该记录的附加信息无法解析。</p>}
      {Object.keys(det.extra).length > 0 && <details><summary className="small">其他记录信息</summary><pre className="pre-box xs">{JSON.stringify(det.extra, null, 2)}</pre></details>}
    </div>
  )
}
