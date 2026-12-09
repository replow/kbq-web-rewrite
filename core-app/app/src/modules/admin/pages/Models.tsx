/**
 * /models/:section — 模型管理（role≥10，路由层已守卫；section 合法性由路由层 Section 处理）。
 *   metadata    模型元数据：列表/筛选/新建编辑/启停/删除/缺失模型/上游同步
 *   vendors     供应商：CRUD、关联模型数、排序
 *   deployments 模型部署（运行时实例）。与 /system-settings/models/model-deployment（服务配置页）不同。
 * 数据唯一来源：useAdmin().api。演示模式零网络，写操作标注「演示」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQueryState, useTitle, useUnsavedGuard } from '../../../hooks'
import { dt, relTime } from '../../../lib/format'
import {
  CopyButton, DataTable, DemoNote, Dialog, Drawer, Empty, ErrorState, Field, Loading, PageHead, Pager, RowMenu, Switch,
  useConfirm, useToast, type Col,
} from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { AdminApi } from '../api'
import type { Deployment, DeploymentConfigInput, DeploymentHardware, DeploymentLocation, DeploymentStatus, EnvPair, ModelMeta, Vendor } from '../types'
import { ROLE_SUPER_ADMIN } from '../types'
import { PrefillGroupManagement, PriceSyncDialog, SquareOrderDialog, SyncWizardDialog } from './models-meta'
import { VendorEditor, VendorOperationDialog, VendorsManagementDialog } from './models-vendors'
import { DeploymentDetailDialog, DeploymentLogsDialog } from './models-deploy'
import type { VendorOperation } from '../types'
import '../admin-ops.css'

/* ---------------- 小工具 ---------------- */
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
const splitList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const uniq = (a: string[]) => [...new Set(a)]

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const id = ++seq.current
    setLoading(true); setError(null)
    try { const d = await fn(); if (id === seq.current) setData(d) }
    catch (e) { if (id === seq.current) setError(errMsg(e)) }
    finally { if (id === seq.current) setLoading(false) }
  }, deps)
  useEffect(() => { reload() }, [reload])
  return { data, loading, error, reload, setData }
}

/** 页内复用：执行写操作 → toast（演示态标注）→ 回调 */
function useRunner(demo: boolean) {
  const toast = useToast()
  return useCallback(async (what: string, fn: () => Promise<unknown>, okMsg: string, after?: () => void) => {
    try { await fn(); toast(okMsg + (demo ? '（演示）' : '')); after?.(); return true }
    catch (e) { toast(`${what}失败：${errMsg(e)}`, 'err'); return false }
  }, [demo, toast])
}

const SECTIONS = [
  { id: 'metadata', label: '模型元数据', desc: '维护模型的展示信息、能力标签、供应商归属与定价覆盖。' },
  { id: 'vendors', label: '供应商', desc: '模型供应商及其展示顺序，模型可归属到某个供应商。' },
  { id: 'deployments', label: '模型部署', desc: '在第三方算力平台上运行的模型实例（运行时）。服务凭据在系统设置中配置。' },
] as const
type SectionId = (typeof SECTIONS)[number]['id']

export default function Models() {
  const { section: raw } = useParams()
  const section: SectionId = SECTIONS.some((s) => s.id === raw) ? (raw as SectionId) : 'metadata'
  const meta = SECTIONS.find((s) => s.id === section)!
  useTitle(meta.label)
  const { mode } = useAdmin()
  return (
    <>
      <PageHead title="模型管理" desc={meta.desc} />
      <nav className="tabs subnav" aria-label="模型管理分区">
        {SECTIONS.map((s) => <Link key={s.id} to={`/models/${s.id}`} className={`tab${s.id === section ? ' active' : ''}`} aria-current={s.id === section ? 'page' : undefined}>{s.label}</Link>)}
      </nav>
      {mode === 'demo' && <div style={{ marginBottom: 16 }}><DemoNote>演示模式：数据保存在本浏览器（localStorage），不会写入后端；上游同步与部署操作不会连接任何外部服务。</DemoNote></div>}
      {section === 'metadata' && <MetadataSection />}
      {section === 'vendors' && <VendorsSection />}
      {section === 'deployments' && <DeploymentsSection />}
    </>
  )
}

/* =====================================================================
 * 模型元数据
 * ===================================================================== */
