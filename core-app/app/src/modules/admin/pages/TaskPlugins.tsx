/**
 * /task-plugins（role===100）：已安装 / 插件市场 / 运行记录。
 * 对齐 rc.52 features/task-plugins：全局开关 option TaskPluginEnabled（关闭需确认，列出自定义插件的渠道与进行中任务），
 * 单个插件启停 POST /api/plugin/task/:key/status，上传 / 版本管理 / 源码查看，市场源与安装更新。
 */
import { useMemo, useState } from 'react'
import { useQueryState, useTitle } from '../../../hooks'
import { DataTable, DemoNote, Empty, PageHead, RowMenu, Seg, Switch, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { TaskPluginListItem } from '../types'
import { PART_LABEL, type PartKey, partsOf, PluginDetail, pricingWarn, RUNTIME_LABEL, SOURCE_LABEL, UploadDialog } from './plugins-detail'
import { MarketplacePanel } from './plugins-market'
import { RunHistoryPanel } from './plugins-runs'
import { demoTag, errMsg, loc, useLoad } from './sys-shared'
import '../admin-sys.css'

type Tab = 'installed' | 'market' | 'runs'
const TABS: [Tab, string][] = [['installed', '已安装'], ['market', '插件市场'], ['runs', '运行记录']]
type PartFilter = 'all' | PartKey
type Row = TaskPluginListItem & { id: string }

export default function TaskPlugins() {
  useTitle('插件')
  const { api, mode } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const q = useQueryState()
  const tab = (TABS.some(([k]) => k === q.get('tab')) ? q.get('tab') : 'installed') as Tab
  const plugins = useLoad(() => api.listPlugins(), [api])
  const master = useLoad(() => api.getPluginsEnabled(), [api])
  const [part, setPart] = useState<PartFilter>('all')
  const [kw, setKw] = useState('')
  const [busy, setBusy] = useState('')
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [upload, setUpload] = useState<{ key?: string } | null>(null)

  const all = plugins.data ?? []
  const rows: Row[] = useMemo(() => all
    .filter((p) => (part === 'all' || partsOf(p).includes(part)) && (!kw.trim() || `${p.meta.name} ${p.meta.key} ${p.meta.author?.name ?? ''}`.toLowerCase().includes(kw.trim().toLowerCase())))
    .map((p) => ({ ...p, id: p.meta.key })), [all, part, kw])
  const detail = detailKey ? all.find((p) => p.meta.key === detailKey) : undefined

  const setMaster = async (on: boolean) => {
    if (!on) {
      const custom = all.filter((p) => p.source !== 'factory')
      const ok = await confirm({
        title: '停用插件任务与渠道？',
        body: <div className="stack-sm">
          <span>插件任务与渠道立即停止，未完成的任务在超时后结束。请求处理继续运行。</span>
          {custom.length > 0 && <ul style={{ margin: 0, paddingLeft: 20 }}>{custom.map((p) => <li key={p.meta.key}>{p.meta.name}（{p.meta.key}）：{p.channel_count} 个渠道，{p.in_flight_count} 个进行中任务</li>)}</ul>}
        </div>,
        danger: true, confirmText: '停用',
      })
      if (!ok) return
    }
    setBusy('*')
    try { await api.setPluginsEnabled(on); master.setData(on); toast(`插件设置已更新${demoTag(mode)}`) }
    catch (e) { toast(errMsg(e), 'err') } finally { setBusy('') }
  }
  const toggle = async (p: TaskPluginListItem, on: boolean) => {
    if (!on && (p.channel_count || p.in_flight_count) && !(await confirm({
      title: `停用「${p.meta.name}」`,
      body: `该插件正被 ${p.channel_count} 个渠道使用，有 ${p.in_flight_count} 个进行中任务。停用后这些渠道立即停止服务，任务在超时后结束。${p.source === 'override_over_factory' ? '同名内置插件将恢复使用。' : ''}`,
      danger: true, confirmText: '停用',
    }))) return
    setBusy(p.meta.key)
    try {
      const n = await api.setPluginStatus(p.meta.key, on, !on && (p.channel_count || p.in_flight_count) ? { cascade: true } : undefined)
      toast(`已${on ? '启用' : '停用'}「${p.meta.name}」${pricingWarn(n)}${demoTag(mode)}`, n?.pricing_issues?.length ? 'warn' : 'ok')
      await plugins.reload()
    } catch (e) { toast(errMsg(e), 'err') } finally { setBusy('') }
  }

  return (
    <>
      <PageHead title="插件" desc="管理服务端插件：任务、渠道、登录与请求处理。同 key 的自定义插件会替换内置插件；删除或停用自定义版本后恢复内置插件。请求处理实例在「请求处理」页配置。"
        actions={<>
          <Switch id="tp-master" checked={master.data ?? false} disabled={master.loading || !!master.error || busy !== ''} onChange={setMaster} label="启用插件" />
          {tab === 'installed' && <button className="btn btn-primary" onClick={() => setUpload({})}><Icon name="download" />上传插件</button>}
        </>} />
      {mode === 'demo' && <DemoNote>演示模式：插件、版本与市场为本地示例数据，不会下载、上传或执行任何插件代码；开关与版本操作只修改本地演示状态。</DemoNote>}
      {master.error && <div className="alert alert-warn" role="alert">无法读取插件总开关（TaskPluginEnabled）：{master.error}</div>}
      {master.data === false && <div className="alert alert-warn" role="status">插件总开关已关闭：插件任务与渠道不会运行，请求处理不受影响。</div>}

      <div className="tabs" role="tablist" aria-label="插件视图">
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" id={`tp-tab-${k}`} aria-controls={`tp-panel-${k}`} aria-selected={tab === k} className="tab" onClick={() => q.set({ tab: k === 'installed' ? '' : k })}>{l}{k === 'installed' && all.length ? ` · ${all.length}` : ''}{k === 'runs' && mode === 'live' ? '（不可用）' : ''}</button>)}
      </div>

      <div className="kbq-a-tabpanel" role="tabpanel" id={`tp-panel-${tab}`} aria-labelledby={`tp-tab-${tab}`}>
        {tab === 'installed' && <div className="card">
          <div className="toolbar" role="search">
            <input className="input" type="search" placeholder="搜索名称、标识或作者" aria-label="搜索已安装插件" value={kw} onChange={(e) => setKw(e.target.value)} />
            <Seg label="插件组成" value={part} onChange={setPart} options={[{ value: 'all', label: '全部' }, ...(Object.entries(PART_LABEL) as [PartKey, string][]).map(([value, label]) => ({ value, label }))]} />
            <span className="spacer" />
            <span className="small muted" aria-live="polite">已启用 {all.filter((p) => p.enabled).length} / {all.length}</span>
            <button className="btn btn-sm btn-ghost" onClick={() => void plugins.reload()} aria-label="刷新插件列表"><Icon name="refresh" /></button>
          </div>
          <DataTable label="已安装插件" rows={rows} loading={plugins.loading} error={plugins.error} onRetry={() => void plugins.reload()}
            empty={<Empty title={all.length ? '没有匹配的插件' : '还没有插件'}>{!all.length && <><p>可以上传插件源码，或到插件市场挑选。</p><button className="btn btn-sm" onClick={() => q.set({ tab: 'market' })}>浏览插件市场</button></>}</Empty>}
            cols={[
              { key: 'name', title: '插件', mobile: 'title', render: (p) => <span><b>{loc(p.meta.name_i18n, p.meta.name)}</b><div className="xs muted mono">{p.meta.key}</div></span> },
              { key: 'parts', title: '组成', render: (p) => <span className="row-wrap">{partsOf(p).map((k) => <span key={k} className="badge badge-outline">{PART_LABEL[k]}</span>)}</span> },
              { key: 'ver', title: '版本', render: (p) => <span className="mono small">v{p.meta.version}</span> },
              { key: 'src', title: '来源', render: (p) => <span className="small">{SOURCE_LABEL[p.source] ?? p.source}</span> },
              { key: 'rt', title: '运行状态', render: (p) => { const [l, c] = RUNTIME_LABEL[p.runtime_status] ?? [p.runtime_status, '']; return <span className={`badge ${c}`} title={p.runtime_error}>{l}</span> } },
              { key: 'use', title: '渠道 / 进行中', mobile: false, render: (p) => <span className="num small">{p.channel_count} / {p.in_flight_count}</span> },
              { key: 'on', title: '启用', render: (p) => <Switch checked={p.enabled} disabled={busy !== ''} onChange={(v) => toggle(p, v)} label={<span className="sr-only">启用 {p.meta.name}</span>} /> },
            ]}
            actions={(p) => <>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetailKey(p.meta.key)}>详情</button>
              <RowMenu label={`${p.meta.name} 更多操作`} items={[
                { label: '上传新版本', onClick: () => setUpload({ key: p.meta.key }) },
                { label: '在市场中查看更新', onClick: () => q.set({ tab: 'market' }) },
              ]} />
            </>} />
        </div>}
        {tab === 'market' && <MarketplacePanel installed={all} onChanged={() => void plugins.reload()} notify={toast} />}
        {tab === 'runs' && <RunHistoryPanel plugins={all} notify={toast} />}
      </div>

      {detail && <PluginDetail key={detail.meta.key} plugin={detail} onClose={() => setDetailKey(null)} onChanged={() => void plugins.reload()} onUpload={(key) => setUpload({ key })} notify={toast} />}
      {upload && <UploadDialog initialKey={upload.key} onClose={() => setUpload(null)} onInstalled={() => { setUpload(null); void plugins.reload() }} notify={toast} />}
    </>
  )
}
