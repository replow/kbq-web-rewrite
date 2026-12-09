/**
 * /channels — 渠道管理（role≥10，路由层已守卫）。
 * 数据唯一来源：useAdmin().api（AdminApi）。演示模式零网络，写操作结果标注「演示」，测试/余额标注「模拟」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryState, useTitle, useUnsavedGuard } from '../../../hooks'
import { dt, fmtQuota, relTime } from '../../../lib/format'
import {
  CopyButton, DataTable, DemoNote, Dialog, Drawer, Empty, ErrorState, Field, Loading, PageHead, Pager, RowMenu, Seg, Switch,
  useConfirm, useToast, type Col,
} from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { AdminApi, ChannelQuery } from '../api'
import type { Channel, ChannelDraft, ChannelStatus, ChannelTestResult, PluginLoginInput, PluginLoginStep, ProviderType } from '../types'
import {
  BalanceDialog, ChannelCards, CodexUsageDialog, InferenceStatusDialog, isCancelled, MultiKeyDialog, OllamaDialog, UpstreamUpdateDialog,
  TYPE_ADV_CUSTOM, TYPE_CODEX, TYPE_OLLAMA, TYPE_SGLANG, TYPE_VLLM,
} from './channels-ops'
import {
  AdvancedCustomEditor, headerPassthroughState, mergeMapping, missingMappedModels, MissingModelsDialog, ModelMappingBatchDialog,
  newRiskyRedirects, PassthroughWarningDialog, setHeaderPassthrough, StatusCodeRiskDialog, validateAdvancedCustom, type PassthroughKind,
} from './channels-form'
import '../admin-ops.css'

type OpsKind = 'balance' | 'multikey' | 'codex' | 'ollama' | 'upstream' | 'inference'

/* ---------------- 常量与小工具 ---------------- */
type SortKey = NonNullable<ChannelQuery['sort']>
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'priority', label: '优先级' }, { value: 'id', label: 'ID' },
  { value: 'response_time', label: '响应时间' }, { value: 'balance', label: '余额' },
]
const STATUS: Record<ChannelStatus, [string, string]> = { 1: ['启用', 'badge-ok'], 2: ['手动禁用', 'badge-danger'], 3: ['自动禁用', 'badge-warn'] }
const CATEGORY: { value: 'all' | ProviderType['category']; label: string }[] = [
  { value: 'all', label: '全部' }, { value: 'builtin', label: '内置' }, { value: 'plugin', label: '插件' },
  { value: 'gateway', label: '网关' }, { value: 'custom', label: '自定义' },
]

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
const splitList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const uniq = (a: string[]) => [...new Set(a)]

/** 通用异步加载：竞态保护 + loading/error + 可替换数据 */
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

/** JSON 文本校验：空串合法；否则必须是对象 */
function jsonErr(s: string, valueKind?: 'string'): string | undefined {
  if (!s.trim()) return undefined
  try {
    const v = JSON.parse(s)
    if (!v || typeof v !== 'object' || Array.isArray(v)) return '必须是 JSON 对象，例如 {"a":"b"}'
    if (valueKind === 'string' && Object.values(v).some((x) => typeof x !== 'string')) return '所有值都必须是字符串'
    return undefined
  } catch { return 'JSON 格式错误' }
}

