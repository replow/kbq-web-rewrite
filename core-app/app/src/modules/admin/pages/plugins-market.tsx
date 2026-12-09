/**
 * 插件市场：选择市场源 → 浏览器读取索引 JSON → 安装审阅对话框（详情/能力/使用说明/版本差异/源码/更新日志）→ 安装或更新
 * （下载源码、校验 sha256、POST /api/plugin/task）；「检查更新」打开独立的批量更新对话框（plugins-review.tsx）。
 * 市场源管理：GET / PUT /api/plugin/task/marketplace/sources（整表替换）。
 */
import { useEffect, useMemo, useState } from 'react'
import { Dialog, Empty, ErrorState, Field, Loading, useConfirm } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { MarketplaceIndexVersion, MarketplacePlugin, MarketplaceSource, TaskPluginListItem } from '../types'
import { PART_LABEL, partsOf } from './plugins-detail'
import { getUpdates, InstallDialog, UpdatesDialog } from './plugins-review'
import { demoTag, errMsg, isHttpsUrl, loc, useLoad } from './sys-shared'

type Notify = (text: string, kind?: 'ok' | 'err' | 'warn') => void

/** 简单语义化版本比较：a>b → 1 */
function cmpVer(a: string, b: string) {
  const pa = a.replace(/^v/, '').split(/[.-]/), pb = b.replace(/^v/, '').split(/[.-]/)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number(pa[i] ?? 0), y = Number(pb[i] ?? 0)
    if (Number.isFinite(x) && Number.isFinite(y)) { if (x !== y) return x > y ? 1 : -1 }
    else if ((pa[i] ?? '') !== (pb[i] ?? '')) return (pa[i] ?? '') > (pb[i] ?? '') ? 1 : -1
  }
  return 0
}

export function MarketplacePanel({ installed, onChanged, notify }: { installed: TaskPluginListItem[]; onChanged: () => void; notify: Notify }) {
  const { api, mode } = useAdmin()
  const sources = useLoad(() => api.listSources(), [api])
  const [src, setSrc] = useState('')
  useEffect(() => { if (!src && sources.data?.length) setSrc(sources.data[0].index_url) }, [src, sources.data])
  const index = useLoad(() => (src ? api.fetchMarketplaceIndex(src) : Promise.resolve(null)), [api, src])
  const [kw, setKw] = useState('')
  const [manage, setManage] = useState(false)

  const byKey = useMemo(() => new Map(installed.map((p) => [p.meta.key, p])), [installed])
  const revoked = new Set((index.data?.revoked ?? []).map((r) => r.sha256))
  const items = (index.data?.plugins ?? []).filter((m) => !kw.trim() || `${m.name} ${m.key} ${m.author?.login ?? ''} ${loc(m.description)}`.toLowerCase().includes(kw.trim().toLowerCase()))
  const [target, setTarget] = useState<MarketplacePlugin | null>(null)
  const [showUpdates, setShowUpdates] = useState(false)
  const updates = useMemo(() => (index.data ? getUpdates(index.data, installed) : []), [index.data, installed])
  const readyUpdates = updates.filter((u) => !u.skip).length
  const source = (sources.data ?? []).find((s) => s.index_url === src)

  const install = (m: MarketplacePlugin) => {
    const v: MarketplaceIndexVersion | undefined = m.versions.find((x) => x.version === m.latest) ?? m.versions[0]
    if (!v) { notify('索引中没有可安装的版本', 'err'); return }
    if (v.sha256 && revoked.has(v.sha256)) { notify('该版本已被市场下架，不能安装', 'err'); return }
    setTarget(m)
  }

  return (
    <div className="stack">
      <div className="toolbar" role="search" style={{ padding: 0 }}>
        <select className="select" aria-label="市场源" value={src} onChange={(e) => setSrc(e.target.value)} disabled={!sources.data?.length}>
          {!sources.data?.length && <option value="">没有市场源</option>}
          {(sources.data ?? []).map((s) => <option key={s.index_url} value={s.index_url}>{s.name}</option>)}
        </select>
        <input className="input" type="search" placeholder="搜索插件名称、标识或作者" aria-label="搜索市场插件" value={kw} onChange={(e) => setKw(e.target.value)} />
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => setShowUpdates(true)} disabled={!index.data || !source}>检查更新{readyUpdates ? `（${readyUpdates}）` : ''}</button>
        <button className="btn btn-sm" onClick={() => setManage(true)}><Icon name="settings" />市场源</button>
        <button className="btn btn-sm btn-ghost" onClick={() => void index.reload()} aria-label="刷新市场索引" disabled={!src}><Icon name="refresh" /></button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{mode === 'demo' ? '演示模式：索引为本地示例，安装与更新会被如实拒绝，不会下载任何代码。' : '市场索引与插件源码由浏览器直接从市场源读取，需对方允许跨域访问。'}</p>
      {sources.error ? <ErrorState message={`无法加载市场源：${sources.error}`} onRetry={() => void sources.reload()} />
        : !sources.loading && !sources.data?.length ? <Empty title="还没有市场源"><button className="btn btn-sm btn-primary" onClick={() => setManage(true)}>添加市场源</button></Empty>
        : index.error ? <ErrorState message={`无法读取市场索引：${index.error}`} onRetry={() => void index.reload()} />
        : (index.loading || sources.loading) && !index.data ? <Loading rows={3} />
        : !items.length ? <Empty title={index.data?.plugins.length ? '没有匹配的插件' : '该市场暂无插件'} />
        : <ul className="kbq-a-market" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="市场插件">
            {items.map((m) => {
              const local = byKey.get(m.key)
              const canUpdate = !!local && local.source !== 'factory' && cmpVer(m.latest, local.meta.version) > 0
              const overFactory = !!local && local.source === 'factory'
              return (
                <li key={m.key} className="card">
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0, flex: 1 }}><h3>{m.name}{m.recommended && <> <span className="badge badge-info">推荐</span></>}</h3><div className="xs muted mono">{m.key} · v{m.latest}</div></div>
                  </div>
                  <div className="row-wrap">{partsOf(m).map((k) => <span key={k} className="badge badge-outline">{PART_LABEL[k]}</span>)}</div>
                  <p className="desc" style={{ margin: 0 }}>{loc(m.description) || '—'}</p>
                  <div className="foot">
                    <span className="xs muted">{m.author?.login ?? '未知作者'}{m.installs30d ? ` · 近 30 天 ${m.installs30d} 次安装` : ''}</span>
                    <span className="spacer" />
                    {canUpdate
                      ? <button className="btn btn-sm btn-primary" onClick={() => install(m)}>{`更新（当前 v${local!.meta.version}）`}</button>
                      : local && !overFactory
                        ? <><span className="badge badge-ok"><Icon name="check" size={12} />已安装 v{local.meta.version}</span><button className="btn btn-sm btn-ghost" onClick={() => setTarget(m)}>详情</button></>
                        : <button className="btn btn-sm" onClick={() => install(m)} title={overFactory ? '将覆盖同名内置插件' : undefined}>{overFactory ? '安装（覆盖内置）' : '安装'}</button>}
                  </div>
                </li>
              )
            })}
          </ul>}
      {manage && <SourcesDialog initial={sources.data ?? []} onClose={() => setManage(false)}
        onSaved={(list) => { sources.setData(list); if (!list.some((s) => s.index_url === src)) setSrc(list[0]?.index_url ?? ''); setManage(false) }} notify={notify} />}
      {target && source && <InstallDialog source={source} plugin={target} installed={byKey.get(target.key)}
        reviewOnly={!!byKey.get(target.key) && byKey.get(target.key)!.source !== 'factory' && cmpVer(target.latest, byKey.get(target.key)!.meta.version) <= 0}
        onClose={() => setTarget(null)} onInstalled={() => { setTarget(null); onChanged() }} notify={notify} />}
      {showUpdates && source && <UpdatesDialog source={source} updates={updates} onClose={() => setShowUpdates(false)} onChanged={onChanged} notify={notify} />}
    </div>
  )
}

