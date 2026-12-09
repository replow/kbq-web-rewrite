/**
 * 市场安装审阅与批量更新（对齐 rc.52 task-plugins/components/{marketplace-install-dialog,marketplace-updates-dialog,
 * marketplace-update-row,marketplace-capabilities} 与 lib/marketplace.getMarketplaceUpdates）。
 * - InstallDialog：选择版本；页签「插件详情（能力 + 使用说明）/ 版本差异 / 完整源码 / 更新日志」；可只读审阅。
 * - UpdatesDialog：列出可更新的已安装插件；被下架、已停用、哈希无法校验、本地代码与发布版本不一致的插件跳过；
 *   「全部更新」前重新读取索引与已安装列表，只应用审阅时看到的版本与哈希，逐个安装并显示进度与结果。
 */
import { useEffect, useMemo, useState } from 'react'
import { CodeBlock, Dialog, Empty, ErrorState, Loading } from '../../../components/ui'
import { useAdmin } from '../context'
import type { MarketplaceIndex, MarketplaceIndexVersion, MarketplacePlugin, MarketplaceSource, TaskPluginListItem } from '../types'
import { PART_LABEL, partsOf, pricingWarn } from './plugins-detail'
import { ChangelogPanel, ReadmeSection, resolveDocUrl, SourceDiff } from './plugins-docs'
import { demoTag, errMsg, loc } from './sys-shared'

type Notify = (text: string, kind?: 'ok' | 'err' | 'warn') => void
const HEX64 = /^[0-9a-f]{64}$/i
const findVer = (p: MarketplacePlugin, v: string) => p.versions.find((x) => x.version === v)
const revokedHash = (idx: MarketplaceIndex, h?: string) => !!h && (idx.revoked ?? []).some((r) => r.sha256.toLowerCase() === h.trim().toLowerCase())

/* ---------------- 能力展示 ---------------- */
const AUTH_ZH: Record<string, string> = { api_key: 'API Key', none: '无', oauth2_jwt: 'OAuth 2.0 服务账号', vertex_oauth: 'OAuth 2.0 服务账号', oauth: 'OAuth 登录' }

export function Capabilities({ plugin, version }: { plugin: MarketplacePlugin; version: MarketplaceIndexVersion }) {
  const rows: [string, string, string][] = [
    ['适用渠道', plugin.channelTypes?.length ? plugin.channelTypes.map((t) => `#${t}`).join('、') : partsOf(plugin).includes('task') ? '任务插件（不绑定渠道类型）' : '索引未声明', '绑定该插件时可用的渠道类型。'],
    ['上游认证', version.auth ? AUTH_ZH[version.auth] ?? version.auth : '索引未声明', '请求上游时的认证方式。'],
    ['默认 API 地址', version.baseUrl || '索引未声明', '渠道未填写 API 地址时使用。'],
    ['额外请求域名', version.allowedHosts === undefined ? '索引未声明' : version.allowedHosts.length ? version.allowedHosts.join('、') : '未声明额外域名', '插件除渠道 API 地址外可能访问的地址。'],
  ]
  return (
    <div className="stack">
      <section className="stack-sm" aria-label="组成">
        <h4 style={{ margin: 0 }}>组成</h4>
        <div className="row-wrap">{partsOf(plugin).map((k) => <span key={k} className="badge badge-outline">{PART_LABEL[k]}</span>)}</div>
      </section>
      <section className="stack-sm" aria-label="支持的模型">
        <h4 style={{ margin: 0 }}>支持的模型</h4>
        {plugin.models?.length ? <div className="row-wrap">{plugin.models.map((m) => <span key={m} className="badge mono">{m}</span>)}</div> : <p className="small muted" style={{ margin: 0 }}>索引未声明</p>}
      </section>
      <section aria-label="连接设置">
        <h4 style={{ margin: '0 0 8px' }}>连接设置</h4>
        <dl className="kv-list">{rows.map(([k, v, hint]) => <span key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd><div className="small" style={{ overflowWrap: 'anywhere' }}>{v}</div><div className="xs muted">{hint}</div></dd></span>)}</dl>
      </section>
      <p className="xs muted" style={{ margin: 0 }}>以上信息来自市场索引，不代表插件代码的实际行为；安装前请审阅源码与版本差异。</p>
    </div>
  )
}

/* ---------------- 安装 / 审阅 ---------------- */
type ITab = 'details' | 'diff' | 'source' | 'changelog'