/* ---------------- 页面 ---------------- */
export default function Channels() {
  useTitle('渠道管理')
  const { api, mode } = useAdmin()
  const demo = mode === 'demo'
  const tagDemo = demo ? '（演示）' : ''
  const q = useQueryState()
  const toast = useToast()
  const confirm = useConfirm()

  const page = Math.max(1, Number(q.get('p', '1')) || 1)
  const size = Number(q.get('size', '20')) || 20
  const kw = q.get('q'), status = q.get('status'), type = q.get('type'), group = q.get('group'), tag = q.get('tag'), model = q.get('model')
  const sortRaw = q.get('sort', 'priority')
  const sort: SortKey = SORTS.some((s) => s.value === sortRaw) ? (sortRaw as SortKey) : 'priority'
  const filtered = !!(kw || status || type || group || tag || model)

  const providers = useMemo(() => api.providers(), [api])
  const provById = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers])
  const groups = useLoad(() => api.groups(), [api])
  const list = useLoad(
    () => api.listChannels({ page, pageSize: size, keyword: kw || undefined, status: status || undefined, type: type || undefined, group: group || undefined, tag: tag || undefined, model: model || undefined, sort }),
    [api, page, size, kw, status, type, group, tag, model, sort],
  )
  const rows = list.data?.items ?? []
  const knownTags = useMemo(() => uniq(rows.map((r) => r.tag).filter(Boolean)).sort(), [rows])

  const [sel, setSel] = useState<Set<number>>(new Set())
  const [edit, setEdit] = useState<Channel | 'new' | null>(null)
  const [testing, setTesting] = useState<Channel | null>(null)
  const [results, setResults] = useState<Record<number, ChannelTestResult>>({})
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set())
  const [tagFor, setTagFor] = useState<number[] | null>(null)
  const [pluginFor, setPluginFor] = useState<Channel | null>(null)
  const [batchTest, setBatchTest] = useState<{ done: number; total: number } | null>(null)
  const [ops, setOps] = useState<{ kind: OpsKind; c: Channel } | null>(null)
  const [allBusy, setAllBusy] = useState<'' | 'balance' | 'detect' | 'apply'>('')
  const [balTask, setBalTask] = useState<string | null>(null)
  const view = q.get('view') === 'card' ? 'card' : 'table'
  const [draft, setDraft] = useState({ q: kw, model })
  useEffect(() => { setDraft({ q: kw, model }) }, [kw, model])
  useEffect(() => { setSel(new Set()) }, [page, size, kw, status, type, group, tag, model, sort])

  const markBusy = (id: number, on: boolean) => setBusyIds((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n })
  const patchRow = (id: number, patch: Partial<Channel>) =>
    list.setData((d) => (d ? { ...d, items: d.items.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : d))

  /** 执行一个写操作：成功 toast（演示态带标注）并刷新；失败给出服务端原因 */
  const run = async (what: string, fn: () => Promise<unknown>, okMsg: string) => {
    try { await fn(); toast(okMsg + tagDemo); list.reload(); return true }
    catch (e) { toast(`${what}失败：${errMsg(e)}`, 'err'); return false }
  }

  const setStatus = (ids: number[], enabled: boolean) =>
    run(enabled ? '启用' : '禁用', () => api.setChannelStatus(ids, enabled), `已${enabled ? '启用' : '禁用'} ${ids.length} 个渠道`).then((ok) => ok && setSel(new Set()))

  const del = async (c: Channel) => {
    if (await confirm({ title: '删除渠道', body: <>删除「{c.name}」（#{c.id}）后，路由到该渠道的请求将改由其他渠道承接；该操作不可恢复。</>, danger: true, confirmText: '删除' }))
      run('删除', () => api.deleteChannels([c.id]), '已删除')
  }
  const bulkDel = async () => {
    const ids = [...sel]
    if (await confirm({ title: `删除 ${ids.length} 个渠道`, body: '所选渠道将被永久删除，且不可恢复。', danger: true, confirmText: '全部删除', typeToConfirm: ids.length >= 3 ? '确认删除' : undefined }))
      if (await run('批量删除', () => api.deleteChannels(ids), `已删除 ${ids.length} 个渠道`)) setSel(new Set())
  }
  const copy = async (c: Channel) => {
    try {
      const n = await api.copyChannel(c.id)
      toast(`已复制为 #${n.id}「${n.name}」${n.status !== 1 ? '，当前为禁用状态，检查后再启用' : ''}${tagDemo}`)
      list.reload()
    } catch (e) { toast(`复制失败：${errMsg(e)}`, 'err') }
  }

  const test = async (c: Channel, m?: string) => {
    markBusy(c.id, true)
    try {
      const r = await api.testChannel(c.id, m)
      setResults((s) => ({ ...s, [c.id]: r }))
      if (r.ok) patchRow(c.id, { response_time: r.time_ms, test_time: Math.floor(Date.now() / 1000) })
      return r
    } catch (e) {
      const r: ChannelTestResult = { ok: false, time_ms: 0, message: errMsg(e), simulated: demo }
      setResults((s) => ({ ...s, [c.id]: r }))
      return r
    } finally { markBusy(c.id, false) }
  }
  const runBatchTest = async () => {
    const targets = rows.filter((r) => sel.has(r.id))
    let ok = 0, sim = 0
    setBatchTest({ done: 0, total: targets.length })
    for (const [i, c] of targets.entries()) {
      const r = await test(c)
      if (r.ok) ok++
      else if (r.simulated) sim++
      setBatchTest({ done: i + 1, total: targets.length })
    }
    setBatchTest(null)
    if (sim === targets.length) toast(`演示模式未连接上游，${sim} 个渠道均未实际测试`, 'warn')
    else toast(`批量测试完成：${ok}/${targets.length} 通过`, ok === targets.length ? 'ok' : 'warn')
  }
  const balance = async (c: Channel) => {
    markBusy(c.id, true)
    try {
      const r = await api.updateChannelBalance(c.id)
      if (r.simulated) {
        toast(`演示模式不查询真实上游：「${c.name}」余额仍显示为 $${r.balance.toFixed(2)}（模拟）`, 'warn')
      } else {
        patchRow(c.id, { balance: r.balance, balance_updated_time: Math.floor(Date.now() / 1000) })
        toast(`「${c.name}」余额已更新：$${r.balance.toFixed(2)}`)
      }
    } catch (e) { toast(`余额更新失败：${errMsg(e)}`, 'err') }
    finally { markBusy(c.id, false) }
  }
  const setPriority = (c: Channel, priority: number) =>
    run('调整优先级', () => api.setChannelPriority(c.id, priority), `「${c.name}」优先级已设为 ${priority}`)
  /** 相对相邻行移动（原版拖拽语义：PriorityMove + revision） */
  const movePriority = (c: Channel, dir: -1 | 1) => {
    const i = rows.findIndex((r) => r.id === c.id)
    const t = rows[i + dir]
    if (!t) return
    run('调整顺序', async () => {
      const o = await api.getChannelPriorityOrder()
      await api.moveChannelPriority({ revision: o.revision, id: c.id, target_id: t.id, position: dir < 0 ? 'before' : 'after' })
    }, `「${c.name}」已移到「${t.name}」${dir < 0 ? '之前' : '之后'}`)
  }

  const isPlugin = (c: Channel) => !!c.plugin_key || provById.get(c.type)?.category === 'plugin'

  /** 更新全部余额：后端排队系统任务，轮询 /update_balance/task/:id 直到结束 */
  const updateAllBalances = async () => {
    if (!await confirm({ title: '更新全部渠道余额', body: '将为所有启用渠道请求上游余额接口，任务在后台执行，可能持续数分钟。', confirmText: '开始更新' })) return
    setAllBusy('balance')
    try {
      const r = await api.updateAllChannelBalances()
      if (r.simulated) { toast(r.message ?? '演示模式未创建任务', 'warn'); return }
      if (!r.task_id) { toast(r.message ?? '已提交更新'); list.reload(); return }
      toast(r.started ? '已开始更新全部余额' : '已有余额更新任务在运行，正在跟踪其进度')
      setBalTask(r.task_id)
      for (let i = 0; i < 120; i++) {
        await new Promise((res) => setTimeout(res, 2500))
        const t = await api.balanceTask(r.task_id)
        setBalTask(`${t.processed ?? 0}/${t.total ?? '?'}`)
        if (t.status === 'succeeded') { toast('全部余额已更新'); break }
        if (t.status === 'failed') { toast(`余额更新任务失败：${t.error ?? '未知原因'}`, 'err'); break }
      }
      list.reload()
    } catch (e) { toast(`更新全部余额失败：${errMsg(e)}`, 'err') }
    finally { setAllBusy(''); setBalTask(null) }
  }
  const detectAll = async () => {
    setAllBusy('detect')
    try { const m = await api.detectAllUpstreamUpdates(); toast(m || '已启动上游模型检测任务，可在系统信息中查看进度，完成后刷新查看待处理更新') }
    catch (e) { toast(`批量检测失败：${errMsg(e)}`, 'err') } finally { setAllBusy('') }
  }
  const applyAll = async () => {
    if (!await confirm({ title: '应用全部上游模型更新', body: '将把所有渠道已检测到的上游新增与移除一次性写入渠道模型列表。移除的模型将不再路由到对应渠道。', danger: true, confirmText: '全部应用' })) return
    setAllBusy('apply')
    try { const r = await api.applyAllUpstreamUpdates(); toast(`已处理 ${r.processed_channels} 个渠道：新增 ${r.added_models}、移除 ${r.removed_models}、失败 ${r.failed_channel_ids.length}`, r.failed_channel_ids.length ? 'warn' : 'ok'); list.reload() }
    catch (e) { toast(`批量应用失败：${errMsg(e)}`, 'err') } finally { setAllBusy('') }
  }
  const opsItems = (c: Channel) => [
    { label: '余额…', onClick: () => setOps({ kind: 'balance', c }) },
    ...(c.key_count > 1 ? [{ label: '多 Key 管理', onClick: () => setOps({ kind: 'multikey', c }) }] : []),
    ...(c.type === TYPE_CODEX ? [{ label: 'Codex 用量', onClick: () => setOps({ kind: 'codex', c }) }] : []),
    ...(c.type === TYPE_OLLAMA ? [{ label: 'Ollama 模型', onClick: () => setOps({ kind: 'ollama', c }) }] : []),
    ...(c.type === TYPE_VLLM || c.type === TYPE_SGLANG ? [{ label: '推理状态', onClick: () => setOps({ kind: 'inference', c }) }] : []),
    { label: '检测上游模型更新', onClick: () => setOps({ kind: 'upstream', c }) },
  ]

  const rowActions = (c: Channel) => <>
    <button className="btn btn-ghost btn-sm" disabled={busyIds.has(c.id)} onClick={() => setTesting(c)}>测试</button>
    <button className="btn btn-ghost btn-sm" onClick={() => setEdit(c)}>编辑</button>
    <RowMenu label={`${c.name} 更多操作`} items={[
      c.status === 1 ? { label: '禁用', onClick: () => setStatus([c.id], false) } : { label: '启用', onClick: () => setStatus([c.id], true) },
      { label: '快速更新余额', onClick: () => balance(c), disabled: busyIds.has(c.id) },
      ...opsItems(c),
      ...(sort === 'priority' && view === 'table' ? [
        { label: '移到上一行之前', onClick: () => movePriority(c, -1), disabled: rows[0]?.id === c.id },
        { label: '移到下一行之后', onClick: () => movePriority(c, 1), disabled: rows[rows.length - 1]?.id === c.id },
      ] : []),
      { label: '设置标签', onClick: () => setTagFor([c.id]) },
      { label: '复制渠道', onClick: () => copy(c) },
      ...(isPlugin(c) ? [{ label: '插件登录', onClick: () => setPluginFor(c) }] : []),
      'sep', { label: '删除', danger: true, onClick: () => del(c) },
    ]} />
  </>

  const cols: Col<Channel>[] = [
    { key: 'id', title: 'ID', render: (c) => <span className="num muted">#{c.id}</span>, mobile: false },
    {
      key: 'name', title: '名称', mobile: 'title', render: (c) => (
        <span className="stack-sm" style={{ gap: 2 }}>
          <span style={{ fontWeight: 500 }}>{c.name}</span>
          {c.remark && <span className="xs muted ellipsis" title={c.remark}>{c.remark}</span>}
        </span>),
    },
    { key: 'type', title: '类型', render: (c) => <span className="badge badge-outline">{provById.get(c.type)?.name ?? `类型 ${c.type}`}</span> },
    { key: 'status', title: '状态', render: (c) => { const [l, cls] = STATUS[c.status] ?? ['未知', '']; return <span className={`badge ${cls}`}><span className="dot" />{l}</span> } },
    { key: 'group', title: '分组', render: (c) => <span className="kbq-a-chips">{splitList(c.group).map((g) => <span key={g} className="badge">{g}</span>)}</span> },
    { key: 'tag', title: '标签', render: (c) => c.tag ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => q.set({ tag: c.tag })} title="按此标签筛选">{c.tag}</button> : <span className="muted">—</span> },
    { key: 'models', title: '模型', mobile: false, render: (c) => { const m = splitList(c.models); return <span className="small" title={m.join('\n')}>{m.length} 个{m[0] && <span className="muted"> · <span className="mono">{m[0]}</span>{m.length > 1 ? ' 等' : ''}</span>}</span> } },
    { key: 'priority', title: '优先级', render: (c) => <PriorityInput value={c.priority} label={`${c.name} 优先级`} onCommit={(v) => setPriority(c, v)} /> },
    { key: 'weight', title: '权重', render: (c) => <span className="num">{c.weight}</span> },
    { key: 'rt', title: '响应', render: (c) => <ResponseCell c={c} r={results[c.id]} busy={busyIds.has(c.id)} /> },
    {
      key: 'balance', title: '余额 / 已用', render: (c) => (
        <span className="num nowrap" title={c.balance_updated_time ? `余额更新于 ${dt(c.balance_updated_time)}` : '尚未查询余额'}>
          ${c.balance.toFixed(2)} <span className="muted">/ {fmtQuota(c.used_quota)}</span>
        </span>),
    },
  ]

  return (
    <>
      <PageHead title="渠道管理" desc="配置上游供应商、密钥、模型与路由优先级。同一模型按优先级从高到低选择渠道，同优先级按权重分配。"
        actions={<>
          <button className="btn btn-ghost" onClick={list.reload} aria-label="刷新列表"><Icon name="refresh" /></button>
          <RowMenu label="批量运维" items={[
            { label: balTask ? `更新全部余额中（${balTask}）` : '更新全部余额', onClick: updateAllBalances, disabled: !!allBusy },
            { label: '检测全部上游模型更新', onClick: detectAll, disabled: !!allBusy },
            { label: '应用全部上游模型更新', onClick: applyAll, disabled: !!allBusy, danger: true },
          ]} />
          <button className="btn btn-primary" onClick={() => setEdit('new')}><Icon name="plus" />新建渠道</button>
        </>} />
      {demo && <DemoNote>演示模式：渠道数据保存在本浏览器（localStorage），不会写入任何后端；连通性测试与余额查询为<strong>模拟结果</strong>，不会请求真实上游。</DemoNote>}
      <div className="card" style={{ marginTop: demo ? 16 : 0 }}>
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); q.set({ q: draft.q.trim(), model: draft.model.trim() }) }}>
          <input className="input" type="search" placeholder="名称 / ID / 地址 / 备注" aria-label="搜索渠道" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
          <input className="input" type="search" placeholder="模型名" aria-label="按模型筛选" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
          <select className="select" aria-label="类型筛选" value={type} onChange={(e) => q.set({ type: e.target.value })}>
            <option value="">全部类型</option>
            {CATEGORY.slice(1).map((cat) => <optgroup key={cat.value} label={cat.label}>{providers.filter((p) => p.category === cat.value).map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}</optgroup>)}
          </select>
          <select className="select" aria-label="状态筛选" value={status} onChange={(e) => q.set({ status: e.target.value })}>
            <option value="">全部状态</option><option value="1">启用</option><option value="2">手动禁用</option><option value="3">自动禁用</option>
          </select>
          <select className="select" aria-label="分组筛选" value={group} onChange={(e) => q.set({ group: e.target.value })}>
            <option value="">全部分组</option>{(groups.data ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <select className="select" aria-label="标签筛选" value={tag} onChange={(e) => q.set({ tag: e.target.value })}>
            <option value="">全部标签</option>{uniq([...knownTags, ...(tag ? [tag] : [])]).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="select" aria-label="排序" value={sort} onChange={(e) => q.set({ sort: e.target.value === 'priority' ? '' : e.target.value })}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>按{s.label}排序</option>)}
          </select>
          <button className="btn btn-sm btn-primary" type="submit">查询</button>
          {filtered && <button className="btn btn-sm" type="button" onClick={() => q.set({ q: '', model: '', type: '', status: '', group: '', tag: '' })}>重置</button>}
          <span className="spacer" />
          <Seg label="视图" value={view} onChange={(v) => q.set({ view: v === 'card' ? 'card' : '' }, false)} options={[{ value: 'table', label: '表格' }, { value: 'card', label: '卡片' }]} />
        </form>
        {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">
          已选 {sel.size} 项<span className="spacer" />
          <button className="btn btn-sm" onClick={() => setStatus([...sel], true)}>启用</button>
          <button className="btn btn-sm" onClick={() => setStatus([...sel], false)}>禁用</button>
          <button className="btn btn-sm" onClick={() => setTagFor([...sel])}>设置标签</button>
          <button className="btn btn-sm" disabled={!!batchTest} onClick={runBatchTest}>{batchTest ? `测试中 ${batchTest.done}/${batchTest.total}` : '批量测试'}</button>
          <button className="btn btn-sm btn-danger" onClick={bulkDel}>删除</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>取消</button>
        </div>}
        {view === 'card' ? (list.loading && !rows.length ? <Loading rows={4} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} />
          : !rows.length ? <Empty title={filtered ? '没有符合条件的渠道' : '还没有渠道'} />
          : <ChannelCards rows={rows} provById={provById} sel={sel} onSel={setSel} onTag={(t) => q.set({ tag: t })} renderActions={(c) => rowActions(c)} />)
        : <DataTable label="渠道列表" rows={rows} cols={cols} loading={list.loading} error={list.error} onRetry={list.reload}
          selectable selected={sel} onSelect={setSel}
          sort={{ key: sort === 'response_time' ? 'rt' : sort === 'balance' ? 'balance' : sort, dir: sort === 'response_time' ? 'asc' : 'desc' }}
          onSort={(k) => q.set({ sort: k === 'rt' ? 'response_time' : k === 'priority' ? '' : k })}
          empty={<Empty title={filtered ? '没有符合条件的渠道' : '还没有渠道'}>
            {filtered ? <button className="btn btn-sm" onClick={() => q.set({ q: '', model: '', type: '', status: '', group: '', tag: '' })}>清除筛选</button>
              : <><p>添加第一个上游渠道后，用户即可通过令牌调用对应模型。</p><button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}>新建渠道</button></>}
          </Empty>}
          actions={rowActions} />}
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>

      {edit && <ChannelDrawer api={api} demo={demo} value={edit === 'new' ? null : edit} providers={providers} groups={groups.data ?? []}
        onClose={() => setEdit(null)} onSaved={(c, isNew) => { setEdit(null); toast(`${isNew ? '已创建' : '已保存'}「${c.name}」${tagDemo}`); list.reload() }} />}
      {testing && <TestDialog c={testing} demo={demo} result={results[testing.id]} busy={busyIds.has(testing.id)} onTest={(m) => test(testing, m)} onClose={() => setTesting(null)} />}
      {tagFor && <TagDialog count={tagFor.length} knownTags={knownTags}
        initial={tagFor.length === 1 ? rows.find((r) => r.id === tagFor[0])?.tag ?? '' : ''}
        onClose={() => setTagFor(null)}
        onSubmit={async (t) => { const ids = tagFor; if (await run('设置标签', () => api.setChannelTag(ids, t), t ? `已为 ${ids.length} 个渠道设置标签「${t}」` : `已清除 ${ids.length} 个渠道的标签`)) { setTagFor(null); setSel(new Set()) } }} />}
      {pluginFor && <PluginLoginDialog api={api} demo={demo} c={pluginFor} onClose={() => setPluginFor(null)} />}
      {ops?.kind === 'balance' && <BalanceDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)}
        onUpdated={(b) => patchRow(ops.c.id, { balance: b, balance_updated_time: Math.floor(Date.now() / 1000) })} onCodex={() => setOps({ kind: 'codex', c: ops.c })} />}
      {ops?.kind === 'multikey' && <MultiKeyDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)} onChanged={list.reload} />}
      {ops?.kind === 'codex' && <CodexUsageDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)} />}
      {ops?.kind === 'ollama' && <OllamaDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)} onChanged={list.reload} />}
      {ops?.kind === 'upstream' && <UpstreamUpdateDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)} onChanged={list.reload} />}
      {ops?.kind === 'inference' && <InferenceStatusDialog api={api} demo={demo} c={ops.c} onClose={() => setOps(null)} />}
    </>
  )
}