const NAME_RULES: Record<ModelMeta['name_rule'], string> = { 0: '精确匹配', 1: '前缀匹配', 2: '包含匹配', 3: '后缀匹配' }
const fmtTokens = (n: number) => (!n ? '—' : n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(0)}K` : String(n))

function MetadataSection() {
  const { api, mode, navigate, role } = useAdmin()
  const toast = useToast()
  const demo = mode === 'demo'
  const run = useRunner(demo)
  const confirm = useConfirm()
  const q = useQueryState()
  const page = Math.max(1, Number(q.get('p', '1')) || 1)
  const size = Number(q.get('size', '20')) || 20
  const kw = q.get('q'), vendor = q.get('vendor'), status = q.get('status'), tag = q.get('tag')
  const filtered = !!(kw || vendor || status || tag)

  const vendors = useLoad(() => api.listVendors({ page: 1, pageSize: 1000 }), [api])
  const vendorName = useMemo(() => new Map((vendors.data?.items ?? []).map((v) => [v.id, v.name])), [vendors.data])
  const list = useLoad(() => api.listModels({ page, pageSize: size, keyword: kw || undefined, vendor: vendor || undefined, status: status || undefined, tag: tag || undefined }), [api, page, size, kw, vendor, status, tag])
  const missing = useLoad(() => api.missingModels(), [api])
  const groups = useLoad(() => api.groups(), [api])
  const rows = list.data?.items ?? []

  const [sel, setSel] = useState<Set<number>>(new Set())
  const [edit, setEdit] = useState<Partial<ModelMeta> | null>(null)
  const [showMissing, setShowMissing] = useState(false)
  const [showSync, setShowSync] = useState(false)
  const [tool, setTool] = useState<'price' | 'square' | 'prefill' | 'vendors' | null>(null)
  const [draft, setDraft] = useState({ q: kw, tag })
  useEffect(() => { setDraft({ q: kw, tag }) }, [kw, tag])
  useEffect(() => { setSel(new Set()) }, [page, size, kw, vendor, status, tag])

  const reloadAll = () => { list.reload(); missing.reload() }
  const setStatus = async (ms: ModelMeta[], on: boolean) => {
    const ok = await run(on ? '启用' : '禁用', async () => { for (const m of ms) await api.setModelStatus(m.id, on ? 1 : 0) }, `已${on ? '启用' : '禁用'} ${ms.length} 个模型`, list.reload)
    if (ok) setSel(new Set())
  }
  const delOpts = useRef({ remove_from_channels: false, remove_pricing: false })
  const del = async (ms: ModelMeta[]) => {
    const one = ms.length === 1
    delOpts.current = { remove_from_channels: false, remove_pricing: false }
    if (!await confirm({
      title: one ? '删除模型元数据' : `删除 ${ms.length} 个模型元数据`,
      body: <div className="stack-sm">
        <span>{one ? <>删除「<span className="mono">{ms[0].model_name}</span>」的元数据</> : '删除所选模型的元数据'}后，模型广场将不再展示其描述与标签。</span>
        <label className="check"><input type="checkbox" onChange={(e) => { delOpts.current.remove_from_channels = e.target.checked }} />同时从所有渠道的模型列表中移除</label>
        <label className="check"><input type="checkbox" onChange={(e) => { delOpts.current.remove_pricing = e.target.checked }} />同时删除该模型的定价配置</label>
      </div>,
      danger: true, confirmText: '删除', typeToConfirm: ms.length >= 3 ? '确认删除' : undefined,
    })) return
    try {
      const r = await api.deleteModels(ms.map((m) => m.id), { ...delOpts.current })
      toast(`已删除 ${r.deleted_count} 个模型${r.updated_channels ? `，更新了 ${r.updated_channels} 个渠道` : ''}${demo ? '（演示）' : ''}`)
      setSel(new Set()); reloadAll()
    } catch (e) { toast(`删除失败：${errMsg(e)}`, 'err') }
  }

  const cols: Col<ModelMeta>[] = [
    {
      key: 'name', title: '模型', mobile: 'title', render: (m) => (
        <span className="stack-sm" style={{ gap: 2 }}>
          <span className="mono small" style={{ fontWeight: 500 }}>{m.model_name}</span>
          {m.description && <span className="xs muted ellipsis" style={{ maxWidth: 320, display: 'block' }} title={m.description}>{m.description}</span>}
        </span>),
    },
    { key: 'vendor', title: '供应商', render: (m) => m.vendor_id != null ? (vendorName.get(m.vendor_id) ?? `#${m.vendor_id}`) : <span className="muted">未归属</span> },
    { key: 'status', title: '状态', render: (m) => <Switch checked={m.status === 1} onChange={(v) => setStatus([m], v)} label={<span className="small">{m.status === 1 ? '启用' : '禁用'}</span>} /> },
    { key: 'tags', title: '标签', render: (m) => splitList(m.tags).length ? <span className="kbq-a-chips">{splitList(m.tags).map((t) => <span key={t} className="badge">{t}</span>)}</span> : <span className="muted">—</span> },
    { key: 'ctx', title: '上下文 / 输出', render: (m) => <span className="num nowrap">{fmtTokens(m.context_length)} / {fmtTokens(m.max_output)}</span> },
    { key: 'rule', title: '匹配', mobile: false, render: (m) => <span className="small">{NAME_RULES[m.name_rule] ?? '—'}</span> },
    { key: 'ch', title: '渠道', render: (m) => <Link to={`/channels?model=${encodeURIComponent(m.model_name)}`} className="num" title="查看提供此模型的渠道">{m.bound_channels}</Link> },
    { key: 'price', title: '定价', render: (m) => m.price_override ? <span className="badge badge-info" title={`输入 $${m.price_override.input} / 输出 $${m.price_override.output} 每百万 tokens`}>覆盖</span> : <span className="small muted">全局倍率</span> },
    { key: 'sync', title: '官方同步', mobile: false, render: (m) => m.sync_official ? <span className="badge badge-outline">跟随</span> : <span className="small muted">手动</span> },
    { key: 'upd', title: '更新', mobile: false, render: (m) => <span className="small muted nowrap" title={dt(m.updated_time)}>{relTime(m.updated_time)}</span> },
  ]
  const selRows = rows.filter((r) => sel.has(r.id))

  return (
    <div className="stack">
      {!!missing.data?.length && <div className="alert alert-warn" role="status"><Icon name="info" />
        <div className="row-wrap" style={{ flex: 1 }}>
          <span>有 <strong>{missing.data.length}</strong> 个模型已在渠道中使用，但还没有元数据。</span>
          <span className="spacer" />
          <button className="btn btn-sm" onClick={() => setShowMissing(true)}>查看并补全</button>
        </div>
      </div>}
      {missing.error && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>缺失模型检查失败：{missing.error} <button className="btn btn-ghost btn-sm" onClick={missing.reload}>重试</button></div></div>}
      <div className="card">
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set({ q: draft.q.trim(), tag: draft.tag.trim() }) }}>
          <input className="input" type="search" placeholder="模型名 / 描述" aria-label="搜索模型" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
          <select className="select" aria-label="供应商筛选" value={vendor} onChange={(e) => q.set({ vendor: e.target.value })}>
            <option value="">全部供应商</option>{(vendors.data?.items ?? []).map((v) => <option key={v.id} value={String(v.id)}>{v.name}</option>)}
          </select>
          <select className="select" aria-label="状态筛选" value={status} onChange={(e) => q.set({ status: e.target.value })}>
            <option value="">全部状态</option><option value="1">启用</option><option value="0">禁用</option>
          </select>
          <input className="input" type="search" placeholder="能力标签" aria-label="按标签筛选" value={draft.tag} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} />
          <button className="btn btn-sm btn-primary" type="submit">查询</button>
          {filtered && <button className="btn btn-sm" type="button" onClick={() => q.set({ q: '', vendor: '', status: '', tag: '' })}>重置</button>}
          <span className="spacer" />
          <button className="btn btn-sm" type="button" onClick={() => setShowSync(true)}><Icon name="refresh" />上游同步</button>
          <RowMenu label="更多模型工具" items={[
            { label: '同步模型价格…', onClick: () => setTool('price') },
            { label: '模型广场排序…', onClick: () => setTool('square') },
            { label: '预填分组管理…', onClick: () => setTool('prefill') },
            { label: '管理供应商…', onClick: () => setTool('vendors') },
          ]} />
          <button className="btn btn-sm btn-primary" type="button" onClick={() => setEdit({})}><Icon name="plus" />新建模型</button>
        </form>
        {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">已选 {sel.size} 项<span className="spacer" />
          <button className="btn btn-sm" onClick={() => setStatus(selRows, true)}>启用</button>
          <button className="btn btn-sm" onClick={() => setStatus(selRows, false)}>禁用</button>
          <button className="btn btn-sm btn-danger" onClick={() => del(selRows)}>删除</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>取消</button></div>}
        <DataTable label="模型元数据" rows={rows} cols={cols} loading={list.loading} error={list.error} onRetry={list.reload} selectable selected={sel} onSelect={setSel}
          empty={<Empty title={filtered ? '没有符合条件的模型' : '还没有模型元数据'}>
            {filtered ? <button className="btn btn-sm" onClick={() => q.set({ q: '', vendor: '', status: '', tag: '' })}>清除筛选</button>
              : <><p>可手动新建，或从上游同步官方模型信息。</p><div className="row"><button className="btn btn-sm" onClick={() => setShowSync(true)}>上游同步</button><button className="btn btn-sm btn-primary" onClick={() => setEdit({})}>新建模型</button></div></>}
          </Empty>}
          actions={(m) => <>
            <button className="btn btn-ghost btn-sm" onClick={() => setEdit(m)}>编辑</button>
            <RowMenu label={`${m.model_name} 更多操作`} items={[
              m.status === 1 ? { label: '禁用', onClick: () => setStatus([m], false) } : { label: '启用', onClick: () => setStatus([m], true) },
              { label: '查看渠道', onClick: () => navigate(`/channels?model=${encodeURIComponent(m.model_name)}`) },
              'sep', { label: '删除', danger: true, onClick: () => del([m]) },
            ]} />
          </>} />
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>

      {edit && <ModelDrawer api={api} demo={demo} value={edit} vendors={vendors.data?.items ?? []} groups={groups.data ?? []}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadAll() }} />}
      {showMissing && <Dialog open onClose={() => setShowMissing(false)} title={`缺失元数据的模型（${missing.data?.length ?? 0}）`} wide
        footer={<button className="btn" onClick={() => setShowMissing(false)}>关闭</button>}>
        <div className="stack-sm">
          <p className="small text-2" style={{ margin: 0 }}>这些模型已配置在渠道中、可以被调用，但模型广场缺少描述、标签与供应商信息。可逐个补全，或使用「上游同步」批量拉取。</p>
          <div className="kbq-a-pick" role="list" aria-label="缺失模型">
            {(missing.data ?? []).map((name) => <div key={name} role="listitem" className="row" style={{ minHeight: 40, padding: '0 8px' }}>
              <span className="mono small ellipsis" style={{ flex: 1, minWidth: 0 }}>{name}</span>
              <button className="btn btn-sm" onClick={() => { setShowMissing(false); setEdit({ model_name: name }) }}>创建</button>
            </div>)}
          </div>
        </div>
      </Dialog>}
      {showSync && <SyncWizardDialog api={api} demo={demo} onClose={() => setShowSync(false)} onDone={reloadAll} />}
      {tool === 'price' && <PriceSyncDialog role={role} onClose={() => setTool(null)} />}
      {tool === 'square' && <SquareOrderDialog api={api} demo={demo} role={role} onClose={() => setTool(null)} />}
      {tool === 'prefill' && <PrefillGroupManagement api={api} demo={demo} onClose={() => setTool(null)} />}
      {tool === 'vendors' && <VendorsManagementDialog api={api} demo={demo} onClose={() => setTool(null)} onChanged={vendors.reload} />}
    </div>
  )
}


