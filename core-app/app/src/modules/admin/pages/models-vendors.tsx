/**
 * 供应商对话框（对齐 rc.52 features/models 的 vendor-mutate-dialog / vendor-linked-models /
 * vendor-operation-dialog / vendors-management-dialog 的端点与业务行为）：
 * - 编辑抽屉：details（名称/描述/图标，带 version 乐观并发）与 models（已关联模型，批量改归属 / 清除归属）双页签
 * - 供应商操作：先 POST /api/vendors/operations/preview 预览受影响记录，再带 expected_version 应用
 * - 供应商管理对话框：搜索、分页、新增、编辑
 */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useUnsavedGuard } from '../../../hooks'
import { dt } from '../../../lib/format'
import { DemoNote, Dialog, Drawer, Empty, ErrorState, Field, Loading, Pager, Switch, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import type { AdminApi } from '../api'
import type { ModelMeta, Paged, Vendor, VendorOperation, VendorOperationPreview } from '../types'

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
const NAME_RULES = ['精确', '前缀', '包含', '后缀']
/** 后端错误文本 → 中文提示（原版 vendorErrorMessage） */
function vendorErr(e: unknown) {
  const m = errMsg(e)
  if (/VENDOR_CONFLICT|changed|version/i.test(m)) return '供应商数据已变化，请重新预览后再应用。'
  if (/VENDOR_REFERENCED|linked model/i.test(m)) return '供应商仍有关联模型，请先转移或清除归属。'
  if (/already exists/i.test(m)) return '已存在同名供应商。'
  if (/128 characters/i.test(m)) return '供应商名称与图标不能超过 128 个字符。'
  if (/does not exist/i.test(m)) return '供应商或模型已不存在，请刷新列表。'
  return m
}

/* ======================= 编辑抽屉：详情 / 关联模型 ======================= */
export function VendorEditor({ api, demo, value, existing, onClose, onSaved }: {
  api: AdminApi; demo: boolean; value: Partial<Vendor>; existing: Vendor[]; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const isNew = !value.id
  const [section, setSection] = useState<'details' | 'models'>('details')
  const [f, setF] = useState({ name: value.name ?? '', description: value.description ?? '', icon: value.icon ?? '', status: (value.status ?? 1) as 0 | 1, sort: String(value.sort ?? '') })
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((o) => ({ ...o, [k]: v })); setDirty(true) }
  const close = () => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const submit = async () => {
    const er: Record<string, string> = {}
    const name = f.name.trim()
    if (!name) er.name = '请输入供应商名称'
    else if (name.length > 128) er.name = '名称最多 128 个字符'
    else if (existing.some((v) => v.id !== value.id && v.name.toLowerCase() === name.toLowerCase())) er.name = '已存在同名供应商'
    if (f.icon.length > 128) er.icon = '图标最多 128 个字符'
    if (f.sort !== '' && !Number.isInteger(Number(f.sort))) er.sort = '排序必须是整数'
    if (f.description.length > 500) er.description = '描述最多 500 个字符'
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true)
    try {
      await api.saveVendor({ ...(value.id ? { id: value.id, version: value.version } : {}), name, description: f.description.trim(), icon: f.icon.trim(), status: f.status, ...(f.sort !== '' ? { sort: Number(f.sort) } : {}) })
      setDirty(false)
      toast(`${isNew ? '已创建' : '已保存'}「${name}」${demo ? '（演示）' : ''}`)
      onSaved()
    } catch (err) { setE({ _submit: vendorErr(err) }) } finally { setBusy(false) }
  }
  return (
    <Drawer open onClose={close} title={isNew ? '新建供应商' : `供应商 · ${value.name}`}
      footer={section === 'details' ? <><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>
        : <button className="btn" onClick={close}>关闭</button>}>
      <div className="stack">
        {!isNew && <div className="tabs kbq-a-drawer-tabs" role="tablist" aria-label="供应商分区">
          <button type="button" role="tab" id="vt-details" aria-controls="vp-details" className="tab" aria-selected={section === 'details'} onClick={() => setSection('details')}>供应商详情</button>
          <button type="button" role="tab" id="vt-models" aria-controls="vp-models" className="tab" aria-selected={section === 'models'} onClick={() => { if (dirty && !window.confirm('详情有未保存的修改，切换后仍保留在表单中。继续？')) return; setSection('models') }}>关联模型（{value.model_count ?? 0}）</button>
        </div>}
        {section === 'details' && <form className="stack" role="tabpanel" id="vp-details" aria-labelledby="vt-details" onSubmit={(x) => { x.preventDefault(); submit() }}>
          {e._submit && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>保存失败：{e._submit}</div></div>}
          <Field label="名称" htmlFor="v-name" error={e.name} required><input id="v-name" className="input" maxLength={128} value={f.name} onChange={(x) => set('name', x.target.value)} aria-invalid={!!e.name} data-autofocus /></Field>
          <Field label="描述" htmlFor="v-desc" error={e.description}><textarea id="v-desc" className="textarea" rows={3} value={f.description} onChange={(x) => set('description', x.target.value)} aria-invalid={!!e.description} /></Field>
          <Field label="图标" htmlFor="v-icon" error={e.icon} hint="图标标识或 https 图片地址，可留空。"><input id="v-icon" className="input mono" maxLength={128} value={f.icon} onChange={(x) => set('icon', x.target.value)} aria-invalid={!!e.icon} /></Field>
          <Field label="排序" htmlFor="v-sort" error={e.sort} hint="数值越小越靠前；留空由系统分配。原版后端不保存排序。"><input id="v-sort" className="input num" type="number" step={1} value={f.sort} onChange={(x) => set('sort', x.target.value)} aria-invalid={!!e.sort} /></Field>
          <Switch checked={f.status === 1} onChange={(v) => set('status', v ? 1 : 0)} label="启用" />
          {!isNew && <dl className="kv-list small"><dt>创建时间</dt><dd>{value.created_time ? dt(value.created_time) : '—'}</dd>{value.updated_time ? <><dt>更新时间</dt><dd>{dt(value.updated_time)}</dd></> : null}</dl>}
        </form>}
        {section === 'models' && value.id && <div role="tabpanel" id="vp-models" aria-labelledby="vt-models"><VendorLinkedModels api={api} demo={demo} vendor={value as Vendor} /></div>}
      </div>
    </Drawer>
  )
}