/* ---------------- 单元格 ---------------- */
function PriorityInput({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value))
  useEffect(() => { setV(String(value)) }, [value])
  const commit = () => {
    const n = Number(v)
    if (!Number.isInteger(n)) { setV(String(value)); return }
    if (n !== value) onCommit(n)
  }
  return <input className="input kbq-a-prio num" type="number" step={1} aria-label={label} value={v}
    onChange={(e) => setV(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } if (e.key === 'Escape') setV(String(value)) }} />
}

function ResponseCell({ c, r, busy }: { c: Channel; r?: ChannelTestResult; busy: boolean }) {
  if (busy) return <span className="small muted" aria-live="polite">测试中…</span>
  if (r && !r.ok && r.simulated) return <span className="badge" title={r.message}>演示未测试</span>
  if (r && !r.ok) return <span className="badge badge-danger" title={r.message}>失败</span>
  if (!c.test_time && !r) return <span className="muted small">未测试</span>
  const ms = r?.time_ms ?? c.response_time
  const cls = ms > 3000 ? 'danger-text' : ms > 1000 ? '' : 'ok-text'
  return <span className="num nowrap" title={c.test_time ? `测试于 ${dt(c.test_time)}` : undefined}>
    <span className={cls}>{(ms / 1000).toFixed(2)}s</span>
    {r?.simulated && <span className="badge" style={{ marginLeft: 4 }}>模拟</span>}
    {!r && c.test_time > 0 && <span className="xs muted"> · {relTime(c.test_time)}</span>}
  </span>
}

