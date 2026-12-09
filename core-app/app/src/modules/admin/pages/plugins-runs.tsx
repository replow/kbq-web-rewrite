/**
 * 插件运行记录：按插件 / 状态筛选、分页、查看输出、清理 N 天前记录。
 */
import { useState } from 'react'
import { dt, relTime } from '../../../lib/format'
import { CodeBlock, DataTable, Dialog, Empty, ErrorState, Field, Pager, useConfirm } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { PluginRunRecord, TaskPluginListItem } from '../types'
import { demoTag, errMsg, fmtMs, useLoad } from './sys-shared'

export function RunHistoryPanel({ plugins, notify }: { plugins: TaskPluginListItem[]; notify: (text: string, kind?: 'ok' | 'err' | 'warn') => void }) {
  const { api, mode } = useAdmin()
  const confirm = useConfirm()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [pk, setPk] = useState('')
  const [st, setSt] = useState('')
  const runs = useLoad(() => api.runHistory({ page, pageSize: size, plugin_key: pk || undefined, status: st || undefined }), [api, page, size, pk, st])
  const [open, setOpen] = useState<PluginRunRecord | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [days, setDays] = useState('30')
  const [daysErr, setDaysErr] = useState('')
  const [busy, setBusy] = useState(false)
  const name = (k: string) => plugins.find((p) => p.meta.key === k)?.meta.name ?? k
  const rows = runs.data?.items ?? []
  const total = runs.data?.total ?? 0

  const clear = async () => {
    const n = Number(days)
    if (!Number.isInteger(n) || n < 1 || n > 3650) { setDaysErr('请输入 1–3650 之间的整数'); return }
    setDaysErr('')
    if (!(await confirm({ title: `清理 ${n} 天前的运行记录`, body: `将永久删除所有插件在 ${n} 天前产生的运行记录，此操作无法撤销。`, danger: true, confirmText: '清理' }))) return
    setBusy(true)
    try {
      const c = await api.clearRunHistory(n)
      notify(`已清理 ${c ?? 0} 条运行记录${demoTag(mode)}`)
      setClearOpen(false); setPage(1); void runs.reload()
    } catch (e) { notify(errMsg(e, '清理失败'), 'err') } finally { setBusy(false) }
  }

  if (mode === 'live') return <div className="card card-pad"><Empty title="运行记录不可用"><p>当前后端版本（rc.52）没有提供插件运行记录接口。插件任务的执行情况可在「系统信息 · 系统任务历史」与使用日志中查看。</p></Empty></div>

  return (
    <div className="card">
      <p className="small muted" style={{ margin: 0, padding: '8px 12px 0' }}>演示数据：rc.52 后端没有插件运行记录接口，接入真实后端后此页不可用。</p>
      <div className="toolbar" role="search">
        <select className="select" aria-label="插件" value={pk} onChange={(e) => { setPk(e.target.value); setPage(1) }}>
          <option value="">全部插件</option>
          {plugins.map((p) => <option key={p.meta.key} value={p.meta.key}>{p.meta.name}</option>)}
        </select>
        <select className="select" aria-label="状态" value={st} onChange={(e) => { setSt(e.target.value); setPage(1) }}>
          <option value="">全部状态</option><option value="success">成功</option><option value="failed">失败</option>
        </select>
        <span className="spacer" />
        <button className="btn btn-sm btn-danger" onClick={() => setClearOpen(true)} disabled={!total && !runs.loading}>清理旧记录</button>
        <button className="btn btn-sm btn-ghost" onClick={() => void runs.reload()} aria-label="刷新运行记录"><Icon name="refresh" /></button>
      </div>
      {runs.error ? <ErrorState message={`无法加载运行记录：${runs.error}`} onRetry={() => void runs.reload()} /> : (
        <DataTable label="插件运行记录" rows={rows} loading={runs.loading}
          empty={<Empty title={pk || st ? '没有匹配的运行记录' : '暂无运行记录'} />}
          cols={[
            { key: 'p', title: '插件', mobile: 'title', render: (r) => <span><b>{name(r.plugin_key)}</b><div className="xs muted mono">{r.plugin_key}</div></span> },
            { key: 's', title: '状态', render: (r) => r.status === 'success' ? <span className="badge badge-ok">成功</span> : <span className="badge badge-danger">失败</span> },
            { key: 't', title: '开始时间', render: (r) => <span title={relTime(r.started_at)}>{dt(r.started_at)}</span> },
            { key: 'd', title: '耗时', render: (r) => <span className="num">{fmtMs(r.duration_ms)}</span> },
            { key: 'm', title: '输出', mobile: false, render: (r) => <span className={`ellipsis small ${r.status === 'failed' ? 'danger-text' : 'muted'}`} style={{ maxWidth: 280, display: 'inline-block' }}>{r.message || '—'}</span> },
          ]}
          actions={(r) => <button className="btn btn-ghost btn-sm" onClick={() => setOpen(r)}>详情</button>} />
      )}
      <Pager page={page} size={size} total={total} onPage={setPage} onSize={(s) => { setSize(s); setPage(1) }} />

      <Dialog open={!!open} onClose={() => setOpen(null)} title={open ? `运行记录 #${open.id}` : ''} footer={<button className="btn" onClick={() => setOpen(null)}>关闭</button>}>
        {open && <div className="stack">
          <dl className="kv-list">
            <dt>插件</dt><dd>{name(open.plugin_key)} <span className="mono xs muted">{open.plugin_key}</span></dd>
            <dt>状态</dt><dd>{open.status === 'success' ? '成功' : '失败'}</dd>
            <dt>开始时间</dt><dd>{dt(open.started_at)}</dd>
            <dt>耗时</dt><dd>{fmtMs(open.duration_ms)}</dd>
          </dl>
          {open.message ? <CodeBlock code={open.message} /> : <p className="small muted">无输出。</p>}
        </div>}
      </Dialog>

      <Dialog open={clearOpen} onClose={() => setClearOpen(false)} title="清理运行记录"
        footer={<><button className="btn" onClick={() => setClearOpen(false)}>取消</button><button className="btn btn-danger" disabled={busy} onClick={clear}>{busy ? '清理中…' : '清理'}</button></>}>
        <Field label="清理多少天前的记录" htmlFor="rh-days" required error={daysErr} hint="对全部插件生效，不受当前筛选影响。">
          <input id="rh-days" className="input num" type="number" min={1} max={3650} step={1} value={days} onChange={(e) => setDays(e.target.value)} aria-invalid={!!daysErr} data-autofocus />
        </Field>
      </Dialog>
    </div>
  )
}