export function InstallDialog({ source, plugin, installed, initialVersion, reviewOnly, onClose, onInstalled, notify }: {
  source: MarketplaceSource; plugin: MarketplacePlugin; installed?: TaskPluginListItem; initialVersion?: string; reviewOnly?: boolean
  onClose: () => void; onInstalled?: () => void; notify: Notify
}) {
  const { api, mode } = useAdmin()
  const [ver, setVer] = useState(initialVersion ?? plugin.latest)
  const [tab, setTab] = useState<ITab>('details')
  const [trust, setTrust] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const v = findVer(plugin, ver) ?? plugin.versions[0]
  const upgrade = !!installed && installed.source !== 'factory'
  const [code, setCode] = useState<{ target?: string; current?: string; err?: string; loading: boolean }>({ loading: false })

  // 只在需要时读取源码（版本差异 / 完整源码页签）
  useEffect(() => {
    if (tab !== 'diff' && tab !== 'source') return
    let alive = true
    const url = v ? resolveDocUrl(source.index_url, v.path) : null
    setCode({ loading: true })
    Promise.all([
      url ? api.fetchPluginSource(url) : Promise.reject(new Error('索引中的源码地址无效')),
      upgrade && tab === 'diff' ? api.getPlugin(installed!.meta.key).then((d) => d.source) : Promise.resolve(undefined),
    ]).then(([target, current]) => alive && setCode({ target, current, loading: false }), (e) => alive && setCode({ err: errMsg(e, '读取源码失败'), loading: false }))
    return () => { alive = false }
  }, [api, tab, v, source.index_url, upgrade, installed])

  const install = async () => {
    if (!v) return
    if (!trust) { setFail('请先确认已审阅插件来源与代码'); return }
    setBusy(true); setFail('')
    try {
      const d = await api.installMarketplace({ indexUrl: source.index_url, plugin, version: v, remark: `来自 ${source.name}` })
      notify(`${upgrade ? '已更新' : '已安装'}「${d.meta.name}」v${d.meta.version}${demoTag(mode)}`)
      onInstalled?.()
    } catch (e) { setFail(errMsg(e, '安装失败')) } finally { setBusy(false) }
  }

  const tabs: [ITab, string][] = [['details', '插件详情'], ...(upgrade ? [['diff', '版本差异'] as [ITab, string]] : []), ['source', '完整源码'], ['changelog', '更新日志']]
  return (
    <Dialog open wide onClose={onClose} title={reviewOnly ? `审阅「${plugin.name}」` : upgrade ? `更新「${plugin.name}」` : `安装「${plugin.name}」`}
      footer={<><button className="btn" onClick={onClose}>{reviewOnly ? '返回' : '取消'}</button>
        {!reviewOnly && <button className="btn btn-primary" disabled={busy || !v} onClick={install}>{busy ? '安装中…' : upgrade ? `更新到 v${v?.version}` : '安装并启用'}</button>}</>}>
      <div className="stack">
        <div className="small muted">{plugin.key} · 来自 {source.name} · 作者 {plugin.author?.login ?? '未知'}{plugin.repo ? ` · ${plugin.repo}` : ''}</div>
        <div className="row-wrap">
          <label className="small" htmlFor="mi-ver">版本</label>
          <select id="mi-ver" className="select" value={ver} onChange={(e) => setVer(e.target.value)} disabled={reviewOnly}>
            {plugin.versions.map((x) => <option key={x.version} value={x.version}>v{x.version}{x.version === plugin.latest ? '（最新）' : ''}{installed?.meta.version === x.version ? '（当前）' : ''}</option>)}
          </select>
          {upgrade && <span className="small">当前 v{installed!.meta.version} → 安装 v{v?.version}</span>}
        </div>
        {upgrade && !findVer(plugin, installed!.meta.version) && <div className="alert alert-warn" role="note">已安装的版本不在该市场源中，无法确认本地代码来源。</div>}
        {!v?.sha256 && <div className="alert alert-warn" role="note">索引未提供 sha256，无法校验下载内容。</div>}
        <div className="tabs" role="tablist" aria-label="插件审阅">
          {tabs.map(([k, l]) => <button key={k} type="button" role="tab" id={`mi-tab-${k}`} aria-controls={`mi-panel-${k}`} aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>{l}</button>)}
        </div>
        <div role="tabpanel" id={`mi-panel-${tab}`} aria-labelledby={`mi-tab-${tab}`} className="kbq-a-tabpanel">
          {tab === 'details' && v && <div className="stack"><p className="text-2" style={{ margin: 0 }}>{loc(plugin.description) || '—'}</p><ReadmeSection indexUrl={source.index_url} plugin={plugin} version={v} /><Capabilities plugin={plugin} version={v} /></div>}
          {tab === 'changelog' && v && <ChangelogPanel indexUrl={source.index_url} plugin={plugin} version={v} />}
          {(tab === 'diff' || tab === 'source') && (code.loading ? <Loading rows={4} />
            : code.err ? <ErrorState message={code.err} />
            : tab === 'source' ? <CodeBlock code={code.target ?? ''} lang="js" />
            : <SourceDiff before={code.current ?? ''} after={code.target ?? ''} beforeLabel={`已安装 v${installed!.meta.version}`} afterLabel={`v${v?.version}`} />)}
        </div>
        {!reviewOnly && <>
          <div className="alert alert-warn" role="note">插件代码在服务端运行，可访问渠道凭据。安装前请审阅源码与版本差异。安装后立即启用。</div>
          <label className="check"><input type="checkbox" checked={trust} onChange={(e) => { setTrust(e.target.checked); setFail('') }} /><span>我已审阅该插件的来源与代码</span></label>
        </>}
        {fail && <div className="alert alert-danger" role="alert">{fail}</div>}
        {mode === 'demo' && <p className="small muted" style={{ margin: 0 }}>演示模式不下载插件源码，也不安装或执行任何外部代码；使用说明与更新日志为本地示例。</p>}
      </div>
    </Dialog>
  )
}

