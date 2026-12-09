/**
 * /system-info（role===100）：运行时版本、节点同步状态、实例（节点）列表、清理离线实例、系统任务历史。
 * 与 /system-settings/site/system-info（编辑站点 option）是两个不同页面。
 * 字段与行为对齐 rc.52 features/system-info：instances / stale-instances / instances/:name / sync(GET)，
 * 任务历史 GET /api/system-task/list?scope=history，清理 DELETE /api/system-task/history。
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQueryState, useTitle } from '../../../hooks'
import { dt, now, relTime } from '../../../lib/format'
import { CodeBlock, DataTable, DemoNote, Dialog, Drawer, Empty, ErrorState, Loading, PageHead, Pager, Switch, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { NodeSync, SystemInstance, SystemTask } from '../types'
import { demoTag, errMsg, fmtBytes, fmtMs, fmtSpan, useLoad } from './sys-shared'
import '../admin-sys.css'

/** 后端系统任务类型 → 中文（未知类型回落原始标识） */
const TASK_LABEL: Record<string, string> = {
  log_cleanup: '日志清理',
  channel_test: '批量渠道测试',
  channel_balance: '批量余额更新',
  model_update: '批量上游模型更新',
  midjourney_poll: '绘图任务轮询',
  async_task_poll: '异步任务轮询',
  system_task_cleanup: '任务历史清理',
  sync_options: '设置同步',
  sync_channels: '渠道同步',
  sync_authz: '权限同步',
  sync_plugins: '插件同步',
  sync_oauth_providers: '登录方式同步',
  sync_models: '模型同步',
  sync_subscription_plans: '订阅套餐同步',
}
const taskLabel = (t: string) => TASK_LABEL[t] ?? t
const TOPIC_LABEL: Record<string, string> = {
  options: '系统设置', channels: '渠道', plugins: '插件', models: '模型', authz: '权限', oauth_providers: '登录方式', subscription_plans: '订阅套餐',
}
const topicLabel = (t: string) => TOPIC_LABEL[t] ?? t

const TASK_STATUS: Record<SystemTask['status'], [string, string]> = {
  succeeded: ['成功', 'badge-ok'],
  failed: ['失败', 'badge-danger'],
  running: ['运行中', 'badge-info'],
  pending: ['排队中', 'badge-outline'],
}

type InstRow = SystemInstance & { id: string }
const isMaster = (i: SystemInstance) => !!i.info?.role?.is_master
const hostOf = (i: SystemInstance) => i.info?.host?.hostname || i.node_name

function Meter({ pct, label }: { pct?: number; label: string }) {
  if (pct === undefined || !Number.isFinite(pct)) return <span className="muted">—</span>
  const v = Math.max(0, Math.min(100, pct))
  return <span className="kbq-a-meter" title={`${label} ${v.toFixed(1)}%`}><span className="progress" role="img" aria-label={`${label} ${v.toFixed(0)}%`}><span style={{ width: `${v}%`, background: v > 85 ? 'var(--danger)' : v > 70 ? 'var(--warn)' : undefined }} /></span><span className="num">{v.toFixed(0)}%</span></span>
}

/** 某节点落后的主题 */
function behind(sync: NodeSync | null, node: string): string[] {
  const n = sync?.nodes.find((x) => x.node_name === node)
  if (!n) return []
  return Object.entries(n.topics).filter(([, s]) => !s.synced || s.error).map(([t]) => t)
}