function VendorLinkedModels({ api, demo, vendor }: { api: AdminApi; demo: boolean; vendor: Vendor }) {
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [kw, setKw] = useState('')
  const [draft, setDraft] = useState('')
  const [data, setData] = useState<Paged<ModelMeta> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [op, setOp] = useState<VendorOperation | null>(null)
  const load = useCallback(async () => {
    setErr(null)
    try { setData(await api.listModels({ page, pageSize: size, vendor: String(vendor.id), keyword: kw || undefined })) } catch (e) { setErr(vendorErr(e)) }
  }, [api, page, size, vendor.id, kw])
  useEffect(() => { load() }, [load])
  useEffect(() => { setSel(new Set()) }, [page, size, kw])
  const rows = data?.items ?? []
  const all = rows.length > 0 && rows.every((r) => sel.has(r.id))
  return (
    <div className="stack">
      <div className="row-wrap"><span className="small">{vendor.model_count} 条关联模型记录</span><span className="spacer" />
        <Link className="btn btn-sm" to={`/models/metadata?vendor=${vendor.id}`}>在模型列表中打开</Link></div>
      <p className="xs muted" style={{ margin: 0 }}>每条元数据记录计数一次；前缀 / 包含 / 后缀规则覆盖的模型不重复计数。</p>
      <form className="row" role="search" onSubmit={(x) => { x.preventDefault(); setKw(draft.trim()); setPage(1) }}>
        <input className="input" type="search" placeholder="按模型名筛选" aria-label="筛选关联模型" value={draft} onChange={(x) => setDraft(x.target.value)} />
        <button className="btn btn-sm" type="submit">筛选</button></form>
      {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">已选 {sel.size} 项<span className="spacer" />
        <button className="btn btn-sm" onClick={() => setOp({ action: 'assign', model_ids: [...sel] })}>改为其他供应商</button>
        <button className="btn btn-sm" onClick={() => setOp({ action: 'assign', model_ids: [...sel], target_vendor_id: 0 })}>清除归属</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>取消</button></div>}
      {err ? <ErrorState message={err} onRetry={load} /> : !data ? <Loading rows={3} /> : !rows.length ? <Empty title="没有关联模型"><p>在模型元数据中把模型归属到该供应商后会显示在这里。</p></Empty>
        : <div className="table-wrap"><table className="tbl"><thead><tr>
          <th style={{ width: 40 }}><input type="checkbox" aria-label="全选本页" checked={all} onChange={(x) => setSel(x.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
          <th>模型</th><th>匹配规则</th><th>状态</th></tr></thead>
          <tbody>{rows.map((m) => <tr key={m.id}>
            <td><input type="checkbox" aria-label={`选择 ${m.model_name}`} checked={sel.has(m.id)} onChange={(x) => { const n = new Set(sel); x.target.checked ? n.add(m.id) : n.delete(m.id); setSel(n) }} /></td>
            <td className="mono small" style={{ overflowWrap: 'anywhere' }}>{m.model_name}</td><td className="small">{NAME_RULES[m.name_rule]}</td>
            <td><span className={`badge ${m.status === 1 ? 'badge-ok' : ''}`}>{m.status === 1 ? '启用' : '禁用'}</span></td>
          </tr>)}</tbody></table></div>}
      {data && <Pager page={page} size={size} total={data.total} onPage={setPage} onSize={(s) => { setSize(s); setPage(1) }} />}
      {op && <VendorOperationDialog api={api} demo={demo} selection={op} onClose={() => setOp(null)} onDone={() => { setSel(new Set()); load() }} />}
    </div>
  )
}

/* ======================= 供应商操作（预览 → 应用） ======================= */
export function VendorOperationDialog({ api, demo, selection, onClose, onDone }: { api: AdminApi; demo: boolean; selection: VendorOperation; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const action = selection.action
  const [target, setTarget] = useState(selection.target_vendor_id !== undefined ? String(selection.target_vendor_id) : '')
  const [vendors, setVendors] = useState<Vendor[] | null>(null)
  const [preview, setPreview] = useState<VendorOperationPreview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (action !== 'delete') api.listVendors({ page: 1, pageSize: 1000 }).then((r) => setVendors(r.items), (e) => setErr(vendorErr(e))) }, [api, action])
  const req: VendorOperation = {
    ...selection, target_vendor_id: action === 'delete' ? undefined : Number(target),
    vendor_ids: action === 'merge' ? selection.vendor_ids?.filter((id) => id !== Number(target)) : selection.vendor_ids,
  }
  const valid = action === 'delete' || (target !== '' && (action !== 'merge' || !!req.vendor_ids?.length))
  const doPreview = async () => { setBusy(true); setErr(null); try { setPreview(await api.previewVendorOperation(req)) } catch (e) { setErr(vendorErr(e)) } finally { setBusy(false) } }
  const apply = async () => {
    if (!preview) return
    setBusy(true); setErr(null)
    try {
      const r = await api.applyVendorOperation({ ...req, expected_version: preview.version })
      toast(`已更新 ${r.updated_models.length} 个模型归属，删除 ${r.deleted_vendors.length} 个供应商${demo ? '（演示）' : ''}`)
      onDone(); onClose()
    } catch (e) { setErr(vendorErr(e)); setPreview(null) } finally { setBusy(false) }
  }
  const title = action === 'merge' ? '合并供应商' : action === 'delete' ? '删除供应商' : '修改模型供应商'
  return (
    <Dialog open onClose={() => { if (!busy) onClose() }} title={title} wide
      footer={<><button className="btn" disabled={busy} onClick={onClose}>取消</button>
        {!preview ? <button className="btn btn-primary" disabled={!valid || busy} onClick={doPreview}>{busy ? '预览中…' : '预览变更'}</button>
          : <button className={`btn ${action === 'assign' ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={apply}>{busy ? '应用中…' : '应用变更'}</button>}</>}>
      <div className="stack" aria-live="polite">
        <p className="small text-2" style={{ margin: 0 }}>应用前先预览受影响的记录。定价、渠道和模型名保持不变。</p>
        {demo && <DemoNote>演示操作只修改本页的演示数据。</DemoNote>}
        {action !== 'delete' && <Field label={action === 'merge' ? '保留的供应商' : '目标供应商'} htmlFor="vo-target"
          hint={action === 'merge' ? '其余来源供应商的模型归属会转移到它，然后被删除；保留供应商的详情不变。' : undefined}>
          <select id="vo-target" className="select" value={target} disabled={busy || !vendors} onChange={(x) => { setTarget(x.target.value); setPreview(null); setErr(null) }}>
            <option value="">{vendors ? '请选择' : '加载中…'}</option>
            {action === 'assign' && <option value="0">无供应商（清除归属）</option>}
            {(vendors ?? []).map((v) => <option key={v.id} value={String(v.id)}>{v.name}</option>)}
          </select>
        </Field>}
        {action === 'delete' && <p className="small" style={{ margin: 0 }}>删除所选的 {req.vendor_ids?.length ?? 0} 个供应商记录？仍有关联模型的供应商不能删除。</p>}
        {err && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>{err}{preview === null && action !== 'delete' && <> <button className="btn btn-ghost btn-sm" onClick={doPreview} disabled={!valid}>重新预览</button></>}</div></div>}
        {preview && <>
          <dl className="kv-list small">
            <dt>来源供应商</dt><dd>{preview.sources.map((s) => s.name).join('、') || '无供应商'}</dd>
            {action !== 'delete' && <><dt>目标供应商</dt><dd>{preview.target?.name || '无供应商'}</dd></>}
            <dt>受影响模型</dt><dd>{preview.models.length} 条</dd>
          </dl>
          {action === 'delete' ? <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>{preview.sources.map((s) => <li key={s.id}>{s.name} · 删除供应商记录</li>)}</ul>
            : preview.models.length ? <div className="table-wrap" style={{ maxHeight: '40vh' }}><table className="tbl"><thead><tr><th>模型</th><th>当前供应商</th><th>目标供应商</th></tr></thead>
              <tbody>{preview.models.map((m) => <tr key={m.id}><td className="mono small" style={{ overflowWrap: 'anywhere' }}>{m.model_name}</td><td className="small">{m.vendor_name || '无供应商'}</td><td className="small">{preview.target?.name || '无供应商'}</td></tr>)}</tbody></table></div>
            : <p className="small muted" style={{ margin: 0 }}>没有模型记录需要变更。</p>}
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= 供应商管理对话框 ======================= */
export function VendorsManagementDialog({ api, demo, onClose, onChanged }: { api: AdminApi; demo: boolean; onClose: () => void; onChanged: () => void }) {
  const [kw, setKw] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Paged<Vendor> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<Partial<Vendor> | null>(null)
  const load = useCallback(async () => { setErr(null); try { setData(await api.listVendors({ page, pageSize: 20, keyword: kw.trim() || undefined })) } catch (e) { setErr(vendorErr(e)) } }, [api, page, kw])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  return <>
    <Dialog open={!edit} onClose={onClose} title="管理供应商" wide
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn btn-primary" onClick={() => setEdit({})}><Icon name="plus" />新增供应商</button></>}>
      <div className="stack">
        <input className="input" type="search" placeholder="搜索供应商" aria-label="搜索供应商" value={kw} onChange={(x) => { setKw(x.target.value); setPage(1) }} data-autofocus />
        {err ? <ErrorState message={err} onRetry={load} /> : !data ? <Loading rows={3} /> : !data.items.length ? <Empty title={kw ? '没有匹配的供应商' : '还没有供应商'} />
          : <div className="table-wrap"><table className="tbl"><thead><tr><th>供应商</th><th>描述</th><th>关联模型</th><th><span className="sr-only">操作</span></th></tr></thead>
            <tbody>{data.items.map((v) => <tr key={v.id}><td style={{ fontWeight: 500 }}>{v.name}</td><td className="small text-2">{v.description || '—'}</td><td className="num">{v.model_count}</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(v)}>编辑</button></td></tr>)}</tbody></table></div>}
        {data && <Pager page={page} size={20} total={data.total} onPage={setPage} />}
      </div>
    </Dialog>
    {edit && <VendorEditor api={api} demo={demo} value={edit} existing={data?.items ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); onChanged() }} />}
  </>
}
