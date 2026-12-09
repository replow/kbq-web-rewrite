/**
 * 模型元数据页的对话框（对齐 rc.52 features/models/components/dialogs 的端点与业务行为）：
 * - 上游同步向导（含冲突逐项选择，原版 sync-wizard-dialog / upstream-conflict-dialog）
 * - 模型广场排序（model-square-order-dialog，写系统选项 model_square_setting.*，仅超管）
 * - 预填分组管理（prefill-group-management：列表对话框 + 表单抽屉）
 * - 价格同步（price-sync-dialog：原版内嵌系统设置的上游倍率同步，这里跳转到对应设置页）
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { DemoNote, Dialog, Drawer, Empty, ErrorState, Field, Loading, Seg, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import type { AdminApi } from '../api'
import type { MetadataSyncCandidate, MetadataSyncField, MetadataSyncPreview, MetadataSyncResult, ModelSquareUsage, PrefillGroup, PrefillType, SquareOrder } from '../types'
import { ROLE_SUPER_ADMIN } from '../types'

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
const FIELD_LABEL: Record<MetadataSyncField, string> = { description: '描述', icon: '图标', tags: '标签', vendor: '供应商', endpoints: '端点', name_rule: '匹配规则', status: '状态' }
const KIND_LABEL: Record<MetadataSyncCandidate['kind'], string> = {
  create: '新增', update: '有差异', unchanged: '无变化', blocked: '已锁定', missing_upstream: '上游无此模型', missing_vendor: '缺少供应商',
}

/* ======================= 上游同步向导 ======================= */
export function SyncWizardDialog({ api, demo, onClose, onDone }: { api: AdminApi; demo: boolean; onClose: () => void; onDone: () => void }) {
  const [pv, setPv] = useState<MetadataSyncPreview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [tab, setTab] = useState<'create' | 'update' | 'other'>('create')
  /** 每个模型选中的字段；create 只需选中即可 */
  const [picked, setPicked] = useState<Record<string, Set<MetadataSyncField>>>({})
  const [res, setRes] = useState<MetadataSyncResult | null>(null)
  const load = useCallback(async () => {
    setBusy(true); setErr(null); setRes(null)
    try {
      const p = await api.syncPreview()
      setPv(p)
      // 与原版一致：新增项默认全选，有差异的条目默认不选（需逐项确认覆盖）
      setPicked(Object.fromEntries(p.candidates.filter((c) => c.kind === 'create').map((c) => [c.model_name, new Set(c.fields.map((f) => f.field))])))
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }, [api])
  useEffect(() => { load() }, [load])
  const groups = useMemo(() => {
    const c = pv?.candidates ?? []
    return { create: c.filter((x) => x.kind === 'create'), update: c.filter((x) => x.kind === 'update'), other: c.filter((x) => x.kind !== 'create' && x.kind !== 'update') }
  }, [pv])
  const toggle = (c: MetadataSyncCandidate, field?: MetadataSyncField) => setPicked((p) => {
    const n = { ...p }
    const cur = new Set(n[c.model_name] ?? [])
    if (!field) { if (n[c.model_name]) delete n[c.model_name]; else n[c.model_name] = new Set(c.fields.map((f) => f.field)); return n }
    cur.has(field) ? cur.delete(field) : cur.add(field)
    if (cur.size) n[c.model_name] = cur; else delete n[c.model_name]
    return n
  })
  const selections = (pv?.candidates ?? []).filter((c) => picked[c.model_name] && (c.kind === 'create' || c.kind === 'update'))
    .map((c) => ({ model_name: c.model_name, record_version: c.record_version, create: c.kind === 'create', fields: [...picked[c.model_name]] }))
  const overwrite = selections.filter((s) => !s.create).length
  const apply = async () => {
    if (!pv) return
    setBusy(true); setErr(null)
    try { const r = await api.syncApply({ locale: pv.source.locale, version: pv.source.version }, selections); setRes(r); if (!r.simulated) onDone() }
    catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const list = groups[tab]
  return (
    <Dialog open onClose={onClose} title="从上游同步模型元数据" wide
      footer={<><button className="btn" onClick={onClose}>{res ? '完成' : '取消'}</button>
        {!res && <button className="btn btn-ghost" disabled={busy} onClick={load}>重新预览</button>}
        {!res && <button className={`btn ${overwrite ? 'btn-danger' : 'btn-primary'}`} disabled={busy || !selections.length} onClick={apply}>
          {busy && pv ? '同步中…' : `应用 ${selections.length} 项${overwrite ? `（覆盖 ${overwrite} 项）` : ''}`}</button>}</>}>
      <div className="stack" aria-live="polite">
        <p className="small text-2" style={{ margin: 0 }}>先预览官方模型库与本站的差异，再逐项选择要新增的模型和要覆盖的字段。预览不会写入任何数据。</p>
        {demo && <DemoNote>演示模式不连接官方模型库：候选项由本地数据生成，字段值标有「示例」，应用后不会写入。</DemoNote>}
        {err && <ErrorState message={err} onRetry={pv ? undefined : load} />}
        {busy && !pv ? <Loading rows={4} /> : res ? <div className="kbq-a-result ok stack-sm">
          <div className="row"><strong>{res.simulated ? '模拟结果' : '同步完成'}</strong>{res.simulated && <span className="badge">simulated · 未实际写入</span>}</div>
          <div className="kbq-a-stats">
            <div className="stat"><div className="k">新增</div><div className="v num">{res.created_models.length}</div></div>
            <div className="stat"><div className="k">更新</div><div className="v num">{res.updated_models}</div></div>
            <div className="stat"><div className="k">新建供应商</div><div className="v num">{res.created_vendors.length}</div></div>
          </div>
        </div> : pv && <>
          <p className="xs muted" style={{ margin: 0 }}>数据源版本 {pv.source.version || '—'} · 语言 {pv.source.locale}{pv.simulated && ' · 示例数据'}</p>
          <Seg label="候选分组" value={tab} onChange={setTab} options={[
            { value: 'create', label: `新增（${groups.create.length}）` }, { value: 'update', label: `冲突 / 有差异（${groups.update.length}）` }, { value: 'other', label: `其他（${groups.other.length}）` },
          ]} />
          {tab === 'update' && groups.update.length > 0 && <p className="small kbq-a-warn-text" style={{ margin: 0 }}>勾选的字段会用上游值覆盖本站当前值，手动修改将丢失。逐字段勾选以只覆盖需要的部分。</p>}
          {!list.length ? <Empty title="没有条目" /> : <div className="stack-sm" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
            {list.map((c) => {
              const sel = picked[c.model_name]
              const selectable = c.kind === 'create' || c.kind === 'update'
              return <div key={c.model_name} className="kbq-a-route" role="group" aria-label={c.model_name}>
                <label className="check" style={{ fontWeight: 500 }}>
                  {selectable && <input type="checkbox" checked={!!sel} onChange={() => toggle(c)} />}
                  <span className="mono small">{c.model_name}</span>
                  <span className={`badge ${c.kind === 'create' ? 'badge-info' : c.kind === 'update' ? 'badge-warn' : ''}`}>{KIND_LABEL[c.kind]}</span>
                  {c.vendor_to_create && <span className="xs muted">将新建供应商「{c.vendor_to_create}」</span>}
                </label>
                {c.kind === 'update' && c.fields.map((f) => <div key={f.field} className="stack-sm" style={{ gap: 4 }}>
                  <label className="check small"><input type="checkbox" checked={!!sel?.has(f.field)} onChange={() => toggle(c, f.field)} />覆盖{FIELD_LABEL[f.field] ?? f.field}</label>
                  <div className="kbq-a-diff"><div><span className="muted">本站：</span>{String(f.local) || '（空）'}</div><div><span className="muted">上游：</span>{String(f.upstream) || '（空）'}</div></div>
                </div>)}
                {c.kind === 'create' && c.fields.length > 0 && <div className="xs muted">{c.fields.map((f) => `${FIELD_LABEL[f.field] ?? f.field}：${String(f.upstream)}`).join('；')}</div>}
              </div>
            })}
          </div>}
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= 模型广场排序 ======================= */
export function SquareOrderDialog({ api, demo, role, onClose }: { api: AdminApi; demo: boolean; role: number; onClose: () => void }) {
  const toast = useToast()
  const [saved, setSaved] = useState<SquareOrder | null>(null)
  const [draft, setDraft] = useState<SquareOrder | null>(null)
  const [usage, setUsage] = useState<ModelSquareUsage[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [add, setAdd] = useState('')
  const root = role === ROLE_SUPER_ADMIN
  useEffect(() => { api.getSquareOrder().then((o) => { setSaved(o); setDraft(o) }, (e) => setErr(errMsg(e))) }, [api])
  const days = draft?.days ?? 7
  useEffect(() => { setUsage(null); api.squareUsage(days).then(setUsage, (e) => setErr(errMsg(e))) }, [api, days])
  const o = draft
  const upd = (p: Partial<SquareOrder>) => o && setDraft({ ...o, ...p })
  const pinned = o && o.mode === 'mixed' ? o.models : []
  const ranked = (usage ?? []).filter((m) => !pinned.includes(m.model_name))
    .map((m) => ({ m, u: o?.metric === 'requests' ? m.requests : m.tokens })).sort((a, b) => b.u - a.u || a.m.model_name.localeCompare(b.m.model_name))
  const hasUsage = ranked.some((r) => r.u > 0)
  const move = (i: number, d: -1 | 1) => { if (!o) return; const n = [...o.models]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; upd({ models: n }) }
  const changed = !!o && !!saved && JSON.stringify(o) !== JSON.stringify(saved)
  const save = async () => {
    if (!o || !saved) return
    setBusy(true)
    try { await api.saveSquareOrder(o, saved); toast(`广场排序已保存${demo ? '（演示）' : ''}`); onClose() } catch (e) { toast(`保存失败：${errMsg(e)}`, 'err') } finally { setBusy(false) }
  }
  const cands = (usage ?? []).filter((m) => !o?.models.includes(m.model_name))
  return (
    <Dialog open onClose={onClose} title="模型广场排序"
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={!root || !changed || busy} onClick={save}>{busy ? '保存中…' : '保存'}</button></>}>
      <div className="stack">
        <p className="small text-2" style={{ margin: 0 }}>设置模型广场的默认「推荐」顺序，用户仍可自行切换其他排序。</p>
        {!root && <div className="alert alert-warn" role="status"><Icon name="info" /><div>排序保存在系统选项中，只有超级管理员可以修改。当前仅可查看。</div></div>}
        {err && <ErrorState message={err} />}
        {!o ? (!err && <Loading rows={3} />) : <fieldset disabled={!root} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <Seg label="排序方式" value={o.mode} onChange={(v) => upd({ mode: v })} options={[{ value: 'manual', label: '手动排序' }, { value: 'usage', label: '按用量' }, { value: 'mixed', label: '置顶 + 按用量' }]} />
          {o.mode !== 'manual' && <div className="row-wrap">
            <Seg label="排名依据" value={o.metric} onChange={(v) => upd({ metric: v })} options={[{ value: 'requests', label: '请求数' }, { value: 'tokens', label: 'Tokens' }]} />
            <select className="select" aria-label="统计周期" value={String(o.days)} onChange={(e) => upd({ days: Number(e.target.value) })}>
              <option value="1">最近 1 天</option><option value="7">最近 7 天</option><option value="30">最近 30 天</option></select>
          </div>}
          {o.mode !== 'usage' && <div className="stack-sm">
            <strong className="small">{o.mode === 'mixed' ? '置顶模型' : '模型顺序'}</strong>
            {o.models.length === 0 && <p className="small muted" style={{ margin: 0 }}>尚未添加模型。</p>}
            <ol className="stack-sm" style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>{o.models.map((n, i) => <li key={n} className="row kbq-a-tile">
              <span className="num muted" style={{ minWidth: 24 }}>{i + 1}</span><span className="mono small ellipsis" style={{ flex: 1 }}>{n}</span>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`上移 ${n}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`下移 ${n}`} disabled={i === o.models.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`移除 ${n}`} onClick={() => upd({ models: o.models.filter((x) => x !== n) })}>移除</button>
            </li>)}</ol>
            <div className="row"><select className="select" aria-label="添加模型" value={add} onChange={(e) => setAdd(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
              <option value="">{usage ? '选择要添加的模型' : '加载中…'}</option>{cands.map((m) => <option key={m.model_name} value={m.model_name}>{m.model_name}{m.vendor_name ? ` · ${m.vendor_name}` : ''}</option>)}</select>
              <button type="button" className="btn btn-sm" disabled={!add} onClick={() => { upd({ models: [...o.models, add] }); setAdd('') }}>添加</button></div>
            {o.mode === 'manual' && <p className="xs muted" style={{ margin: 0 }}>未列出的模型按名称排在后面。</p>}
          </div>}
          {o.mode !== 'manual' && <div className="stack-sm">
            <strong className="small">{o.mode === 'mixed' ? '其余模型（预览）' : '当前顺序（预览）'}</strong>
            {!usage ? <Loading rows={2} /> : !hasUsage ? <p className="small muted" style={{ margin: 0 }}>该周期内没有用量数据，模型按名称排序。</p>
              : <ol className="small" style={{ margin: 0, paddingLeft: 24 }} start={pinned.length + 1}>{ranked.slice(0, 10).map((r) => <li key={r.m.model_name}><span className="mono">{r.m.model_name}</span> <span className="muted num">{r.u.toLocaleString('zh-CN')}</span></li>)}</ol>}
            {hasUsage && ranked.length > 10 && <span className="xs muted">以及其他 {ranked.length - 10} 个模型</span>}
          </div>}
        </fieldset>}
      </div>
    </Dialog>
  )
}

/* ======================= 预填分组管理 ======================= */
const PREFILL_TYPES: { value: PrefillType; label: string; hint: string }[] = [
  { value: 'model', label: '模型', hint: '渠道编辑时一键填入的一组模型名' },
  { value: 'tag', label: '标签', hint: '模型元数据中常用的一组能力标签' },
  { value: 'endpoint', label: '端点', hint: '模型元数据中常用的端点配置' },
]
export function PrefillGroupManagement({ api, demo, onClose }: { api: AdminApi; demo: boolean; onClose: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [type, setType] = useState<'' | PrefillType>('')
  const [list, setList] = useState<PrefillGroup[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<PrefillGroup | 'new' | null>(null)
  const load = useCallback(async () => { setErr(null); try { setList(await api.listPrefillGroups(type || undefined)) } catch (e) { setErr(errMsg(e)) } }, [api, type])
  useEffect(() => { load() }, [load])
  const del = async (g: PrefillGroup) => {
    if (!await confirm({ title: '删除预填分组', body: `删除「${g.name}」后，使用它快速填充的入口将不再显示该分组。已填入的数据不受影响。`, danger: true, confirmText: '删除' })) return
    try { await api.deletePrefillGroup(g.id); toast(`已删除「${g.name}」${demo ? '（演示）' : ''}`); load() } catch (e) { toast(`删除失败：${errMsg(e)}`, 'err') }
  }
  return <>
    {/* 与原版一致：编辑时隐藏列表对话框，只显示表单抽屉 */}
    <Dialog open={!edit} onClose={onClose} title="预填分组管理" wide
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn btn-primary" onClick={() => setEdit('new')}><Icon name="plus" />新建分组</button></>}>
      <div className="stack">
        <p className="small text-2" style={{ margin: 0 }}>预填分组用于在渠道和模型编辑表单中一键填入常用的模型、标签或端点。</p>
        <select className="select" aria-label="按类型筛选" value={type} onChange={(e) => setType(e.target.value as typeof type)} style={{ maxWidth: 200 }}>
          <option value="">全部类型</option>{PREFILL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
        {err ? <ErrorState message={err} onRetry={load} /> : !list ? <Loading rows={3} /> : !list.length ? <Empty title="还没有预填分组"><button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}>新建分组</button></Empty>
          : <div className="table-wrap"><table className="tbl"><thead><tr><th>名称</th><th>类型</th><th>条目</th><th>描述</th><th><span className="sr-only">操作</span></th></tr></thead>
            <tbody>{list.map((g) => <tr key={g.id}>
              <td style={{ fontWeight: 500 }}>{g.name}</td>
              <td><span className="badge badge-outline">{PREFILL_TYPES.find((t) => t.value === g.type)?.label}</span></td>
              <td><span className="small" title={g.items.join('\n')}>{g.items.length} 项{g.items[0] && <span className="muted mono"> · {g.items[0]}{g.items.length > 1 ? ' 等' : ''}</span>}</span></td>
              <td className="small text-2">{g.description || '—'}</td>
              <td className="nowrap"><button className="btn btn-ghost btn-sm" onClick={() => setEdit(g)}>编辑</button><button className="btn btn-ghost btn-sm danger-text" onClick={() => del(g)}>删除</button></td>
            </tr>)}</tbody></table></div>}
      </div>
    </Dialog>
    {edit && <PrefillGroupDrawer api={api} demo={demo} value={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
  </>
}

function PrefillGroupDrawer({ api, demo, value, onClose, onSaved }: { api: AdminApi; demo: boolean; value: PrefillGroup | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ name: value?.name ?? '', type: value?.type ?? 'model' as PrefillType, items: (value?.items ?? []).join('\n'), description: value?.description ?? '' })
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const items = [...new Set(f.items.split(/[\n,]/).map((x) => x.trim()).filter(Boolean))]
  const submit = async () => {
    const er: Record<string, string> = {}
    if (!f.name.trim()) er.name = '请填写分组名称'
    else if (f.name.trim().length > 64) er.name = '名称最多 64 个字符'
    if (!items.length) er.items = '至少填写一个条目'
    if (f.type === 'endpoint') { for (const it of items) { if (!/^[\w./:{}-]+$/.test(it)) { er.items = `端点「${it}」包含不支持的字符`; break } } }
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true)
    try { await api.savePrefillGroup({ id: value?.id, name: f.name.trim(), type: f.type, items, description: f.description.trim() }); toast(`${value ? '已保存' : '已创建'}「${f.name.trim()}」${demo ? '（演示）' : ''}`); onSaved() }
    catch (err) { setE({ _submit: errMsg(err) }) } finally { setBusy(false) }
  }
  return (
    <Drawer open onClose={onClose} title={value ? `编辑预填分组 · ${value.name}` : '新建预填分组'}
      footer={<><button className="btn" onClick={onClose}>返回列表</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : '保存'}</button></>}>
      <form className="stack" onSubmit={(x) => { x.preventDefault(); submit() }}>
        {e._submit && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>保存失败：{e._submit}</div></div>}
        <Field label="名称" htmlFor="pg-name" error={e.name} required><input id="pg-name" className="input" value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} aria-invalid={!!e.name} data-autofocus /></Field>
        <div className="field"><span className="label">类型</span>
          <Seg label="分组类型" value={f.type} onChange={(v) => setF({ ...f, type: v })} options={PREFILL_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
          <div className="hint">{PREFILL_TYPES.find((t) => t.value === f.type)?.hint}</div></div>
        <Field label={`条目（${items.length}）`} htmlFor="pg-items" error={e.items} hint="每行一个，或用逗号分隔；重复项自动去除。" required>
          <textarea id="pg-items" className="textarea mono" rows={8} value={f.items} onChange={(x) => setF({ ...f, items: x.target.value })} aria-invalid={!!e.items} /></Field>
        <Field label="描述" htmlFor="pg-desc"><textarea id="pg-desc" className="textarea" rows={2} value={f.description} onChange={(x) => setF({ ...f, description: x.target.value })} /></Field>
      </form>
    </Drawer>
  )
}

/* ======================= 价格同步 ======================= */
export function PriceSyncDialog({ role, onClose }: { role: number; onClose: () => void }) {
  const root = role === ROLE_SUPER_ADMIN
  return (
    <Dialog open onClose={onClose} title="同步模型价格" footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="stack small">
        <p style={{ margin: 0 }}>价格同步会拉取所选上游的模型倍率与价格，与本站逐项对比后选择来源，写入「模型定价」系统设置（/api/ratio_sync/*）。</p>
        <p style={{ margin: 0 }}>该流程与系统设置共用同一份价格草稿和保存逻辑，为避免两处编辑互相覆盖，统一在系统设置的「上游同步」页签中完成。</p>
        {root ? <div><Link className="btn btn-primary btn-sm" to="/system-settings/billing/model-pricing" onClick={onClose}>前往模型定价 · 上游同步</Link></div>
          : <div className="alert alert-warn" role="status"><Icon name="info" /><div>模型定价属于系统设置，只有超级管理员可以修改。</div></div>}
      </div>
    </Dialog>
  )
}