/* ---------------- 批量更新 ---------------- */
type Skip = 'disabled' | 'revoked' | 'unverified' | 'modified' | 'changed'
const SKIP_ZH: Record<Skip, string> = {
  disabled: '插件已停用', revoked: '该版本已被市场下架', unverified: '缺少可校验的 SHA-256 哈希', modified: '已安装代码与发布版本不一致', changed: '审阅后插件或市场版本发生了变化',
}
export interface MarketUpdate { plugin: MarketplacePlugin; installed: TaskPluginListItem; target: MarketplaceIndexVersion; skip?: Skip }

/** 原版 getMarketplaceUpdates：只在本地字节仍与已发布版本一致时替换 */
export function getUpdates(index: MarketplaceIndex, installed: TaskPluginListItem[]): MarketUpdate[] {
  const byKey = new Map(installed.map((p) => [p.meta.key, p]))
  const out: MarketUpdate[] = []
  for (const plugin of index.plugins) {
    const local = byKey.get(plugin.key)
    if (!local || local.meta.version === plugin.latest) continue
    const current = findVer(plugin, local.meta.version), target = findVer(plugin, plugin.latest)
    if (!current || !target) continue
    let skip: Skip | undefined
    if (revokedHash(index, local.source_hash) || revokedHash(index, target.sha256)) skip = 'revoked'
    else if (!local.enabled) skip = 'disabled'
    else if (![current.sha256, target.sha256, local.source_hash].every((h) => h && HEX64.test(h))) skip = 'unverified'
    else if (local.source_hash.toLowerCase() !== current.sha256!.toLowerCase()) skip = 'modified'
    out.push({ plugin, installed: local, target, skip })
  }
  return out
}

type Result = { status: 'updated'; warn: string } | { status: 'failed'; message: string } | { status: 'skipped'; reason: Skip }