/* ---------------- 测试连通性 ---------------- */
function TestDialog({ c, demo, result, busy, onTest, onClose }: {
  c: Channel; demo: boolean; result?: ChannelTestResult; busy: boolean; onTest: (model?: string) => Promise<ChannelTestResult>; onClose: () => void
}) {
  const models = splitList(c.models)
  const [m, setM] = useState(c.test_model || models[0] || '')
  const [shown, setShown] = useState<ChannelTestResult | undefined>(undefined)
  const r = shown ?? result
  const state = !r ? '' : r.ok ? 'ok' : r.simulated ? '' : 'fail'
  return (
    <Dialog open onClose={onClose} title={`测试渠道 · ${c.name}`}
      footer={<><button className="btn" onClick={onClose}>关闭</button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => setShown(await onTest(m || undefined))}>{busy ? '测试中…' : '开始测试'}</button></>}>
      <div className="stack">
        {demo && <DemoNote>演示模式不连接任何上游，测试结果为模拟，不代表真实连通性。</DemoNote>}
        <Field label="测试模型" htmlFor="ct-model" hint="留空使用渠道的默认测试模型。">
          <select id="ct-model" className="select" value={m} onChange={(e) => setM(e.target.value)}>
            <option value="">默认（{c.test_model || models[0] || '未设置'}）</option>
            {models.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        <div aria-live="polite">
          {busy && <p className="small muted">正在发送测试请求…</p>}
          {!busy && r && <div className={`kbq-a-result ${state}`}>
            <div className="row">
              <strong>{r.ok ? '连通成功' : r.simulated ? '演示未测试' : '测试失败'}</strong>
              {r.simulated && <span className="badge">simulated · 模拟</span>}
              <span className="spacer" />
              {r.ok && <span className="num">{(r.time_ms / 1000).toFixed(2)}s</span>}
            </div>
            {r.message && <p className={`small ${r.ok || r.simulated ? 'text-2' : 'danger-text'}`} style={{ margin: '6px 0 0', wordBreak: 'break-word' }}>{r.message}</p>}
          </div>}
        </div>
      </div>
    </Dialog>
  )
}

/* ---------------- 标签 ---------------- */
function TagDialog({ count, knownTags, initial, onClose, onSubmit }: { count: number; knownTags: string[]; initial: string; onClose: () => void; onSubmit: (tag: string) => Promise<void> }) {
  const [t, setT] = useState(initial)
  const [busy, setBusy] = useState(false)
  const err = t.length > 64 ? '标签最多 64 个字符' : /,/.test(t) ? '标签不能包含逗号' : undefined
  const submit = async () => { if (err) return; setBusy(true); await onSubmit(t.trim()); setBusy(false) }
  return (
    <Dialog open onClose={onClose} title={`设置标签（${count} 个渠道）`}
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy || !!err} onClick={submit}>{busy ? '保存中…' : t.trim() ? '保存' : '清除标签'}</button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label="标签" htmlFor="ch-tag" error={err} hint="同标签的渠道可一起筛选与管理；留空则清除标签。">
          <input id="ch-tag" className="input" list="ch-tag-list" value={t} onChange={(e) => setT(e.target.value)} aria-invalid={!!err} data-autofocus />
        </Field>
        <datalist id="ch-tag-list">{knownTags.map((x) => <option key={x} value={x} />)}</datalist>
      </form>
    </Dialog>
  )
}