function SourcesDialog({ initial, onClose, onSaved, notify }: { initial: MarketplaceSource[]; onClose: () => void; onSaved: (l: MarketplaceSource[]) => void; notify: Notify }) {
  const { api, mode } = useAdmin()
  const confirm = useConfirm()
  const [list, setList] = useState<MarketplaceSource[]>(initial)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [e, setE] = useState<{ name?: string; url?: string }>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(list) !== JSON.stringify(initial)
  const norm = (s: string) => s.trim().replace(/\/+$/, '')

  const add = () => {
    const er: typeof e = {}
    if (!name.trim()) er.name = '请输入名称'
    else if (name.trim().length > 40) er.name = '名称最多 40 字'
    if (!url.trim()) er.url = '请输入索引地址'
    else if (!isHttpsUrl(url)) er.url = '仅支持 https:// 地址'
    else if (list.some((s) => norm(s.index_url) === norm(url))) er.url = '该地址已存在'
    setE(er)
    if (Object.keys(er).length) return
    setList([...list, { name: name.trim(), index_url: url.trim() }]); setName(''); setUrl('')
  }
  const del = async (s: MarketplaceSource) => {
    if (!(await confirm({ title: `移除市场源「${s.name}」`, body: '移除后不再显示该来源的插件；已安装的插件不受影响。保存后生效。', danger: true, confirmText: '移除' }))) return
    setList(list.filter((x) => x !== s))
  }
  const save = async () => {
    setBusy(true)
    try { const saved = await api.saveSources(list); notify(`已保存市场源${demoTag(mode)}`); onSaved(saved) }
    catch (x) { notify(errMsg(x, '保存失败'), 'err') } finally { setBusy(false) }
  }
  const close = () => { if (dirty && !window.confirm('市场源有未保存的修改，确定关闭？')) return; onClose() }

  return (
    <Dialog open onClose={close} title="市场源" wide footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy || !dirty} onClick={save}>{busy ? '保存中…' : '保存'}</button></>}>
      <div className="stack">
        {!list.length ? <Empty title="没有市场源" /> : (
          <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="市场源列表">
            {list.map((s) => (
              <li key={s.index_url} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                <div style={{ minWidth: 0, flex: 1 }}><div style={{ fontWeight: 500 }}>{s.name}</div><div className="xs muted mono ellipsis">{s.index_url}</div></div>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => del(s)} aria-label={`移除 ${s.name}`}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ fontWeight: 600, marginBottom: 8 }}>添加市场源</legend>
          <div className="form-grid">
            <Field label="名称" htmlFor="ms-name" required error={e.name}><input id="ms-name" className="input" value={name} onChange={(x) => { setName(x.target.value); setE({ ...e, name: undefined }) }} aria-invalid={!!e.name} /></Field>
            <Field label="索引地址" htmlFor="ms-url" required error={e.url} hint="市场索引 JSON 的 https 地址。"><input id="ms-url" className="input mono" type="url" inputMode="url" placeholder="https://example.com/index.json" value={url} onChange={(x) => { setUrl(x.target.value); setE({ ...e, url: undefined }) }} aria-invalid={!!e.url} /></Field>
          </div>
          <div><button className="btn btn-sm" onClick={add}><Icon name="plus" />加入列表</button></div>
        </fieldset>
        {dirty && <p className="small kbq-a-warn" role="status">修改尚未保存。</p>}
      </div>
    </Dialog>
  )
}
