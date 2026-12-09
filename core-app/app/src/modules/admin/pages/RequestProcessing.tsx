/**
 * /request-processing（role===100）：请求处理插件实例链。
 * 对齐 rc.52 features/request-processing：实例自上而下运行；任何改动（排序、启停、增改、删除）
 * 都以整表 PUT /api/request_plugin/instances 保存，返回值为保存后的完整列表。
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useTitle, useUnsavedGuard } from '../../../hooks'
import { DemoNote, Empty, ErrorState, Loading, PageHead, Switch, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { RequestInstance } from '../types'
import { DryRunDialog, InstanceEditor, useChannels } from './request-editor'
import { demoTag, errMsg, loc, useLoad } from './sys-shared'
import '../admin-sys.css'

export default function RequestProcessing() {
  useTitle('请求处理')
  const { api, mode } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const inst = useLoad(() => api.listRequestInstances(), [api])
  const options = useLoad(() => api.listRequestPluginOptions(), [api])
  const groups = useLoad(() => api.groups(), [api])
  const models = useLoad(() => api.enabledModels(), [api])
  const channels = useChannels()
  const [order, setOrder] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<RequestInstance | 'new' | null>(null)
  const [dry, setDry] = useState(false)
  useUnsavedGuard(!!order)

  const saved = inst.data ?? []
  const list = useMemo(() => (order ? order.map((id) => saved.find((r) => r.id === id)).filter((r): r is RequestInstance => !!r) : saved), [order, saved])
  const optOf = (k: string) => options.data?.find((o) => o.key === k)

  /** 整表保存；成功后用服务端返回的列表替换本地 */
  const persist = async (next: RequestInstance[], okMsg: string) => {
    setBusy(true)
    try { const r = await api.saveRequestInstances(next); inst.setData(r); setOrder(null); toast(`${okMsg}${demoTag(mode)}`); return true }
    catch (e) { toast(errMsg(e, '保存失败'), 'err'); return false } finally { setBusy(false) }
  }
  const move = (i: number, d: -1 | 1) => {
    const ids = list.map((r) => r.id)
    ;[ids[i], ids[i + d]] = [ids[i + d], ids[i]]
    setOrder(ids.join() === saved.map((r) => r.id).join() ? null : ids)
  }
  const toggle = (r: RequestInstance, enabled: boolean) => persist(saved.map((x) => (x.id === r.id ? { ...x, enabled } : x)), `已${enabled ? '启用' : '停用'}「${r.name}」`)
  const del = async (r: RequestInstance) => {
    if (!(await confirm({ title: '删除实例？', body: <>「{r.name}」将停止处理请求，包括渠道添加它的情况。此操作无法撤销。</>, danger: true, confirmText: '删除' }))) return
    void persist(saved.filter((x) => x.id !== r.id), `已删除「${r.name}」`)
  }
  const submitEditor = async (r: RequestInstance) => {
    setBusy(true)
    try {
      const next = editing === 'new' || !r.id ? [...saved, r] : saved.map((x) => (x.id === r.id ? r : x))
      const res = await api.saveRequestInstances(next)
      inst.setData(res); setEditing(null)
      toast(`${editing === 'new' ? '已新增' : '已保存'}「${r.name}」${demoTag(mode)}`)
    } finally { setBusy(false) }
  }
  const scopeText = (r: RequestInstance) => {
    if (r.plugin_scope) return `按插件建议：模型 ${r.plugin_scope.models.join(', ') || '不限'}`
    const where = r.global ? '全部请求' : r.groups.length ? `分组：${r.groups.join('、')}` : '仅渠道添加'
    return r.models.length ? `${where} · 模型：${r.models.join(', ')}` : where
  }

  let content
  if (inst.loading && !inst.data) content = <Loading rows={3} />
  else if (inst.error) content = <ErrorState message={`无法加载请求处理实例：${inst.error}`} onRetry={() => void inst.reload()} />
  else if (!list.length) content = <Empty title="还没有请求处理实例"><p>添加实例，在请求到达模型之前检查或修改它。</p><button className="btn btn-sm btn-primary" onClick={() => setEditing('new')} disabled={!options.data}>新增实例</button></Empty>
  else content = (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="请求处理实例表格（可横向滚动）">
      <table className="tbl" aria-label="请求处理实例（按运行顺序）">
        <thead><tr><th style={{ width: 120 }}>顺序</th><th>名称</th><th>插件</th><th>作用范围</th><th>启用</th><th className="actions"><span className="sr-only">操作</span></th></tr></thead>
        <tbody>
          {list.map((r, i) => {
            const o = optOf(r.plugin)
            return (
              <tr key={r.id || i}>
                <td><span className="kbq-a-order">
                  <span className="idx">{i + 1}</span>
                  <button className="btn btn-ghost btn-sm btn-icon kbq-a-up" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`上移 ${r.name}`}><Icon name="chevron" /></button>
                  <button className="btn btn-ghost btn-sm btn-icon kbq-a-down" disabled={busy || i === list.length - 1} onClick={() => move(i, 1)} aria-label={`下移 ${r.name}`}><Icon name="chevron" /></button>
                </span></td>
                <td style={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{r.name}</td>
                <td><span className="small">{o ? loc(o.name_i18n, o.name) : <span className="mono">{r.plugin}</span>}</span>
                  {!o && options.data && <> <span className="badge badge-warn">插件已停用</span></>}</td>
                <td className="small" style={{ overflowWrap: 'anywhere', maxWidth: 320 }}>{scopeText(r)}</td>
                <td><Switch checked={r.enabled} disabled={busy || !!order} onChange={(v) => void toggle(r, v)} label={<span className="sr-only">启用 {r.name}</span>} /></td>
                <td className="actions"><span className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                  <button className="btn btn-ghost btn-sm btn-icon" disabled={busy || !!order} onClick={() => setEditing(r)} aria-label={`编辑 ${r.name}`}><Icon name="edit" /></button>
                  <button className="btn btn-ghost btn-sm btn-icon" disabled={busy || !!order} onClick={() => del(r)} aria-label={`删除 ${r.name}`}><Icon name="trash" /></button>
                </span></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  return (
    <>
      <PageHead title="请求处理" desc={<>实例自上而下依次运行：作用于全部请求的先运行，其次是请求所属分组的，最后是渠道添加的。可用插件在 <Link to="/task-plugins">插件</Link> 页管理。</>}
        actions={<>
          <button className="btn" onClick={() => setDry(true)} disabled={!inst.data || !!order}><Icon name="flow" />试运行</button>
          <button className="btn btn-primary" onClick={() => setEditing('new')} disabled={!inst.data || !options.data || busy || !!order}><Icon name="plus" />新增</button>
        </>} />
      {mode === 'demo' && <DemoNote>演示模式：实例保存在本地，试运行结果为模拟，不会处理任何真实请求。</DemoNote>}
      {options.error && <div className="alert alert-warn" role="alert">无法加载可用插件：{options.error}</div>}
      {order && <div className="bulkbar" role="region" aria-label="未保存的顺序" aria-live="polite">运行顺序已调整，尚未保存<span className="spacer" />
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void persist(list, '已保存运行顺序')}>{busy ? '保存中…' : '保存顺序'}</button>
        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setOrder(null)}>撤销</button></div>}
      <div className="card">{content}</div>

      {editing && <InstanceEditor key={editing === 'new' ? 'new' : editing.id} value={editing === 'new' ? null : editing} options={options.data ?? []} groups={groups.data ?? []} models={models.data ?? []}
        onClose={() => setEditing(null)} onSubmit={submitEditor} />}
      {dry && <DryRunDialog instances={saved} groups={groups.data ?? []} channels={channels.data ?? []} models={models.data ?? []} onClose={() => setDry(false)} />}
    </>
  )
}