/* ---------------- 插件登录 ---------------- */
function PluginLoginDialog({ api, demo, c, onClose }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void }) {
  const [flow, setFlow] = useState<string | null>(null)
  const [step, setStep] = useState<PluginLoginStep | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [paste, setPaste] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'add' | 'relogin'>('add')
  const isUrl = (u?: string) => !!u && /^https?:\/\//i.test(u)
  const label = (v: unknown, d: string) => typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as Record<string, string>)['zh-CN'] ?? (v as Record<string, string>).zh ?? (v as Record<string, string>).en ?? d) : d

  const start = async () => {
    setBusy(true); setErr(null); setStep(null)
    try {
      const r = await api.startPluginLogin(c.id, mode === 'add' ? { add: (c.key_count ?? 0) > 0 } : { keyIndex: 0 })
      setFlow(r.flow); setStep(r.step)
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const cont = async (input: PluginLoginInput) => {
    if (!flow) return
    setBusy(true); setErr(null)
    try { setStep(await api.continuePluginLogin(c.id, flow, input)) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }

  const s = step
  return (
    <Dialog open onClose={onClose} title={`插件登录 · ${c.name}`} wide
      footer={<><button className="btn" onClick={onClose}>{s?.type === 'done' ? '完成' : '关闭'}</button>
        {(!s || s.type === 'done') && <button className="btn btn-primary" disabled={busy} onClick={start}>{busy ? '请求中…' : s ? '再登录一个账号' : '开始登录'}</button>}</>}>
      <div className="stack" aria-live="polite">
        <p className="text-2 small" style={{ margin: 0 }}>插件渠道（{c.plugin_key || '插件'}）通过供应商账号登录获取凭据。根据插件不同，可能需要跳转授权、粘贴回调地址、输入设备码或填写表单。</p>
        {demo && <DemoNote>演示模式不连接上游，也不会跳转到第三方授权页。</DemoNote>}
        {!s && (c.key_count ?? 0) > 0 && <Seg label="登录方式" value={mode} onChange={setMode} options={[{ value: 'add', label: '新增一个账号' }, { value: 'relogin', label: '重新登录第 1 个凭据' }]} />}
        {err && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>{err}</div></div>}

        {s?.type === 'redirect' && (isUrl(s.url)
          ? <div className="stack-sm"><p className="small" style={{ margin: 0 }}>请在新窗口完成授权，授权后供应商会跳转到 <code className="inline-code">/oauth/plugin/:key/callback</code> 由回调页写入凭据。</p>
            <div className="row"><a className="btn btn-primary btn-sm" href={s.url} target="_blank" rel="noopener noreferrer">前往授权页</a><CopyButton text={s.url} label="复制地址" /></div></div>
          : <p className="danger-text small">服务端返回的授权地址无效，无法继续。</p>)}

        {s?.type === 'paste' && <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (paste.trim()) cont({ callback_url: paste.trim() }) }}>
          {isUrl(s.url) && <div className="row"><a className="btn btn-sm" href={s.url} target="_blank" rel="noopener noreferrer">打开登录页</a><CopyButton text={s.url} label="复制地址" /></div>}
          <Field label="回调地址" htmlFor="pl-paste" hint={label(s.hint, '登录完成后，把浏览器地址栏中的完整地址粘贴到这里。')}>
            <input id="pl-paste" className="input mono" value={paste} onChange={(e) => setPaste(e.target.value)} autoComplete="off" />
          </Field>
          <div><button className="btn btn-primary btn-sm" type="submit" disabled={busy || !paste.trim()}>提交</button></div>
        </form>}

        {(s?.type === 'device' || s?.type === 'pending') && <div className="stack-sm">
          {s.type === 'device' && <>
            <p className="small" style={{ margin: 0 }}>在供应商页面输入以下设备码完成授权：</p>
            <div className="row"><code className="inline-code" style={{ fontSize: 'var(--fs-xl)' }}>{s.user_code}</code><CopyButton text={s.user_code} label="复制设备码" /></div>
            {isUrl(s.verification_uri_complete ?? s.verification_uri) && <a className="btn btn-sm" href={s.verification_uri_complete ?? s.verification_uri} target="_blank" rel="noopener noreferrer">打开验证页</a>}
          </>}
          {s.type === 'pending' && <p className="small muted" style={{ margin: 0 }}>供应商尚未确认登录。</p>}
          <div><button className="btn btn-primary btn-sm" disabled={busy} onClick={() => cont({ poll: true })}>{busy ? '检查中…' : '我已完成授权，检查状态'}</button></div>
        </div>}

        {s?.type === 'fields' && <form className="stack-sm" onSubmit={(e) => {
          e.preventDefault()
          const miss = s.fields.find((f) => f.required && !fields[f.name]?.trim())
          if (miss) { setErr(`请填写「${label(miss.label, miss.name)}」`); return }
          cont({ fields })
        }}>
          {s.fields.map((f) => <Field key={f.name} label={label(f.label, f.name)} htmlFor={`pl-f-${f.name}`} required={f.required} hint={f.description ? label(f.description, '') : undefined}>
            {f.type === 'textarea'
              ? <textarea id={`pl-f-${f.name}`} className="textarea mono" rows={3} placeholder={label(f.placeholder, '')} value={fields[f.name] ?? ''} onChange={(e) => setFields({ ...fields, [f.name]: e.target.value })} />
              : <input id={`pl-f-${f.name}`} className="input" type={f.type === 'password' ? 'password' : 'text'} autoComplete={f.type === 'password' ? 'new-password' : 'off'} placeholder={label(f.placeholder, '')} value={fields[f.name] ?? ''} onChange={(e) => setFields({ ...fields, [f.name]: e.target.value })} />}
          </Field>)}
          <div><button className="btn btn-primary btn-sm" type="submit" disabled={busy}>提交</button></div>
        </form>}

        {s?.type === 'done' && <div className="kbq-a-result ok" role="status"><strong>登录完成</strong>
          {s.credential && <p className="small text-2" style={{ margin: '6px 0 0' }}>凭据 #{s.credential.index + 1}{s.credential.label ? ` · ${s.credential.label}` : ''}{s.credential.account_id ? ` · ${s.credential.account_id}` : ''}</p>}</div>}
      </div>
    </Dialog>
  )
}

/* ---------------- 新建 / 编辑抽屉 ---------------- */
type TabId = 'conn' | 'route' | 'req' | 'other'
const TABS: { id: TabId; label: string }[] = [
  { id: 'conn', label: '连接与模型' }, { id: 'route', label: '路由与映射' }, { id: 'req', label: '请求与响应' }, { id: 'other', label: '其他设置' },
]
const FIELD_TAB: Record<string, TabId> = {
  name: 'conn', type: 'conn', base_url: 'conn', key: 'conn', models: 'conn', test_model: 'conn',
  group: 'route', priority: 'route', weight: 'route', model_mapping: 'route',
  status_code_mapping: 'req', param_override: 'req', header_override: 'req', remark: 'other', tag: 'other', advanced_custom: 'conn',
}

function toDraft(c: Channel | null, providers: ProviderType[]): ChannelDraft {
  if (!c) {
    const p = providers[0]
    return {
      name: '', type: p?.id ?? 1, group: 'default', models: '', tag: '', priority: 0, weight: 0, base_url: p?.defaultBaseUrl ?? '',
      key: '', key_input_mode: 'append', multi_key_mode: 'random', model_mapping: '', status_code_mapping: '', param_override: '',
      header_override: '', test_model: '', auto_ban: true, remark: '', status: 1, pass_through_body: false, advanced_custom: '',
    }
  }
  return {
    id: c.id, name: c.name, type: c.type, group: c.group, models: c.models, tag: c.tag, priority: c.priority, weight: c.weight,
    base_url: c.base_url, key: '', key_input_mode: 'append', multi_key_mode: c.multi_key_mode ?? 'random',
    model_mapping: c.model_mapping, status_code_mapping: c.status_code_mapping, param_override: c.param_override,
    header_override: c.header_override, test_model: c.test_model, auto_ban: c.auto_ban, remark: c.remark, status: c.status,
    pass_through_body: c.pass_through_body ?? false, advanced_custom: c.advanced_custom ?? '', setting_raw: c.setting_raw, settings_raw: c.settings_raw,
  }
}

function ChannelDrawer({ api, demo, value, providers, groups, onClose, onSaved }: {
  api: AdminApi; demo: boolean; value: Channel | null; providers: ProviderType[]; groups: string[]
  onClose: () => void; onSaved: (c: Channel, isNew: boolean) => void
}) {
  const isNew = !value
  const [f, setF] = useState<ChannelDraft>(() => toDraft(value, providers))
  const [models, setModels] = useState<string[]>(() => splitList(value?.models ?? ''))
  const [grp, setGrp] = useState<string[]>(() => splitList(value?.group ?? 'default'))
  const [tab, setTab] = useState<TabId>('conn')
  const [cat, setCat] = useState<'all' | ProviderType['category']>('all')
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [modelInput, setModelInput] = useState('')
  const [upstream, setUpstream] = useState<{ loading: boolean; error?: string; list?: string[]; picked: Set<string> } | null>(null)
  const [upstreamSeen, setUpstreamSeen] = useState<string[]>([])
  const [risk, setRisk] = useState<string[] | null>(null)
  const [missing, setMissing] = useState<string[] | null>(null)
  const [passWarn, setPassWarn] = useState<PassthroughKind | null>(null)
  const [batchMap, setBatchMap] = useState(false)
  const [acEdit, setAcEdit] = useState(false)
  const [revealed, setRevealed] = useState<{ busy: boolean; key?: string; err?: string } | null>(null)
  const toast = useToast()
  useUnsavedGuard(dirty)

  const prov = providers.find((p) => p.id === f.type)
  const set = <K extends keyof ChannelDraft>(k: K, v: ChannelDraft[K]) => { setF((o) => ({ ...o, [k]: v })); setDirty(true) }
  // 子对话框打开时，Esc 只关闭子对话框（两层焦点陷阱都监听 document 的 keydown）
  const close = () => { if (risk || missing || passWarn || batchMap || acEdit) return; if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const keyLines = f.key.split('\n').map((x) => x.trim()).filter(Boolean)
  const groupOpts = uniq([...groups, ...grp])

  const changeType = (id: number) => {
    const next = providers.find((p) => p.id === id)
    setF((o) => ({ ...o, type: id, base_url: !o.base_url || o.base_url === prov?.defaultBaseUrl ? next?.defaultBaseUrl ?? '' : o.base_url }))
    setDirty(true)
  }
  const addModels = (names: string[]) => { const n = uniq([...models, ...names.map((x) => x.trim()).filter(Boolean)]); setModels(n); setDirty(true) }
  const removeModel = (m: string) => { setModels(models.filter((x) => x !== m)); setDirty(true) }

  const fetchUpstream = async () => {
    setUpstream({ loading: true, picked: new Set() })
    try {
      const list = await api.fetchUpstreamModels({ id: value?.id, type: f.type, base_url: f.base_url, key: keyLines[0] })
      setUpstream({ loading: false, list, picked: new Set(list.filter((m) => !models.includes(m))) })
      setUpstreamSeen(list)
    } catch (err) { setUpstream({ loading: false, error: errMsg(err), picked: new Set() }) }
  }

  const fmt = (k: 'model_mapping' | 'status_code_mapping' | 'param_override' | 'header_override') => {
    try { if (f[k].trim()) set(k, JSON.stringify(JSON.parse(f[k]), null, 2)) } catch { /* 保留原文，由校验提示 */ }
  }

  const validate = () => {
    const er: Record<string, string> = {}
    if (!f.name.trim()) er.name = '请输入渠道名称'
    else if (f.name.length > 100) er.name = '名称最多 100 个字符'
    if (!prov) er.type = '请选择供应商类型'
    const needUrl = prov && (prov.category === 'custom' || prov.category === 'gateway') && !prov.defaultBaseUrl
    if (f.base_url.trim()) { if (!/^https?:\/\/[^\s/]+/i.test(f.base_url.trim())) er.base_url = '请输入以 http:// 或 https:// 开头的地址' }
    else if (needUrl) er.base_url = '该类型需要填写 Base URL'
    if (isNew && !keyLines.length && prov?.category !== 'plugin') er.key = '请填写密钥（每行一个）'
    if (!models.length) er.models = '至少添加一个模型'
    if (f.test_model && !models.includes(f.test_model)) er.test_model = '测试模型需在模型列表中'
    if (!grp.length) er.group = '至少选择一个分组'
    if (!Number.isInteger(Number(f.priority))) er.priority = '优先级必须是整数'
    if (!Number.isInteger(Number(f.weight)) || Number(f.weight) < 0) er.weight = '权重必须是非负整数'
    const mm = jsonErr(f.model_mapping, 'string'); if (mm) er.model_mapping = mm
    const sc = jsonErr(f.status_code_mapping, 'string'); if (sc) er.status_code_mapping = sc
    const po = jsonErr(f.param_override); if (po) er.param_override = po
    const ho = jsonErr(f.header_override, 'string'); if (ho) er.header_override = ho
    if (f.remark.length > 255) er.remark = '备注最多 255 个字符'
    if (f.type === TYPE_ADV_CUSTOM) { const ac = validateAdvancedCustom(f.advanced_custom ?? ''); if (ac) er.advanced_custom = `${ac.route !== undefined ? `路由 ${ac.route + 1}：` : ''}${ac.message}` }
    setE(er)
    const first = Object.keys(er)[0]
    if (first) setTab(FIELD_TAB[first] ?? 'conn')
    return !first
  }

  /** 提交前的确认链（对齐原版）：状态码高风险改写 → 映射中缺失模型 → 保存 */
  const submit = async (stage: 'risk' | 'missing' | 'save' = 'risk', extraModels: string[] = []) => {
    if (stage === 'risk') {
      if (!validate()) return
      const r = newRiskyRedirects(value?.status_code_mapping ?? '', f.status_code_mapping)
      if (r.length) { setRisk(r); return }
      stage = 'missing'
    }
    if (stage === 'missing') {
      const m = missingMappedModels(f.model_mapping, models)
      if (m.length) { setMissing(m); return }
    }
    const allModels = uniq([...models, ...extraModels])
    setBusy(true)
    try {
      const saved = await api.saveChannel({
        ...f, name: f.name.trim(), base_url: f.base_url.trim(), models: allModels.join(','), group: grp.join(','), tag: f.tag.trim(),
        priority: Number(f.priority), weight: Number(f.weight), key: keyLines.join('\n'),
        advanced_custom: f.type === TYPE_ADV_CUSTOM || value?.advanced_custom ? f.advanced_custom : undefined,
      })
      setDirty(false)
      onSaved(saved, isNew)
    } catch (err) { setE((o) => ({ ...o, _submit: errMsg(err) })) }
    finally { setBusy(false) }
  }

  const errCount = (t: TabId) => Object.keys(e).filter((k) => FIELD_TAB[k] === t).length
  const shownProviders = providers.filter((p) => cat === 'all' || p.category === cat)

  return (
    <Drawer open onClose={close} title={isNew ? '新建渠道' : `编辑渠道 · #${value?.id} ${value?.name}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={() => submit()}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>}>
      <div className="stack">
        {demo && <DemoNote>演示模式：保存仅写入本浏览器的演示数据，不会提交到后端。</DemoNote>}
        {e._submit && <div className="alert alert-danger" role="alert"><Icon name="info" /><div>保存失败：{e._submit}</div></div>}
        <div className="tabs kbq-a-drawer-tabs" role="tablist" aria-label="渠道配置分区">
          {TABS.map((t) => <button key={t.id} type="button" role="tab" id={`cht-${t.id}`} aria-controls={`chp-${t.id}`} className="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}{errCount(t.id) > 0 && <span className="badge badge-danger" style={{ marginLeft: 4 }}>{errCount(t.id)}</span>}
          </button>)}
        </div>

        {tab === 'conn' && <div className="stack" role="tabpanel" id="chp-conn" aria-labelledby="cht-conn">
          <Field label="名称" htmlFor="ch-name" error={e.name} required>
            <input id="ch-name" className="input" value={f.name} onChange={(x) => set('name', x.target.value)} aria-invalid={!!e.name} data-autofocus />
          </Field>
          <div className="field">
            <label htmlFor="ch-type">供应商类型<span className="danger-text" aria-hidden> *</span></label>
            <Seg label="供应商分类" value={cat} onChange={setCat} options={CATEGORY.map((c) => ({ value: c.value, label: c.label }))} />
            <select id="ch-type" className="select" value={f.type} onChange={(x) => changeType(Number(x.target.value))} aria-invalid={!!e.type}>
              {!shownProviders.some((p) => p.id === f.type) && prov && <option value={prov.id}>{prov.name}</option>}
              {shownProviders.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {e.type ? <div className="err">{e.type}</div> : prov?.category === 'plugin' && <div className="hint">插件渠道的凭据可在保存后通过「插件登录」获取。</div>}
          </div>
          <Field label="Base URL" htmlFor="ch-url" error={e.base_url} hint={prov?.defaultBaseUrl ? `留空使用默认地址 ${prov.defaultBaseUrl}` : '上游 API 根地址，不含 /v1 等路径。'}>
            <input id="ch-url" className="input mono" inputMode="url" placeholder={prov?.defaultBaseUrl ?? 'https://'} value={f.base_url} onChange={(x) => set('base_url', x.target.value)} aria-invalid={!!e.base_url} />
          </Field>
          {f.type === TYPE_ADV_CUSTOM && <div className="field">
            <span className="label">高级自定义路由<span className="danger-text" aria-hidden> *</span></span>
            <div className="row-wrap">
              <span className="small">{(() => { try { const n = (JSON.parse(f.advanced_custom || '{}').advanced_routes ?? []).length; return n ? `已配置 ${n} 条路由` : '尚未配置路由' } catch { return 'JSON 无法解析' } })()}</span>
              <button type="button" className="btn btn-sm" onClick={() => setAcEdit(true)}>编辑路由</button>
            </div>
            {e.advanced_custom ? <div className="err" role="alert">{e.advanced_custom}</div> : <div className="hint">按入站路径把请求转发到上游，可选格式转换与鉴权方式；保存到渠道 settings.advanced_custom。</div>}
          </div>}
          <Field label="密钥" htmlFor="ch-key" error={e.key} required={isNew && prov?.category !== 'plugin'}
            hint={isNew ? '每行一个密钥；多行时作为多密钥渠道轮换使用。密钥保存后不会再次显示。'
              : `${value?.key_configured ? `已配置 ${value.key_count} 个密钥` : '未配置密钥'}。留空表示不修改；出于安全原因不回显现有密钥。`}>
            <textarea id="ch-key" className="textarea mono" rows={3} autoComplete="off" spellCheck={false} placeholder={isNew ? 'sk-…' : '留空 = 不修改'} value={f.key} onChange={(x) => set('key', x.target.value)} aria-invalid={!!e.key} />
          </Field>
          {!isNew && value?.key_configured && <div className="stack-sm">
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" disabled={revealed?.busy} onClick={async () => {
                setRevealed({ busy: true })
                try { setRevealed({ busy: false, key: await api.revealChannelKey(value.id) }) }
                catch (err) { if (isCancelled(err)) setRevealed(null); else setRevealed({ busy: false, err: errMsg(err) }) }
              }}>{revealed?.busy ? '验证中…' : '查看当前密钥'}</button>
              {revealed?.key !== undefined && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRevealed(null)}>隐藏</button>}
              <span className="xs muted">需要安全验证；密钥只在本窗口显示，关闭后不保留。</span>
            </div>
            {revealed?.err && <p className="small danger-text" role="alert" style={{ margin: 0 }}>{revealed.err}</p>}
            {revealed?.key !== undefined && <div className="stack-sm">
              <textarea className="textarea mono" rows={Math.min(6, Math.max(2, revealed.key.split('\n').length))} readOnly value={revealed.key} aria-label="当前密钥" />
              <div><CopyButton text={revealed.key} label="复制密钥" /></div>
            </div>}
          </div>}
          {!isNew && keyLines.length > 0 && <div className="field"><span className="label">新密钥写入方式</span>
            <Seg label="新密钥写入方式" value={f.key_input_mode} onChange={(v) => set('key_input_mode', v)} options={[{ value: 'append', label: '追加到现有密钥' }, { value: 'replace', label: '替换全部密钥' }]} />
            {f.key_input_mode === 'replace' && <div className="hint danger-text">保存后原有密钥将全部被替换。</div>}
          </div>}
          {(keyLines.length > 1 || (value?.key_count ?? 0) > 1) && <div className="field"><span className="label">多密钥模式</span>
            <Seg label="多密钥模式" value={f.multi_key_mode} onChange={(v) => set('multi_key_mode', v)} options={[{ value: 'random', label: '随机' }, { value: 'polling', label: '轮询' }]} />
          </div>}

          <div className="field">
            <label htmlFor="ch-model-add">模型<span className="danger-text" aria-hidden> *</span> <span className="muted small">（{models.length}）</span></label>
            <div className="input-group">
              <input id="ch-model-add" className="input mono" placeholder="输入模型名，回车添加；可用逗号分隔多个" value={modelInput}
                onChange={(x) => setModelInput(x.target.value)}
                onKeyDown={(x) => { if (x.key === 'Enter') { x.preventDefault(); addModels(modelInput.split(',')); setModelInput('') } }} />
              <button type="button" className="btn" onClick={() => { addModels(modelInput.split(',')); setModelInput('') }} disabled={!modelInput.trim()}>添加</button>
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" onClick={fetchUpstream} disabled={upstream?.loading}><Icon name="download" />{upstream?.loading ? '获取中…' : '从上游获取'}</button>
              {models.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { if (window.confirm(`清空全部 ${models.length} 个模型？`)) { setModels([]); setDirty(true) } }}>清空</button>}
              {models.length > 0 && <CopyButton text={models.join(',')} label="复制列表" />}
            </div>
            {upstream && !upstream.loading && <div className="card card-pad stack-sm" aria-live="polite">
              {upstream.error ? <p className="danger-text small" role="alert" style={{ margin: 0 }}>获取上游模型失败：{upstream.error}</p>
                : !upstream.list?.length ? <p className="small muted" style={{ margin: 0 }}>上游没有返回模型。</p>
                : <>
                  <div className="row"><strong className="small">上游返回 {upstream.list.length} 个模型</strong><span className="spacer" />
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUpstream({ ...upstream, picked: new Set(upstream.list) })}>全选</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUpstream({ ...upstream, picked: new Set() })}>全不选</button></div>
                  <div className="kbq-a-pick" role="group" aria-label="上游模型">
                    {upstream.list.map((m) => <label key={m}><input type="checkbox" checked={upstream.picked.has(m)} onChange={(x) => { const p = new Set(upstream.picked); x.target.checked ? p.add(m) : p.delete(m); setUpstream({ ...upstream, picked: p }) }} />
                      <span className="mono small">{m}</span>{models.includes(m) && <span className="badge">已添加</span>}</label>)}
                  </div>
                </>}
              <div className="row"><span className="spacer" />
                <button type="button" className="btn btn-sm" onClick={() => setUpstream(null)}>关闭</button>
                {!!upstream.list?.length && <button type="button" className="btn btn-sm btn-primary" onClick={() => { addModels([...upstream.picked]); setUpstream(null) }}>添加所选（{upstream.picked.size}）</button>}
              </div>
            </div>}
            {models.length > 0 ? <div className="kbq-a-chips" role="list" aria-label="已选模型">
              {models.map((m) => <span key={m} className="kbq-a-chip" role="listitem"><span title={m}>{m}</span><button type="button" aria-label={`移除 ${m}`} onClick={() => removeModel(m)}><Icon name="x" size={12} /></button></span>)}
            </div> : <div className="hint">尚未添加模型。</div>}
            {e.models && <div className="err" role="alert">{e.models}</div>}
          </div>
          <Field label="测试模型" htmlFor="ch-test" error={e.test_model} hint="连通性测试默认使用的模型。">
            <select id="ch-test" className="select" value={f.test_model} onChange={(x) => set('test_model', x.target.value)} aria-invalid={!!e.test_model}>
              <option value="">自动（第一个模型）</option>{uniq([...models, ...(f.test_model ? [f.test_model] : [])]).map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>}

        {tab === 'route' && <div className="stack" role="tabpanel" id="chp-route" aria-labelledby="cht-route">
          <div className="field"><span className="label">分组<span className="danger-text" aria-hidden> *</span></span>
            <div className="chip-list" role="group" aria-label="可用分组">
              {groupOpts.map((g) => <button key={g} type="button" className="chip" aria-pressed={grp.includes(g)} onClick={() => { setGrp(grp.includes(g) ? grp.filter((x) => x !== g) : [...grp, g]); setDirty(true) }}>{g}</button>)}
            </div>
            {e.group ? <div className="err" role="alert">{e.group}</div> : <div className="hint">只有所选分组的用户 / 令牌会路由到此渠道。</div>}
          </div>
          <div className="form-grid">
            <Field label="优先级" htmlFor="ch-prio" error={e.priority} hint="数值越大越优先。">
              <input id="ch-prio" className="input num" type="number" step={1} value={f.priority} onChange={(x) => set('priority', x.target.value as unknown as number)} aria-invalid={!!e.priority} />
            </Field>
            <Field label="权重" htmlFor="ch-weight" error={e.weight} hint="同优先级内按权重比例分配。">
              <input id="ch-weight" className="input num" type="number" min={0} step={1} value={f.weight} onChange={(x) => set('weight', x.target.value as unknown as number)} aria-invalid={!!e.weight} />
            </Field>
          </div>
          <JsonField id="ch-mm" label="模型映射" value={f.model_mapping} error={e.model_mapping} onChange={(v) => set('model_mapping', v)} onFormat={() => fmt('model_mapping')}
            hint={'把请求中的模型名改写为上游模型名，例如 {"gpt-4o":"gpt-4o-2024-08-06"}。'} />
          <div className="row-wrap"><button type="button" className="btn btn-sm" onClick={() => setBatchMap(true)}>批量添加映射…</button>
            <span className="xs muted">按前缀 / 后缀 / 替换规则为多个模型一次生成映射。</span></div>
        </div>}

        {tab === 'req' && <div className="stack" role="tabpanel" id="chp-req" aria-labelledby="cht-req">
          <div className="field">
            <Switch checked={!!f.pass_through_body} onChange={(v) => { if (v) setPassWarn('body'); else set('pass_through_body', false) }} label="请求体透传" />
            <div className="hint">原样转发客户端请求体；开启后模型映射、参数覆盖与格式转换不再生效。</div>
          </div>
          <div className="field">
            <Switch checked={headerPassthroughState(f.header_override) === 'enabled'} disabled={headerPassthroughState(f.header_override) === 'invalid'}
              onChange={(v) => { if (v) setPassWarn('headers'); else set('header_override', setHeaderPassthrough(f.header_override, false)) }} label="请求头透传" />
            <div className="hint">{headerPassthroughState(f.header_override) === 'invalid' ? '请求头覆盖不是合法 JSON 对象，修正后才能切换。' : '在请求头覆盖中写入 "*" 规则，把客户端请求头转发给上游。'}</div>
          </div>
          <JsonField id="ch-po" label="参数覆盖" value={f.param_override} error={e.param_override} onChange={(v) => set('param_override', v)} onFormat={() => fmt('param_override')}
            hint={'覆盖请求体中的参数，例如 {"temperature":0.7}。'} />
          <JsonField id="ch-ho" label="请求头覆盖" value={f.header_override} error={e.header_override} onChange={(v) => set('header_override', v)} onFormat={() => fmt('header_override')}
            hint={'向上游附加或覆盖请求头，值必须为字符串。请勿在此写入与渠道密钥无关的个人凭据。'} />
          <JsonField id="ch-sc" label="状态码映射" value={f.status_code_mapping} error={e.status_code_mapping} onChange={(v) => set('status_code_mapping', v)} onFormat={() => fmt('status_code_mapping')}
            hint={'改写上游返回的状态码，例如 {"400":"500"}。映射 4xx→5xx 可能触发重试与自动禁用，请谨慎。'} />
        </div>}

        {tab === 'other' && <div className="stack" role="tabpanel" id="chp-other" aria-labelledby="cht-other">
          <Switch checked={f.status === 1} onChange={(v) => set('status', v ? 1 : value?.status === 3 ? 3 : 2)} label="启用渠道" />
          <div className="field">
            <Switch checked={f.auto_ban} onChange={(v) => set('auto_ban', v)} label="失败时自动禁用" />
            <div className="hint">开启后，上游连续返回鉴权 / 额度类错误时系统会自动禁用此渠道（状态显示为「自动禁用」）。</div>
          </div>
          <Field label="标签" htmlFor="ch-tagf" hint="用于批量筛选与管理。"><input id="ch-tagf" className="input" value={f.tag} onChange={(x) => set('tag', x.target.value)} /></Field>
          <Field label="备注" htmlFor="ch-remark" error={e.remark}><textarea id="ch-remark" className="textarea" rows={3} value={f.remark} onChange={(x) => set('remark', x.target.value)} aria-invalid={!!e.remark} /></Field>
          {!isNew && value && <dl className="kv-list small">
            <dt>创建时间</dt><dd>{dt(value.created_time)}</dd>
            <dt>最近测试</dt><dd>{value.test_time ? `${dt(value.test_time)} · ${(value.response_time / 1000).toFixed(2)}s` : '未测试'}</dd>
            <dt>已用额度</dt><dd>{fmtQuota(value.used_quota)}</dd>
            <dt>调用日志</dt><dd><Link to={`/usage-logs/common?channel=${value.id}`}>查看该渠道日志</Link></dd>
          </dl>}
        </div>}
      </div>
      {risk && <StatusCodeRiskDialog items={risk} onCancel={() => { setRisk(null); setTab('req') }} onConfirm={() => { setRisk(null); submit('missing') }} />}
      {missing && <MissingModelsDialog models={missing} onAction={(a) => {
        const m = missing
        setMissing(null)
        if (a === 'cancel') { setTab('route'); return }
        if (a === 'add') { setModels(uniq([...models, ...m])); submit('save', m) } else submit('save')
      }} />}
      {passWarn && <PassthroughWarningDialog kind={passWarn} advancedCustom={f.type === TYPE_ADV_CUSTOM} onCancel={() => setPassWarn(null)}
        onConfirm={() => { if (passWarn === 'body') set('pass_through_body', true); else set('header_override', setHeaderPassthrough(f.header_override, true)); setPassWarn(null) }} />}
      {batchMap && <ModelMappingBatchDialog channelModels={models} upstreamModels={upstreamSeen} onClose={() => setBatchMap(false)} onApply={({ pairs, syncModels }) => {
        const merged = mergeMapping(f.model_mapping, pairs)
        if (merged === null) { toast('现有模型映射不是合法的 JSON 对象，请先修正', 'err'); return }
        set('model_mapping', merged)
        if (syncModels) { const to = new Set(pairs.map((p) => p.to)); setModels(uniq([...models.filter((m) => !to.has(m)), ...pairs.map((p) => p.from)])) }
        toast(`已添加 ${pairs.length} 条映射，保存后生效`)
      }} />}
      {acEdit && <AdvancedCustomEditor value={f.advanced_custom ?? ''} onClose={() => setAcEdit(false)} onSave={(v) => { set('advanced_custom', v); setAcEdit(false); setE((o) => { const n = { ...o }; delete n.advanced_custom; return n }) }} />}
    </Drawer>
  )
}

function JsonField({ id, label, value, error, hint, onChange, onFormat }: { id: string; label: string; value: string; error?: string; hint: string; onChange: (v: string) => void; onFormat: () => void }) {
  return (
    <div className="field">
      <div className="row"><label htmlFor={id}>{label}</label><span className="spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFormat} disabled={!value.trim()}>格式化</button></div>
      <textarea id={id} className="textarea mono" rows={5} spellCheck={false} placeholder="{}" value={value} onChange={(x) => onChange(x.target.value)} aria-invalid={!!error} aria-describedby={`${id}-h`} />
      {error ? <div className="err" role="alert" id={`${id}-h`}>{error}</div> : <div className="hint" id={`${id}-h`}>{hint}</div>}
    </div>
  )
}