export function UpdatesDialog({ source, updates, onClose, onChanged, notify }: { source: MarketplaceSource; updates: MarketUpdate[]; onClose: () => void; onChanged: () => void; notify: Notify }) {
  const { api, mode } = useAdmin()
  const ready = useMemo(() => updates.filter((u) => !u.skip), [updates])
  const skipped = updates.filter((u) => u.skip)
  const [results, setResults] = useState(new Map<string, Result>())
  const [current, setCurrent] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const [review, setReview] = useState<MarketUpdate | null>(null)
  const [showSkipped, setShowSkipped] = useState(ready.length === 0)

  const runAll = async () => {
    setBusy(true); setErr('')
    try {
      // 列表打开期间版本可能被撤回或停用：只应用审阅时的版本与哈希
      const [index, installed] = await Promise.all([api.fetchMarketplaceIndex(source.index_url), api.listPlugins()])
      const fresh = new Map(getUpdates(index, installed).map((x) => [x.plugin.key, x]))
      for (const item of ready) {
        const key = item.plugin.key
        const next = fresh.get(key)
        let r: Result
        if (!next || next.skip || next.installed.meta.version !== item.installed.meta.version || next.installed.source_hash.toLowerCase() !== item.installed.source_hash.toLowerCase()
          || next.target.version !== item.target.version || next.target.sha256?.toLowerCase() !== item.target.sha256?.toLowerCase()) {
          r = { status: 'skipped', reason: next?.skip ?? 'changed' }
        } else {
          setCurrent(key)
          try { const d = await api.installMarketplace({ indexUrl: source.index_url, plugin: next.plugin, version: next.target, remark: `来自 ${source.name}` }); r = { status: 'updated', warn: pricingWarn(d as unknown as Parameters<typeof pricingWarn>[0]) } }
          catch (e) { r = { status: 'failed', message: errMsg(e, '更新失败') } }
        }
        setResults((m) => new Map(m).set(key, r))
      }
      setDone(true); onChanged()
    } catch (e) { setErr(errMsg(e, '无法重新读取市场索引')) } finally { setBusy(false); setCurrent('') }
  }

  const outs = [...results.values()]
  const nUp = outs.filter((r) => r.status === 'updated').length, nSkip = outs.filter((r) => r.status === 'skipped').length
  useEffect(() => { if (done) notify(`批量更新：${nUp} 个已更新 · ${outs.length - nUp - nSkip} 个失败 · ${skipped.length + nSkip} 个跳过${nUp ? demoTag(mode) : ''}`, nUp === outs.length ? 'ok' : 'warn') }, [done]) // eslint-disable-line react-hooks/exhaustive-deps

  // 审阅时替换为只读安装对话框（不叠加两层模态，Esc 只关闭当前层）；结果状态保留在本组件中
  if (review) return <InstallDialog reviewOnly source={source} plugin={review.plugin} installed={review.installed} initialVersion={review.target.version} onClose={() => setReview(null)} notify={notify} />
  return (
    <Dialog open wide onClose={() => { if (!busy) onClose() }} title={done ? '更新结果' : '更新已安装的插件'}
      footer={<><button className="btn" disabled={busy} onClick={onClose}>{done || !ready.length ? '关闭' : '取消'}</button>
        {!done && ready.length > 0 && <button className="btn btn-primary" disabled={busy} onClick={runAll}>{busy ? '更新中…' : `全部更新（${ready.length}）`}</button>}</>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>来自 {source.name} 的更新。</p>
        {busy && <div aria-live="polite"><progress className="progress" max={ready.length} value={results.size} aria-label="更新进度" style={{ width: '100%' }} /><div className="small">{results.size} / {ready.length}{current ? ` · 正在更新 ${current}` : ''}</div></div>}
        {done && <p role="status" className="small" style={{ fontWeight: 600, margin: 0 }}>{nUp} 个已更新 · {outs.length - nUp - nSkip} 个失败 · {skipped.length + nSkip} 个跳过</p>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
        {!updates.length ? <Empty title="已安装的插件都是最新版本" /> : null}
        {ready.length > 0 && <ul className="kbq-a-updates" aria-label="可更新的插件">
          {ready.map((u) => {
            const r = results.get(u.plugin.key)
            return <li key={u.plugin.key}>
              <div style={{ minWidth: 0, flex: 1 }}><b>{u.plugin.name}</b><div className="xs muted mono">{u.plugin.key}</div></div>
              <span className="mono small">v{u.installed.meta.version} → v{u.target.version}</span>
              <span className="small" style={{ minWidth: 96, textAlign: 'right' }}>
                {!r ? (current === u.plugin.key ? '更新中…' : busy ? '排队中' : <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setReview(u)} aria-label={`审阅 ${u.plugin.name}`}>审阅变更</button>)
                  : r.status === 'updated' ? <span className="kbq-a-ok">已更新</span> : r.status === 'skipped' ? <span className="muted">已跳过</span> : <span className="danger-text">失败</span>}
              </span>
              {r?.status === 'failed' && <div className="xs danger-text" style={{ flexBasis: '100%' }}>{r.message}</div>}
              {r?.status === 'skipped' && <div className="xs muted" style={{ flexBasis: '100%' }}>{SKIP_ZH[r.reason]}</div>}
              {r?.status === 'updated' && r.warn && <div className="xs kbq-a-warn" style={{ flexBasis: '100%' }}>{r.warn.replace(/^；/, '')}</div>}
            </li>
          })}
        </ul>}
        {skipped.length > 0 && <div>
          <button type="button" className="btn btn-sm btn-ghost" aria-expanded={showSkipped} onClick={() => setShowSkipped((x) => !x)}>跳过的插件（{skipped.length}）</button>
          {showSkipped && <ul className="kbq-a-updates" aria-label="跳过的插件">{skipped.map((u) => <li key={u.plugin.key}><span className="mono small" style={{ flex: 1 }}>{u.plugin.key}</span><span className="xs muted">{SKIP_ZH[u.skip!]}</span></li>)}</ul>}
        </div>}
        {!done && ready.length > 0 && <p className="xs muted" style={{ margin: 0 }}>插件可以访问渠道凭据。更新前请审阅源码与差异。{mode === 'demo' ? '演示模式不下载插件代码，更新会如实失败。' : ''}</p>}
      </div>
    </Dialog>
  )
}