export default function SystemInfo() {
  useTitle('系统信息')
  const { api, mode } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const inst = useLoad(() => api.listInstances(), [api])
  const sync = useLoad(() => api.nodeSync(), [api])
  const [busy, setBusy] = useState('')
  const [detail, setDetail] = useState<InstRow | null>(null)
  const [auto, setAuto] = useState(false)
  const reloadAll = () => { void inst.reload(); void sync.reload() }

  useEffect(() => {
    if (!auto) return
    const t = window.setInterval(() => { void inst.reload(); void sync.reload() }, 15_000)
    return () => window.clearInterval(t)
  }, [auto, inst.reload, sync.reload])

  const rows: InstRow[] = useMemo(() => (inst.data ?? []).map((i) => ({ ...i, id: i.node_name })), [inst.data])
  const online = rows.filter((r) => r.status === 'online')
  const stale = rows.filter((r) => r.status === 'stale')
  const master = online.find(isMaster) ?? online[0]
  const versions = [...new Set(online.map((r) => r.info?.runtime?.version).filter(Boolean))]
  const unsynced = online.filter((r) => behind(sync.data, r.node_name).length)

  const cleanAll = async () => {
    if (!stale.length) return
    const ok = await confirm({
      title: `清理 ${stale.length} 个离线实例`,
      body: <>将移除心跳超时的实例记录：{stale.map(hostOf).join('、')}。若节点仍在运行，它会在下次心跳时重新出现。</>,
      danger: true, confirmText: '清理',
    })
    if (!ok) return
    setBusy('clean')
    try { const n = await api.cleanStaleInstances(); toast(`已清理 ${n} 个离线实例${demoTag(mode)}`); reloadAll() }
    catch (e) { toast(errMsg(e, '清理失败'), 'err') } finally { setBusy('') }
  }
  const delOne = async (r: InstRow) => {
    if (!(await confirm({ title: `删除离线实例「${hostOf(r)}」`, body: `节点 ${r.node_name} 最后心跳于 ${dt(r.last_seen_at)}。删除只移除记录，不会影响仍在运行的节点。`, danger: true, confirmText: '删除' }))) return
    setBusy(r.node_name)
    try { await api.deleteStaleInstance(r.node_name); toast(`已删除实例 ${r.node_name}${demoTag(mode)}`); if (detail?.node_name === r.node_name) setDetail(null); reloadAll() }
    catch (e) { toast(errMsg(e, '删除失败'), 'err') } finally { setBusy('') }
  }

  return (
    <>
      <PageHead title="系统信息" desc={<>查看运行中的节点、配置同步与系统任务。站点名称、Logo 等请在 <Link to="/system-settings/site/system-info">系统设置 · 站点信息</Link> 中修改。</>}
        actions={<>
          <Switch checked={auto} onChange={setAuto} label="每 15 秒刷新" />
          <button className="btn" onClick={reloadAll} disabled={inst.loading && sync.loading}><Icon name="refresh" />刷新</button>
        </>} />
      {mode === 'demo' && <DemoNote>演示模式：节点、同步状态与任务历史为本地示例数据；删除与清理只修改本地演示状态，不会连接任何真实节点。</DemoNote>}

      <section className="kbq-a-section" aria-labelledby="si-runtime">
        <div className="kbq-a-section-head"><div><h2 id="si-runtime">版本与运行时</h2><p>来自主节点上报的信息。</p></div></div>
        {inst.loading && !inst.data ? <Loading rows={2} /> : inst.error ? null : (
          <div className="grid-stats">
            <div className="stat"><div className="k">程序版本</div><div className="v mono">{master?.info?.runtime?.version ?? '—'}</div>{versions.length > 1 && <div className="d kbq-a-warn">节点版本不一致：{versions.join(' / ')}</div>}</div>
            <div className="stat"><div className="k">平台</div><div className="v mono">{master?.info?.runtime ? `${master.info.runtime.goos ?? '?'}/${master.info.runtime.goarch ?? '?'}` : '—'}</div><div className="d">主节点 {master ? hostOf(master) : '—'}</div></div>
            <div className="stat"><div className="k">在线节点</div><div className="v num">{online.length}<span className="small muted"> / {rows.length}</span></div><div className="d">{stale.length ? `${stale.length} 个离线` : '无离线实例'}</div></div>
            <div className="stat"><div className="k">配置同步</div><div className="v">{sync.error ? <span className="muted">未知</span> : unsynced.length ? <span className="kbq-a-warn">{unsynced.length} 个节点未同步</span> : online.length ? <span className="ok-text">全部同步</span> : '—'}</div><div className="d">运行时长 {master ? fmtSpan(now() - master.started_at) : '—'}</div></div>
          </div>
        )}
      </section>

      <section className="kbq-a-section" aria-labelledby="si-sync">
        <div className="kbq-a-section-head"><div><h2 id="si-sync">同步主题</h2><p>每个主题的最新修订，以及在线节点是否已加载。修改设置后各节点会自动拉取。</p></div>
          <div className="actions"><button className="btn btn-sm btn-ghost" onClick={() => void sync.reload()} aria-label="刷新同步状态"><Icon name="refresh" /></button></div></div>
        <div className="card">
          {sync.error ? <ErrorState message={`无法读取同步状态：${sync.error}`} onRetry={() => void sync.reload()} /> : (
            <DataTable label="同步主题" rows={(sync.data?.topics ?? []).map((t) => ({ ...t, id: t.topic }))} loading={sync.loading}
              empty={<Empty title="没有同步主题" />}
              cols={[
                { key: 't', title: '主题', mobile: 'title', render: (t) => <span><b>{topicLabel(t.topic)}</b> <span className="xs muted mono">{t.topic}</span></span> },
                { key: 'r', title: '修订', render: (t) => <span className="num mono">#{t.revision}</span> },
                { key: 'u', title: '更新时间', render: (t) => <span title={dt(t.updated_at)}>{relTime(t.updated_at)}{t.updated_by ? ` · ${t.updated_by}` : ''}</span> },
                { key: 'n', title: '在线节点', render: (t) => {
                  const nodes = (sync.data?.nodes ?? []).filter((n) => n.online)
                  const ok = nodes.filter((n) => n.topics[t.topic]?.synced && !n.topics[t.topic]?.error).length
                  const errs = nodes.map((n) => n.topics[t.topic]?.error).filter(Boolean)
                  return <span><span className={`badge ${ok === nodes.length ? 'badge-ok' : 'badge-warn'}`}>{ok} / {nodes.length} 已加载</span>{errs.length > 0 && <div className="xs danger-text">{errs[0]}</div>}</span>
                } },
              ]} />
          )}
        </div>
      </section>

      <section className="kbq-a-section" aria-labelledby="si-inst">
        <div className="kbq-a-section-head">
          <div><h2 id="si-inst">实例</h2><p>超过心跳期限的节点标记为离线；离线记录可以删除。</p></div>
          <div className="actions"><button className="btn btn-sm btn-danger" onClick={cleanAll} disabled={busy !== '' || !stale.length} title={stale.length ? undefined : '没有离线实例'}>{busy === 'clean' ? '清理中…' : `清理离线实例${stale.length ? `（${stale.length}）` : ''}`}</button></div>
        </div>
        <div className="card">
          <DataTable label="实例列表" rows={rows} loading={inst.loading} error={inst.error} onRetry={() => void inst.reload()}
            empty={<Empty title="没有实例上报">节点启动并完成首次心跳后会出现在这里。</Empty>}
            cols={[
              { key: 'host', title: '节点', mobile: 'title', render: (r) => <span><span className={`kbq-a-dot ${r.status === 'stale' ? 'danger' : 'ok'}`} aria-hidden /><b>{hostOf(r)}</b><div className="xs muted mono">{r.node_name}</div></span> },
              { key: 'status', title: '状态', render: (r) => r.status === 'stale' ? <span className="badge badge-danger">离线</span> : <span className="badge badge-ok">在线</span> },
              { key: 'role', title: '角色', render: (r) => isMaster(r) ? <span className="badge badge-info">主节点</span> : <span className="badge badge-outline">从节点</span> },
              { key: 'ver', title: '版本', render: (r) => <span className="mono small">{r.info?.runtime?.version ?? '—'}</span> },
              { key: 'hb', title: '最近心跳', render: (r) => <span title={dt(r.last_seen_at)} className={r.status === 'stale' ? 'danger-text' : ''}>{relTime(r.last_seen_at)}</span> },
              { key: 'cpu', title: 'CPU', render: (r) => r.status === 'stale' ? <span className="muted">—</span> : <Meter pct={r.info?.resources?.cpu?.usage_percent} label="CPU" /> },
              { key: 'mem', title: '内存', render: (r) => r.status === 'stale' ? <span className="muted">—</span> : <Meter pct={r.info?.resources?.memory?.usage_percent} label="内存" /> },
              { key: 'sync', title: '同步', render: (r) => { if (r.status === 'stale') return <span className="muted">—</span>; const b = behind(sync.data, r.node_name); return b.length ? <span className="badge badge-warn" title={b.map(topicLabel).join('、')}>{b.length} 项未同步</span> : <span className="badge badge-ok">已同步</span> } },
            ]}
            actions={(r) => <>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetail(r)}>详情</button>
              {r.status === 'stale' && <button className="btn btn-ghost btn-sm danger-text" disabled={busy !== ''} onClick={() => delOne(r)}>删除</button>}
            </>} />
        </div>
      </section>

      <TaskHistory />

      {detail && <Drawer open onClose={() => setDetail(null)} title={`实例 · ${hostOf(detail)}`} footer={<>
        {detail.status === 'stale' && <button className="btn btn-danger" disabled={busy !== ''} onClick={() => delOne(detail)}>删除离线实例</button>}
        <button className="btn" onClick={() => setDetail(null)}>关闭</button></>}>
        <div className="stack">
          <dl className="kv-list">
            <dt>节点名</dt><dd className="mono">{detail.node_name}{detail.info?.node?.source ? <span className="xs muted">（来源 {detail.info.node.source}{detail.info.node.manually_configured ? '，手动配置' : ''}）</span> : null}</dd>
            <dt>主机名</dt><dd>{detail.info?.host?.hostname || '—'}</dd>
            <dt>状态</dt><dd>{detail.status === 'stale' ? `离线（超过 ${detail.stale_after_seconds} 秒无心跳）` : '在线'}</dd>
            <dt>角色</dt><dd>{isMaster(detail) ? '主节点' : '从节点'}</dd>
            <dt>程序版本</dt><dd className="mono">{detail.info?.runtime?.version ?? '—'}</dd>
            <dt>平台</dt><dd className="mono">{detail.info?.runtime ? `${detail.info.runtime.goos ?? '?'}/${detail.info.runtime.goarch ?? '?'}` : '—'}</dd>
            <dt>启动时间</dt><dd>{dt(detail.started_at)}（已运行 {fmtSpan(now() - detail.started_at)}）</dd>
            <dt>最近心跳</dt><dd>{dt(detail.last_seen_at)}（{relTime(detail.last_seen_at)}）</dd>
            <dt>CPU</dt><dd><Meter pct={detail.info?.resources?.cpu?.usage_percent} label="CPU" /></dd>
            <dt>内存</dt><dd><Meter pct={detail.info?.resources?.memory?.usage_percent} label="内存" /></dd>
            <dt>磁盘</dt><dd>{detail.info?.resources?.storage ? `${fmtBytes(detail.info.resources.storage.used_bytes)} / ${fmtBytes(detail.info.resources.storage.total_bytes)}（剩余 ${fmtBytes(detail.info.resources.storage.free_bytes)}）` : '—'}</dd>
          </dl>
          {detail.info?.node?.should_configure_manually && <div className="alert alert-warn" role="note">该节点名为自动生成，建议通过环境变量手动配置固定节点名，避免重启后出现重复实例。</div>}
          <div className="field"><span className="label">已加载的同步修订</span>
            {detail.info?.sync && Object.keys(detail.info.sync).length
              ? <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{Object.entries(detail.info.sync).map(([t, s]) => <li key={t} className="small"><b>{topicLabel(t)}</b> <span className="mono">#{s.revision}</span> · {relTime(s.applied_at)}{s.error && <span className="danger-text"> · {s.error}</span>}{s.errors && Object.entries(s.errors).map(([k, e]) => <div key={k} className="xs danger-text">{k}：{e}</div>)}</li>)}</ul>
              : <p className="small muted">未上报。</p>}
          </div>
        </div>
      </Drawer>}
    </>
  )
}

function TaskHistory() {
  const { api, mode } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const q = useQueryState()
  const page = Math.max(1, Number(q.get('p', '1')) || 1)
  const size = Number(q.get('size', '20')) || 20
  const type = q.get('type')
  const st = q.get('status') as '' | SystemTask['status']
  const hist = useLoad(() => api.taskHistory({ page, pageSize: size, type: type || undefined, status: st || undefined }), [api, page, size, type, st])
  const [open, setOpen] = useState<SystemTask | null>(null)
  const [busy, setBusy] = useState(false)
  const rows = hist.data?.items ?? []
  const total = hist.data?.total ?? 0
  const filtered = !!(type || st)

  useEffect(() => {
    if (!hist.loading && !hist.error && total > 0 && !rows.length && page > 1) q.set({ p: Math.max(1, Math.ceil(total / size)) }, false)
  }, [hist.loading, hist.error, total, rows.length, page, size, q])

  const clean = async () => {
    const ok = await confirm({
      title: '清理任务历史',
      body: `删除所有页中符合当前筛选（${type ? taskLabel(type) : '全部类型'} · ${st ? TASK_STATUS[st]?.[0] : '全部状态'}）的已完成任务？活动任务以及每类任务最近一次运行会保留，用于调度。此操作无法撤销。`,
      danger: true, confirmText: '删除',
    })
    if (!ok) return
    setBusy(true)
    try { const n = await api.deleteTaskHistory({ type: type || undefined, status: st || undefined }); toast(`已删除 ${n} 条历史系统任务${demoTag(mode)}`); q.set({ p: '' }, false); void hist.reload() }
    catch (e) { toast(errMsg(e, '清理失败'), 'err') } finally { setBusy(false) }
  }
  const dur = (t: SystemTask) => (t.status === 'running' || t.status === 'pending' ? '进行中' : fmtMs((t.updated_at - t.created_at) * 1000))
  const json = (v?: Record<string, unknown>) => (v && Object.keys(v).length ? JSON.stringify(v, null, 2) : '')

  return (
    <section className="kbq-a-section" aria-labelledby="si-tasks">
      <div className="kbq-a-section-head"><div><h2 id="si-tasks">系统任务历史</h2><p>近期已完成或失败的系统任务运行记录。</p></div></div>
      <div className="card">
        <div className="toolbar" role="search">
          <select className="select" aria-label="任务类型" value={type} onChange={(e) => q.set({ type: e.target.value })}>
            <option value="">全部类型</option>
            {Object.entries(TASK_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select className="select" aria-label="状态" value={st} onChange={(e) => q.set({ status: e.target.value })}>
            <option value="">全部状态</option><option value="succeeded">成功</option><option value="failed">失败</option>
          </select>
          {filtered && <button className="btn btn-sm btn-ghost" onClick={() => q.set({ type: '', status: '' })}>重置筛选</button>}
          <span className="spacer" />
          <button className="btn btn-sm btn-danger" onClick={clean} disabled={busy || hist.loading || !!hist.error || !total}>{busy ? '删除中…' : '清理任务历史'}</button>
          <button className="btn btn-sm btn-ghost" onClick={() => void hist.reload()} aria-label="刷新任务历史"><Icon name="refresh" /></button>
        </div>
        {hist.error ? <ErrorState message={`无法加载系统任务：${hist.error}`} onRetry={() => void hist.reload()} /> : (
          <DataTable label="系统任务历史" rows={rows} loading={hist.loading}
            empty={<Empty title={filtered ? '没有匹配的任务记录' : '暂无历史系统任务'} />}
            cols={[
              { key: 'type', title: '任务', mobile: 'title', render: (r) => <span><b>{taskLabel(r.type)}</b><div className="xs muted mono">{r.type}</div></span> },
              { key: 'status', title: '状态', render: (r) => { const [l, c] = TASK_STATUS[r.status] ?? [r.status, '']; return <span className={`badge ${c}`}>{l}</span> } },
              { key: 'node', title: '执行节点', render: (r) => <span className="mono small">{r.locked_by || '—'}</span> },
              { key: 'start', title: '创建时间', render: (r) => <span title={relTime(r.created_at)}>{dt(r.created_at)}</span> },
              { key: 'dur', title: '耗时', render: (r) => <span className="num">{dur(r)}</span> },
              { key: 'err', title: '错误', mobile: false, render: (r) => <span className={`ellipsis small ${r.error ? 'danger-text' : 'muted'}`} style={{ maxWidth: 260, display: 'inline-block' }}>{r.error || '—'}</span> },
            ]}
            actions={(r) => <button className="btn btn-ghost btn-sm" onClick={() => setOpen(r)}>{r.status === 'failed' ? '错误详情' : '详情'}</button>} />
        )}
        <Pager page={page} size={size} total={total} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open ? `${taskLabel(open.type)} · #${open.id}` : ''} footer={<button className="btn" onClick={() => setOpen(null)}>关闭</button>}>
        {open && <div className="stack">
          <dl className="kv-list">
            <dt>任务 ID</dt><dd className="mono">{open.task_id}</dd>
            <dt>类型</dt><dd className="mono">{open.type}</dd>
            <dt>状态</dt><dd>{TASK_STATUS[open.status]?.[0] ?? open.status}</dd>
            <dt>执行节点</dt><dd className="mono">{open.locked_by || '—'}</dd>
            <dt>创建时间</dt><dd>{dt(open.created_at)}</dd>
            <dt>更新时间</dt><dd>{dt(open.updated_at)}</dd>
            <dt>耗时</dt><dd>{dur(open)}</dd>
          </dl>
          {open.error && <div className="field"><span className="label">错误信息</span><CodeBlock code={open.error} /></div>}
          {json(open.result) && <div className="field"><span className="label">结果</span><CodeBlock code={json(open.result)} lang="json" /></div>}
          {json(open.payload) && <div className="field"><span className="label">参数</span><CodeBlock code={json(open.payload)} lang="json" /></div>}
          {!open.error && !json(open.result) && !json(open.payload) && <p className="small muted">无更多信息。</p>}
        </div>}
      </Dialog>
    </section>
  )
}