type MTab = 'meta' | 'price' | 'groups'
const M_FIELD_TAB: Record<string, MTab> = { model_name: 'meta', context_length: 'meta', max_output: 'meta', icon: 'meta', description: 'meta', price: 'price' }

function ModelDrawer({ api, demo, value, vendors, groups, onClose, onSaved }: {
  api: AdminApi; demo: boolean; value: Partial<ModelMeta>; vendors: Vendor[]; groups: string[]; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const isNew = !value.id
  const [f, setF] = useState({
    model_name: value.model_name ?? '', description: value.description ?? '', icon: value.icon ?? '', tags: value.tags ?? '',
    vendor_id: value.vendor_id ?? null as number | null, context_length: String(value.context_length ?? ''), max_output: String(value.max_output ?? ''),
    status: (value.status ?? 1) as 0 | 1, name_rule: (value.name_rule ?? 0) as ModelMeta['name_rule'], sync_official: value.sync_official ?? !isNew,
    price_on: !!value.price_override, p_in: String(value.price_override?.input ?? ''), p_out: String(value.price_override?.output ?? ''), p_cache: String(value.price_override?.cache ?? ''),
    enable_groups: value.enable_groups ?? [],
  })
  const [tab, setTab] = useState<MTab>('meta')
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((o) => ({ ...o, [k]: v })); setDirty(true) }
  const close = () => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const nonNegInt = (s: string) => s === '' || (Number.isInteger(Number(s)) && Number(s) >= 0)
  const nonNeg = (s: string) => s !== '' && Number.isFinite(Number(s)) && Number(s) >= 0

  const submit = async () => {
    const er: Record<string, string> = {}
    if (!f.model_name.trim()) er.model_name = '请输入模型名称'
    else if (f.model_name.length > 128) er.model_name = '模型名称最多 128 个字符'
    else if (/\s/.test(f.model_name.trim())) er.model_name = '模型名称不能包含空白字符'
    if (!nonNegInt(f.context_length)) er.context_length = '请输入非负整数'
    if (!nonNegInt(f.max_output)) er.max_output = '请输入非负整数'
    if (f.icon && f.icon.length > 256) er.icon = '图标最多 256 个字符'
    if (f.description.length > 1000) er.description = '描述最多 1000 个字符'
    if (f.price_on && (!nonNeg(f.p_in) || !nonNeg(f.p_out) || (f.p_cache !== '' && !nonNeg(f.p_cache)))) er.price = '请填写有效的非负价格（输入、输出必填）'
    setE(er)
    const first = Object.keys(er)[0]
    if (first) { setTab(M_FIELD_TAB[first] ?? 'meta'); return }
    setBusy(true)
    try {
      await api.saveModel({
        ...(value.id ? { id: value.id } : {}), model_name: f.model_name.trim(), description: f.description.trim(), icon: f.icon.trim(),
        tags: uniq(splitList(f.tags)).join(','), vendor_id: f.vendor_id, context_length: Number(f.context_length) || 0, max_output: Number(f.max_output) || 0,
        status: f.status, name_rule: f.name_rule, sync_official: f.sync_official, enable_groups: f.enable_groups,
        price_override: f.price_on ? { input: Number(f.p_in), output: Number(f.p_out), ...(f.p_cache !== '' ? { cache: Number(f.p_cache) } : {}) } : null,
      })
      setDirty(false)
      toast(`${isNew ? '已创建' : '已保存'}「${f.model_name.trim()}」${demo ? '（演示）' : ''}`)
      onSaved()
    } catch (err) { setE({ _submit: errMsg(err) }) }
    finally { setBusy(false) }
  }
  const tabs: { id: MTab; label: string }[] = [{ id: 'meta', label: '元数据' }, { id: 'price', label: '价格' }, { id: 'groups', label: '渠道与分组' }]
  const errIn = (t: MTab) => Object.keys(e).some((k) => M_FIELD_TAB[k] === t)

  return (
    <Drawer open onClose={close} title={isNew ? '新建模型' : `编辑模型 · ${value.model_name}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>}>
      <div className="stack">
        {e._submit && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>保存失败：{e._submit}</div></div>}
        <div className="tabs kbq-a-drawer-tabs" role="tablist" aria-label="模型配置分区">
          {tabs.map((t) => <button key={t.id} type="button" role="tab" id={`mt-${t.id}`} aria-controls={`mp-${t.id}`} className="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}{errIn(t.id) && <span className="badge badge-danger" style={{ marginLeft: 4 }}>!</span>}</button>)}
        </div>
        {tab === 'meta' && <div className="stack" role="tabpanel" id="mp-meta" aria-labelledby="mt-meta">
          <Field label="模型名称" htmlFor="m-name" error={e.model_name} required hint="与渠道中的模型名一致；配合匹配规则可覆盖一组模型。">
            <input id="m-name" className="input mono" value={f.model_name} onChange={(x) => set('model_name', x.target.value)} aria-invalid={!!e.model_name} data-autofocus />
          </Field>
          <Field label="匹配规则" htmlFor="m-rule">
            <select id="m-rule" className="select" value={f.name_rule} onChange={(x) => set('name_rule', Number(x.target.value) as ModelMeta['name_rule'])}>
              {Object.entries(NAME_RULES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="供应商" htmlFor="m-vendor">
            <select id="m-vendor" className="select" value={f.vendor_id ?? ''} onChange={(x) => set('vendor_id', x.target.value === '' ? null : Number(x.target.value))}>
              <option value="">未归属</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
          <Field label="描述" htmlFor="m-desc" error={e.description}><textarea id="m-desc" className="textarea" rows={3} value={f.description} onChange={(x) => set('description', x.target.value)} aria-invalid={!!e.description} /></Field>
          <Field label="能力标签" htmlFor="m-tags" hint="逗号分隔，例如：对话,视觉,工具调用。"><input id="m-tags" className="input" value={f.tags} onChange={(x) => set('tags', x.target.value)} /></Field>
          <Field label="图标" htmlFor="m-icon" error={e.icon} hint="图标标识或图片地址，可留空。"><input id="m-icon" className="input mono" value={f.icon} onChange={(x) => set('icon', x.target.value)} aria-invalid={!!e.icon} /></Field>
          {demo && <div className="form-grid">
            <Field label="上下文长度（tokens）" htmlFor="m-ctx" error={e.context_length}><input id="m-ctx" className="input num" type="number" min={0} step={1} value={f.context_length} onChange={(x) => set('context_length', x.target.value)} aria-invalid={!!e.context_length} /></Field>
            <Field label="最大输出（tokens）" htmlFor="m-out" error={e.max_output}><input id="m-out" className="input num" type="number" min={0} step={1} value={f.max_output} onChange={(x) => set('max_output', x.target.value)} aria-invalid={!!e.max_output} /></Field>
          </div>}
          <Switch checked={f.status === 1} onChange={(v) => set('status', v ? 1 : 0)} label="启用（在模型广场展示）" />
          <div className="field"><Switch checked={f.sync_official} onChange={(v) => set('sync_official', v)} label="跟随官方同步" />
            <div className="hint">开启后，「覆盖已有模型」的上游同步会更新此条目。</div></div>
        </div>}
        {tab === 'price' && <div className="stack" role="tabpanel" id="mp-price" aria-labelledby="mt-price">
          {!demo && <div className="alert alert-info" role="note"><Icon name="info" /><div>原版后端的模型元数据没有单独定价字段，这里的设置不会保存。模型价格请在系统设置 · 模型定价中维护。</div></div>}
          {demo && <><div className="field"><Switch checked={f.price_on} onChange={(v) => set('price_on', v)} label="为该模型单独定价" />
            <div className="hint">关闭时使用系统设置中的全局模型倍率。价格单位：美元 / 每百万 tokens。</div></div>
          {f.price_on && <div className="form-grid">
            <Field label="输入价格" htmlFor="m-pin"><input id="m-pin" className="input num" type="number" min={0} step="0.0001" value={f.p_in} onChange={(x) => set('p_in', x.target.value)} aria-invalid={!!e.price} /></Field>
            <Field label="输出价格" htmlFor="m-pout"><input id="m-pout" className="input num" type="number" min={0} step="0.0001" value={f.p_out} onChange={(x) => set('p_out', x.target.value)} aria-invalid={!!e.price} /></Field>
            <Field label="缓存读取价格（可选）" htmlFor="m-pc"><input id="m-pc" className="input num" type="number" min={0} step="0.0001" value={f.p_cache} onChange={(x) => set('p_cache', x.target.value)} /></Field>
          </div>}
          {e.price && <div className="err" role="alert">{e.price}</div>}</>}
          <p className="small muted" style={{ margin: 0 }}>分组倍率与全局倍率在 <Link to="/system-settings/billing/model-pricing">系统设置 · 模型定价</Link> 中维护（需超级管理员）。</p>
        </div>}
        {tab === 'groups' && <div className="stack" role="tabpanel" id="mp-groups" aria-labelledby="mt-groups">
          <div className="field"><span className="label">可用分组</span>
            {groups.length ? <div className="chip-list" role="group" aria-label="可用分组">
              {uniq([...groups, ...f.enable_groups]).map((g) => <button key={g} type="button" className="chip" aria-pressed={f.enable_groups.includes(g)}
                onClick={() => set('enable_groups', f.enable_groups.includes(g) ? f.enable_groups.filter((x) => x !== g) : [...f.enable_groups, g])}>{g}</button>)}
            </div> : <span className="small muted">暂无分组数据。</span>}
            <div className="hint">留空表示所有分组均可见；选中后仅这些分组的用户能在广场看到此模型。</div>
          </div>
          {!isNew && <dl className="kv-list small">
            <dt>绑定渠道</dt><dd>{value.bound_channels ?? 0} 个 · <Link to={`/channels?model=${encodeURIComponent(value.model_name ?? '')}`}>查看渠道</Link></dd>
            <dt>创建时间</dt><dd>{dt(value.created_time)}</dd><dt>更新时间</dt><dd>{dt(value.updated_time)}</dd>
          </dl>}
        </div>}
      </div>
    </Drawer>
  )
}

/* =====================================================================
 * 供应商
 * ===================================================================== */
function VendorsSection() {
  const { api, mode } = useAdmin()
  const demo = mode === 'demo'
  const run = useRunner(demo)
  const confirm = useConfirm()
  const q = useQueryState()
  const page = Math.max(1, Number(q.get('p', '1')) || 1)
  const size = Number(q.get('size', '20')) || 20
  const kw = q.get('q')
  const linkedRaw = q.get('linked', 'all')
  const linked = (['all', 'linked', 'unlinked'] as const).find((x) => x === linkedRaw) ?? 'all'
  const list = useLoad(() => api.listVendors({ page, pageSize: size, keyword: kw || undefined, linked }), [api, page, size, kw, linked])
  const rows = useMemo(() => [...(list.data?.items ?? [])].sort((a, b) => a.sort - b.sort || a.id - b.id), [list.data])
  const [edit, setEdit] = useState<Partial<Vendor> | null>(null)
  const [vsel, setVsel] = useState<Set<number>>(new Set())
  const [vop, setVop] = useState<VendorOperation | null>(null)
  const [draft, setDraft] = useState(kw)
  const [moving, setMoving] = useState(false)
  useEffect(() => { setDraft(kw) }, [kw])

  const move = async (idx: number, dir: -1 | 1) => {
    const j = idx + dir
    if (j < 0 || j >= rows.length) return
    const ids = rows.map((r) => r.id);
    [ids[idx], ids[j]] = [ids[j], ids[idx]]
    setMoving(true)
    await run('调整排序', () => api.reorderVendors(ids), '排序已保存', list.reload)
    setMoving(false)
  }
  const del = async (v: Vendor) => {
    if (!await confirm({
      title: '删除供应商',
      body: <>删除「{v.name}」后，{v.model_count > 0 ? <>其下 <strong>{v.model_count}</strong> 个模型将变为「未归属」，</> : null}该操作不可恢复。</>,
      danger: true, confirmText: '删除', typeToConfirm: v.model_count > 0 ? v.name : undefined,
    })) return
    run('删除', () => api.deleteVendor(v.id), `已删除「${v.name}」`, list.reload)
  }
  const toggle = (v: Vendor, on: boolean) => run(on ? '启用' : '禁用', () => api.saveVendor({ id: v.id, name: v.name, description: v.description, icon: v.icon, status: on ? 1 : 0 }), `「${v.name}」已${on ? '启用' : '禁用'}`, list.reload)
  // 原版后端没有供应商排序接口：仅演示模式提供上下移动
  const sortable = demo && !kw && linked === 'all'

  const cols: Col<Vendor>[] = [
    {
      key: 'sort', title: '排序', mobile: false, render: (v) => {
        const i = rows.indexOf(v)
        return <span className="row nowrap">
          <span className="num muted" style={{ minWidth: 24 }}>{v.sort}</span>
          {sortable && <>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`上移 ${v.name}`} disabled={moving || i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`下移 ${v.name}`} disabled={moving || i === rows.length - 1} onClick={() => move(i, 1)}>↓</button>
          </>}
        </span>
      },
    },
    {
      key: 'name', title: '供应商', mobile: 'title', render: (v) => <span className="row">
        {v.icon && /^https?:\/\//i.test(v.icon) ? <img src={v.icon} alt="" width={20} height={20} style={{ borderRadius: 4 }} /> : null}
        <span style={{ fontWeight: 500 }}>{v.name}</span>
      </span>,
    },
    { key: 'desc', title: '描述', render: (v) => v.description ? <span className="small text-2">{v.description}</span> : <span className="muted">—</span> },
    { key: 'count', title: '关联模型', render: (v) => v.model_count > 0 ? <Link className="num" to={`/models/metadata?vendor=${v.id}`}>{v.model_count} 个</Link> : <span className="muted num">0</span> },
    { key: 'status', title: '状态', render: (v) => <Switch checked={v.status === 1} onChange={(on) => toggle(v, on)} label={<span className="small">{v.status === 1 ? '启用' : '禁用'}</span>} /> },
    { key: 'ct', title: '创建时间', mobile: false, render: (v) => <span className="small muted nowrap">{dt(v.created_time)}</span> },
  ]

  return (
    <div className="card">
      <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set({ q: draft.trim() }) }}>
        <input className="input" type="search" placeholder="供应商名称" aria-label="搜索供应商" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <select className="select" aria-label="关联筛选" value={linked} onChange={(e) => q.set({ linked: e.target.value === 'all' ? '' : e.target.value })}>
          <option value="all">全部</option><option value="linked">有关联模型</option><option value="unlinked">无关联模型</option>
        </select>
        <button className="btn btn-sm btn-primary" type="submit">查询</button>
        <span className="spacer" />
        <button className="btn btn-sm btn-primary" type="button" onClick={() => setEdit({})}><Icon name="plus" />新建供应商</button>
      </form>
      {vsel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">已选 {vsel.size} 个供应商<span className="spacer" />
        <button className="btn btn-sm" disabled={vsel.size < 2} title={vsel.size < 2 ? '至少选择 2 个供应商才能合并' : undefined} onClick={() => setVop({ action: 'merge', vendor_ids: [...vsel] })}>合并</button>
        <button className="btn btn-sm btn-danger" onClick={() => setVop({ action: 'delete', vendor_ids: [...vsel] })}>删除</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setVsel(new Set())}>取消</button></div>}
      {demo && !sortable && rows.length > 1 && <p className="small muted" style={{ margin: 0, padding: '8px 16px' }}>清除搜索与筛选后可调整排序。</p>}
      {!demo && <p className="small muted" style={{ margin: 0, padding: '8px 16px' }}>后端未提供供应商排序接口，列表按服务端返回顺序显示。</p>}
      <DataTable label="供应商列表" rows={rows} cols={cols} loading={list.loading} error={list.error} onRetry={list.reload}
        selectable selected={vsel} onSelect={setVsel}
        empty={<Empty title={kw || linked !== 'all' ? '没有符合条件的供应商' : '还没有供应商'}>
          {!(kw || linked !== 'all') && <button className="btn btn-sm btn-primary" onClick={() => setEdit({})}>新建供应商</button>}
        </Empty>}
        actions={(v) => <>
          <button className="btn btn-ghost btn-sm" onClick={() => setEdit(v)}>编辑</button>
          <RowMenu label={`${v.name} 更多操作`} items={[
            v.status === 1 ? { label: '禁用', onClick: () => toggle(v, false) } : { label: '启用', onClick: () => toggle(v, true) },
            { label: '合并到其他供应商…', onClick: () => setVop({ action: 'merge', vendor_ids: [v.id] }) },
            { label: '关联模型…', onClick: () => setEdit(v), disabled: v.model_count === 0 },
            'sep', { label: '删除', danger: true, onClick: () => del(v) },
          ]} />
        </>} />
      <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      {edit && <VendorEditor api={api} demo={demo} value={edit} existing={rows} onClose={() => { setEdit(null); list.reload() }} onSaved={() => { setEdit(null); list.reload() }} />}
      {vop && <VendorOperationDialog api={api} demo={demo} selection={vop} onClose={() => setVop(null)} onDone={() => { setVsel(new Set()); list.reload() }} />}
    </div>
  )
}

/* =====================================================================
 * 模型部署（运行时实例）
 * ===================================================================== */
const D_STATUS: Record<DeploymentStatus, [string, string]> = {
  running: ['运行中', 'badge-ok'], pending: ['创建中', 'badge-info'], stopped: ['已停止', ''], failed: ['失败', 'badge-danger'], expired: ['已到期', 'badge-warn'],
}
/** 后端未启用 / 未配置部署服务时的错误特征（settings 接口之外的兜底判断） */
const NOT_READY = /未启用|未配置|未开启|not\s*enabled|not\s*configured|disabled|api[_ ]?key/i
type EnvRow = EnvPair

function DeploymentsSection() {
  const { api, mode, role } = useAdmin()
  const demo = mode === 'demo'
  const run = useRunner(demo)
  const confirm = useConfirm()
  const q = useQueryState()
  const page = Math.max(1, Number(q.get('p', '1')) || 1)
  const size = Number(q.get('size', '20')) || 20
  const kw = q.get('q'), status = q.get('status')
  const settings = useLoad(() => api.deploymentSettings(), [api])
  const list = useLoad(() => api.listDeployments({ page, pageSize: size, keyword: kw || undefined, status: status || undefined }), [api, page, size, kw, status])
  const rows = list.data?.items ?? []
  const [draft, setDraft] = useState(kw)
  useEffect(() => { setDraft(kw) }, [kw])
  const [creating, setCreating] = useState(false)
  const [dlg, setDlg] = useState<{ kind: 'rename' | 'extend' | 'config'; d: Deployment } | null>(null)
  const [view, setView] = useState<{ kind: 'detail' | 'logs'; d: Deployment } | null>(null)

  if (settings.loading && !settings.data) return <div className="card"><Loading rows={3} /></div>
  const notReady = settings.data?.enabled === false ? (settings.data.message || '部署服务未启用') : list.error && NOT_READY.test(list.error) ? list.error : null
  if (settings.error || notReady) {
    return (
      <div className="card"><div className="state kbq-a-honest" role="status">
        <h3>部署服务未启用或未配置</h3>
        <p className="text-2">后端返回：{settings.error ?? notReady}</p>
        <p className="small muted">模型部署需要先在系统设置中启用部署服务并填写服务商 API Key。这里不会显示任何假数据。</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          {role === ROLE_SUPER_ADMIN
            ? <Link className="btn btn-primary btn-sm" to="/system-settings/models/model-deployment">前往部署服务配置</Link>
            : <span className="small">请联系超级管理员完成配置。</span>}
          <button className="btn btn-sm" onClick={() => { settings.reload(); list.reload() }}><Icon name="refresh" />重新检查</button>
        </div>
      </div></div>
    )
  }

  const stop = async (d: Deployment) => {
    if (await confirm({ title: '停止部署', body: <>停止「{d.name}」后，其接入地址将不可用；已产生的费用不会退还。</>, danger: true, confirmText: '停止' }))
      run('停止', () => api.stopDeployment(d.id), `「${d.name}」已停止`, list.reload)
  }
  const del = async (d: Deployment) => {
    if (await confirm({ title: '删除部署', body: <>永久删除「{d.name}」及其配置。{d.status === 'running' ? '运行中的部署需要先停止。' : ''}</>, danger: true, confirmText: '删除', typeToConfirm: d.name }))
      run('删除', () => api.deleteDeployment(d.id), `已删除「${d.name}」`, list.reload)
  }

  const cols: Col<Deployment>[] = [
    { key: 'name', title: '名称', mobile: 'title', render: (d) => <span className="stack-sm" style={{ gap: 2 }}><span style={{ fontWeight: 500 }}>{d.name}</span><span className="xs muted mono">{d.id}</span></span> },
    { key: 'model', title: '镜像', render: (d) => d.model ? <span className="kbq-a-mono-cell" title={d.model}>{d.model}</span> : <span className="muted">—</span> },
    { key: 'status', title: '状态', render: (d) => { const [l, c] = D_STATUS[d.status] ?? [d.status, '']; return <span className={`badge ${c}`} title={d.status_text}><span className="dot" />{l}</span> } },
    { key: 'hw', title: '硬件', render: (d) => <span className="small nowrap">{d.hardware || '—'} ×{d.gpu_count}</span> },
    { key: 'rep', title: '副本', render: (d) => <span className="num">{d.replicas || '—'}</span> },
    { key: 'region', title: '区域', mobile: false, render: (d) => <span className="small">{d.region || '—'}</span> },
    { key: 'cost', title: '费用', render: (d) => d.hourly_cost ? <span className="num nowrap">${d.hourly_cost.toFixed(2)}/小时</span> : <span className="muted">—</span> },
    { key: 'exp', title: '剩余 / 到期', render: (d) => d.time_remaining ? <span className="small nowrap">{d.time_remaining}{typeof d.completed_percent === 'number' ? ` · ${d.completed_percent}%` : ''}</span>
      : d.expires_at ? <span className={`small nowrap${d.expires_at * 1000 < Date.now() ? ' danger-text' : ''}`} title={dt(d.expires_at)}>{dt(d.expires_at)}</span> : <span className="muted">—</span> },
    { key: 'ep', title: '接入地址', render: (d) => d.endpoint ? <span className="row nowrap"><span className="kbq-a-mono-cell" title={d.endpoint}>{d.endpoint}</span><CopyButton text={d.endpoint} label={`复制 ${d.name} 接入地址`} iconOnly /></span> : <span className="muted small">尚未分配</span> },
  ]

  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>此处管理正在运行的部署实例。部署服务的启用与凭据在 {role === ROLE_SUPER_ADMIN ? <Link to="/system-settings/models/model-deployment">系统设置 · 模型部署</Link> : '系统设置 · 模型部署（超级管理员）'} 中配置。</p>
      <div className="card">
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set({ q: draft.trim() }) }}>
          <input className="input" type="search" placeholder="名称" aria-label="搜索部署" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <select className="select" aria-label="状态筛选" value={status} onChange={(e) => q.set({ status: e.target.value })}>
            <option value="">全部状态</option>{Object.entries(D_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="btn btn-sm btn-primary" type="submit">查询</button>
          <span className="spacer" />
          <button className="btn btn-sm btn-ghost" type="button" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
          <button className="btn btn-sm btn-primary" type="button" onClick={() => setCreating(true)}><Icon name="plus" />创建部署</button>
        </form>
        {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> :
          <DataTable label="部署列表" rows={rows} cols={cols} loading={list.loading}
            empty={<Empty title={kw || status ? '没有符合条件的部署' : '还没有部署'}>{!(kw || status) && <button className="btn btn-sm btn-primary" onClick={() => setCreating(true)}>创建部署</button>}</Empty>}
            actions={(d) => <RowMenu label={`${d.name} 操作`} items={[
              { label: '详情', onClick: () => setView({ kind: 'detail', d }) },
              { label: '日志', onClick: () => setView({ kind: 'logs', d }) },
              'sep',
              { label: '重命名', onClick: () => setDlg({ kind: 'rename', d }) },
              { label: '续期', onClick: () => setDlg({ kind: 'extend', d }), disabled: d.status === 'failed' },
              { label: '修改配置', onClick: () => setDlg({ kind: 'config', d }), disabled: d.status === 'expired' || d.status === 'failed' },
              { label: demo ? '停止' : '停止（后端无此接口）', onClick: () => stop(d), disabled: !demo || !(d.status === 'running' || d.status === 'pending') },
              'sep', { label: '删除', danger: true, onClick: () => del(d) },
            ]} />} />}
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>
      {creating && <CreateDeploymentDrawer api={api} demo={demo} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); list.reload() }} />}
      {view?.kind === 'detail' && <DeploymentDetailDialog api={api} demo={demo} d={view.d} onClose={() => setView(null)} onLogs={() => setView({ kind: 'logs', d: view.d })} />}
      {view?.kind === 'logs' && <DeploymentLogsDialog api={api} demo={demo} d={view.d} onClose={() => setView(null)} />}
      {dlg?.kind === 'rename' && <PromptDialog title={`重命名 · ${dlg.d.name}`} label="新名称" initial={dlg.d.name} validate={nameErr}
        onClose={() => setDlg(null)} onSubmit={(v) => run('重命名', () => api.renameDeployment(dlg.d.id, v), `已重命名为「${v}」`, () => { setDlg(null); list.reload() })} />}
      {dlg?.kind === 'extend' && <PromptDialog title={`续期 · ${dlg.d.name}`} label="续期时长（小时）" initial="24" type="number"
        hint={`${dlg.d.hourly_cost ? `按当前 $${dlg.d.hourly_cost.toFixed(2)}/小时估算；` : ''}费用以服务商实际账单为准。当前剩余：${dlg.d.time_remaining ?? (dlg.d.expires_at ? dt(dlg.d.expires_at) : '—')}`}
        validate={(v) => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 720 ? undefined : '请输入 1–720 的整数')}
        onClose={() => setDlg(null)} onSubmit={(v) => run('续期', () => api.extendDeployment(dlg.d.id, Number(v)), `已续期 ${v} 小时`, () => { setDlg(null); list.reload() })} />}
      {dlg?.kind === 'config' && <ConfigDialog d={dlg.d} onClose={() => setDlg(null)}
        onSubmit={(cfg) => run('修改配置', () => api.updateDeploymentConfig(dlg.d.id, cfg), '配置已提交', () => { setDlg(null); list.reload() })} />}
    </div>
  )
}

function nameErr(v: string) {
  if (!v.trim()) return '请输入名称'
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(v.trim())) return '3–40 位，小写字母、数字与连字符，不能以连字符开头或结尾'
  return undefined
}

function PromptDialog({ title, label, initial, hint, type = 'text', validate, onClose, onSubmit }: {
  title: string; label: string; initial: string; hint?: string; type?: 'text' | 'number'; validate: (v: string) => string | undefined
  onClose: () => void; onSubmit: (v: string) => Promise<unknown>
}) {
  const [v, setV] = useState(initial)
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const submit = async () => { const e = validate(v); setErr(e); if (e) return; setBusy(true); await onSubmit(v.trim()); setBusy(false) }
  return (
    <Dialog open onClose={onClose} title={title}
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '确定'}</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={label} htmlFor="pd-input" error={err} hint={hint}>
          <input id="pd-input" className={`input${type === 'number' ? ' num' : ''}`} type={type} value={v} onChange={(e) => setV(e.target.value)} aria-invalid={!!err} data-autofocus />
        </Field>
      </form>
    </Dialog>
  )
}

function envErr(rows: EnvRow[]) {
  const keys = rows.map((r) => r.key.trim()).filter(Boolean)
  if (rows.some((r) => !r.key.trim() && r.value)) return '填写了值的环境变量必须有名称'
  if (keys.some((k) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))) return '变量名只能包含字母、数字、下划线，且不能以数字开头'
  if (new Set(keys).size !== keys.length) return '变量名不能重复'
  return undefined
}

function EnvEditor({ rows, onChange, existing = [] }: { rows: EnvRow[]; onChange: (r: EnvRow[]) => void; existing?: string[] }) {
  return (
    <div className="stack-sm">
      {rows.map((r, i) => <div key={i} className="kbq-a-env">
        <input className="input mono" placeholder="变量名" aria-label={`第 ${i + 1} 个变量名`} value={r.key} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
        <input className="input mono" type="password" autoComplete="new-password" aria-label={`第 ${i + 1} 个变量值`}
          placeholder={existing.includes(r.key) ? '已配置，留空不修改' : '值（只写，不回显）'} value={r.value} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
        <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`删除第 ${i + 1} 个变量`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon name="trash" /></button>
      </div>)}
      <div><button type="button" className="btn btn-sm" onClick={() => onChange([...rows, { key: '', value: '' }])}><Icon name="plus" />添加变量</button></div>
    </div>
  )
}

function CreateDeploymentDrawer({ api, demo, onClose, onCreated }: { api: AdminApi; demo: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ name: '', image_url: 'ollama/ollama:latest', traffic_port: '11434', hardware_id: '', gpu_count: '1', replicas: '1', hours: '1', registry_username: '', registry_secret: '' })
  const [locs, setLocs] = useState<string[]>([])
  const [env, setEnv] = useState<EnvRow[]>([])
  const [secret, setSecret] = useState<EnvRow[]>([])
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  const hardware = useLoad<DeploymentHardware[]>(() => api.deploymentHardware(), [api])
  const gpu = Number(f.gpu_count)
  const locations = useLoad<DeploymentLocation[]>(
    () => (f.hardware_id && Number.isInteger(gpu) && gpu > 0 ? api.deploymentLocations(f.hardware_id, gpu) : Promise.resolve([])),
    [api, f.hardware_id, gpu],
  )
  useEffect(() => { setLocs((l) => l.filter((id) => (locations.data ?? []).some((x) => x.id === id))) }, [locations.data])
  const hw = (hardware.data ?? []).find((h) => h.id === f.hardware_id)
  const maxGpu = hw?.max_gpus ?? 8
  const set = (k: keyof typeof f, v: string) => { setF((o) => ({ ...o, [k]: v })); setDirty(true) }
  const close = () => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const intIn = (s: string, lo: number, hi: number) => Number.isInteger(Number(s)) && Number(s) >= lo && Number(s) <= hi
  const submit = async () => {
    const er: Record<string, string> = {}
    const ne = nameErr(f.name); if (ne) er.name = ne
    if (!f.image_url.trim()) er.image_url = '请输入镜像地址'
    if (!intIn(f.traffic_port, 1, 65535)) er.traffic_port = '1–65535 的整数'
    if (!f.hardware_id) er.hardware_id = '请选择硬件'
    if (!intIn(f.gpu_count, 1, maxGpu)) er.gpu_count = `1–${maxGpu} 的整数`
    if (!locs.length) er.locs = '至少选择一个部署位置'
    if (!intIn(f.replicas, 1, 20)) er.replicas = '1–20 的整数'
    if (!intIn(f.hours, 1, 720)) er.hours = '1–720 的整数'
    const ee = envErr(env); if (ee) er.env = ee
    const se = envErr(secret); if (se) er.secret = se
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true)
    const pick = (rows: EnvRow[]) => rows.filter((r) => r.key.trim()).map((r) => ({ key: r.key.trim(), value: r.value }))
    try {
      await api.createDeployment({
        name: f.name.trim(), image_url: f.image_url.trim(), traffic_port: Number(f.traffic_port), hardware_id: f.hardware_id,
        gpu_count: Number(f.gpu_count), location_ids: locs, replicas: Number(f.replicas), hours: Number(f.hours),
        env: pick(env), secret_env: pick(secret), registry_username: f.registry_username.trim() || undefined, registry_secret: f.registry_secret || undefined,
      })
      setDirty(false)
      toast(`已提交创建「${f.name.trim()}」${demo ? '（演示，不会真正运行）' : '，服务商分配资源后状态会更新'}`)
      onCreated()
    } catch (err) { setE({ _submit: errMsg(err) }) }
    finally { setBusy(false) }
  }
  return (
    <Drawer open onClose={close} title="创建部署"
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '创建'}</button></>}>
      <div className="stack">
        {demo && <DemoNote>演示模式只在本页记录一条「创建中」的部署，不会调用算力平台，也不会产生费用。硬件与位置为示例数据。</DemoNote>}
        {e._submit && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>创建失败：{e._submit}</div></div>}
        <Field label="容器名称" htmlFor="dp-name" error={e.name} required hint="3–40 位小写字母、数字与连字符。"><input id="dp-name" className="input mono" value={f.name} onChange={(x) => set('name', x.target.value)} aria-invalid={!!e.name} data-autofocus /></Field>
        <div className="form-grid">
          <Field label="镜像" htmlFor="dp-img" error={e.image_url} required><input id="dp-img" className="input mono" value={f.image_url} onChange={(x) => set('image_url', x.target.value)} aria-invalid={!!e.image_url} /></Field>
          <Field label="服务端口" htmlFor="dp-port" error={e.traffic_port}><input id="dp-port" className="input num" type="number" min={1} max={65535} value={f.traffic_port} onChange={(x) => set('traffic_port', x.target.value)} aria-invalid={!!e.traffic_port} /></Field>
        </div>
        <Field label="硬件类型" htmlFor="dp-hw" error={e.hardware_id ?? (hardware.error ? `硬件列表加载失败：${hardware.error}` : undefined)} required>
          <select id="dp-hw" className="select" value={f.hardware_id} onChange={(x) => set('hardware_id', x.target.value)} disabled={hardware.loading} aria-invalid={!!e.hardware_id}>
            <option value="">{hardware.loading ? '加载中…' : '请选择'}</option>
            {(hardware.data ?? []).map((h) => <option key={h.id} value={h.id}>{h.label}（最多 {h.max_gpus} GPU）</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="每容器 GPU 数" htmlFor="dp-gpu" error={e.gpu_count}><input id="dp-gpu" className="input num" type="number" min={1} max={maxGpu} value={f.gpu_count} onChange={(x) => set('gpu_count', x.target.value)} aria-invalid={!!e.gpu_count} /></Field>
          <Field label="副本数" htmlFor="dp-rep" error={e.replicas}><input id="dp-rep" className="input num" type="number" min={1} max={20} value={f.replicas} onChange={(x) => set('replicas', x.target.value)} aria-invalid={!!e.replicas} /></Field>
          <Field label="时长（小时）" htmlFor="dp-hours" error={e.hours}><input id="dp-hours" className="input num" type="number" min={1} max={720} value={f.hours} onChange={(x) => set('hours', x.target.value)} aria-invalid={!!e.hours} /></Field>
        </div>
        <div className="field"><span className="label">部署位置<span className="danger-text" aria-hidden> *</span></span>
          {!f.hardware_id ? <span className="small muted">先选择硬件与 GPU 数，再加载可用位置。</span>
            : locations.loading ? <span className="small muted">正在查询可用位置…</span>
            : locations.error ? <span className="small danger-text">位置加载失败：{locations.error}</span>
            : !(locations.data ?? []).length ? <span className="small muted">该配置当前没有可用位置，请调整 GPU 数或换一种硬件。</span>
            : <div className="chip-list" role="group" aria-label="部署位置">
              {(locations.data ?? []).map((l) => <button key={l.id} type="button" className="chip" aria-pressed={locs.includes(l.id)}
                onClick={() => { setLocs(locs.includes(l.id) ? locs.filter((x) => x !== l.id) : [...locs, l.id]); setDirty(true) }}>{l.name}</button>)}
            </div>}
          {e.locs && <div className="err" role="alert">{e.locs}</div>}
        </div>
        <div className="field"><span className="label">环境变量</span>
          <EnvEditor rows={env} onChange={(r) => { setEnv(r); setDirty(true) }} />
          {e.env && <div className="err" role="alert">{e.env}</div>}
        </div>
        <div className="field"><span className="label">机密环境变量</span>
          <EnvEditor rows={secret} onChange={(r) => { setSecret(r); setDirty(true) }} />
          {e.secret ? <div className="err" role="alert">{e.secret}</div> : <div className="hint">值只写入、不回显，适合存放推理服务所需的令牌。</div>}
        </div>
        <div className="form-grid">
          <Field label="镜像仓库用户名" htmlFor="dp-ru" hint="私有镜像才需要。"><input id="dp-ru" className="input" autoComplete="off" value={f.registry_username} onChange={(x) => set('registry_username', x.target.value)} /></Field>
          <Field label="镜像仓库密钥" htmlFor="dp-rs" hint="只写，不回显。"><input id="dp-rs" className="input" type="password" autoComplete="new-password" value={f.registry_secret} onChange={(x) => set('registry_secret', x.target.value)} /></Field>
        </div>
        <p className="small muted" style={{ margin: 0 }}>费用以算力服务商实际报价为准；此处不做价格估算。</p>
      </div>
    </Drawer>
  )
}

function ConfigDialog({ d, onClose, onSubmit }: { d: Deployment; onClose: () => void; onSubmit: (cfg: DeploymentConfigInput) => Promise<unknown> }) {
  const [image, setImage] = useState('')
  const [port, setPort] = useState('')
  const [env, setEnv] = useState<EnvRow[]>(d.env_keys.map((k) => ({ key: k, value: '' })))
  const [secret, setSecret] = useState<EnvRow[]>([])
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const er: Record<string, string> = {}
    if (port && !(Number.isInteger(Number(port)) && Number(port) >= 1 && Number(port) <= 65535)) er.port = '1–65535 的整数'
    const ee = envErr(env); if (ee) er.env = ee
    const se = envErr(secret); if (se) er.secret = se
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true)
    // 仅提交有值的变量；已有变量留空 = 保持不变
    const pick = (rows: EnvRow[]) => rows.filter((r) => r.key.trim() && r.value).map((r) => ({ key: r.key.trim(), value: r.value }))
    await onSubmit({ env: pick(env), secret_env: pick(secret), image_url: image.trim() || undefined, traffic_port: port ? Number(port) : undefined })
    setBusy(false)
  }
  return (
    <Dialog open onClose={onClose} title={`修改配置 · ${d.name}`} wide
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '保存'}</button></>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>副本数在创建后不可修改（原版接口不支持）。留空的字段保持不变。</p>
        <div className="form-grid">
          <Field label="镜像地址" htmlFor="dc-img" hint={d.model ? `当前：${d.model}` : undefined}><input id="dc-img" className="input mono" value={image} onChange={(x) => setImage(x.target.value)} placeholder="留空不修改" data-autofocus /></Field>
          <Field label="服务端口" htmlFor="dc-port" error={e.port}><input id="dc-port" className="input num" type="number" min={1} max={65535} value={port} onChange={(x) => setPort(x.target.value)} placeholder="留空不修改" aria-invalid={!!e.port} /></Field>
        </div>
        <div className="field"><span className="label">环境变量</span>
          <EnvEditor rows={env} onChange={setEnv} existing={d.env_keys} />
          {e.env ? <div className="err" role="alert">{e.env}</div> : <div className="hint">已有变量的值不会回显；留空表示保持不变，填写则覆盖。</div>}
        </div>
        <div className="field"><span className="label">机密环境变量</span>
          <EnvEditor rows={secret} onChange={setSecret} />
          {e.secret ? <div className="err" role="alert">{e.secret}</div> : <div className="hint">以 secret_env_variables 提交，服务商侧加密保存。</div>}
        </div>
      </div>
    </Dialog>
  )
}
