/**
 * 插件详情抽屉（概览 / 版本 / 源码）与上传对话框（文件或 https 地址）。对齐 rc.52 task-plugins：
 * 上传 = POST /api/plugin/task { source, remark }；版本激活 / 删除；源码只读查看。
 */
import { useState } from 'react'
import { dt } from '../../../lib/format'
import { CodeBlock, Dialog, Drawer, Empty, ErrorState, Field, Loading, Seg, useConfirm } from '../../../components/ui'
import { useAdmin } from '../context'
import type { TaskPluginListItem, TaskPluginParts, TaskPluginPricingNotice, TaskPluginRecord } from '../types'
import { demoTag, errMsg, isHttpsUrl, loc, useLoad } from './sys-shared'
import { SourceDiff } from './plugins-docs'

type Notify = (text: string, kind?: 'ok' | 'err' | 'warn') => void

export const SOURCE_LABEL: Record<TaskPluginListItem['source'], string> = { factory: '内置', override: '自定义', override_over_factory: '自定义（覆盖内置）' }
export const RUNTIME_LABEL: Record<TaskPluginListItem['runtime_status'], [string, string]> = {
  registered: ['运行中', 'badge-ok'],
  compile_failed: ['编译失败', 'badge-danger'],
  disabled: ['已停用', ''],
  disabled_fallback: ['已停用（回落内置）', 'badge-warn'],
  not_registered: ['未注册', 'badge-warn'],
}
export type PartKey = 'task' | 'provider' | 'login' | 'transform'
export const PART_LABEL: Record<PartKey, string> = { task: '任务', provider: '渠道', login: '登录', transform: '请求处理' }
/** 旧服务端不返回 parts：缺 task 视为任务插件 */
export const partsOf = (p: TaskPluginParts): PartKey[] =>
  (['task', 'provider', 'login', 'transform'] as PartKey[]).filter((k) => (k === 'task' ? p.task !== false && (p.task || !(p.provider || p.login || p.transform)) : !!p[k]))

export function pricingWarn(n: TaskPluginPricingNotice | null | undefined): string {
  const list = n?.pricing_issues ?? []
  return list.length ? `；注意：${list.length} 个模型缺少定价（${list.slice(0, 3).map((x) => x.model).join('、')}${list.length > 3 ? ' 等' : ''}），请到模型定价中补充` : ''
}

type Tab = 'overview' | 'versions' | 'source' | 'diff' | 'sandbox'

/** rc.52 plugin-sandbox.tsx 的钩子列表；带点号的为 hook.member */
const SANDBOX_HOOKS = ['resolveRequest', 'buildSubmitRequest', 'parseSubmitResponse', 'extractUsage', 'extractUsageOnSubmit', 'extractUsageOnComplete',
  'buildQueryRequest', 'parseTaskResult', 'buildBatchQueryRequest', 'parseBatchResult', 'buildContentRequest', 'renderers.openai_video']

/** 版本源码对比：所选历史版本 → 当前版本（原版 detail sheet 的 diff 页签） */
function VersionDiff({ pluginKey, versions, current }: { pluginKey: string; versions: TaskPluginRecord[]; current: string }) {
  const { api } = useAdmin()
  const others = versions.filter((v) => v.version !== current)
  const [cmp, setCmp] = useState('')
  const pair = useLoad(() => (cmp ? Promise.all([api.getPlugin(pluginKey, cmp), api.getPlugin(pluginKey)]) : Promise.resolve(null)), [api, pluginKey, cmp])
  if (!others.length) return <Empty title="只有一个版本，没有可对比的历史版本" />
  return (
    <div className="stack">
      <Field label="对比版本" htmlFor="pd-cmp" hint={`显示所选版本到当前版本 v${current} 的逐行差异，在浏览器内计算。`}>
        <select id="pd-cmp" className="select" value={cmp} onChange={(e) => setCmp(e.target.value)}>
          <option value="">选择要对比的版本</option>
          {others.map((v) => <option key={v.id} value={v.version}>v{v.version}{v.remark ? ` · ${v.remark}` : ''}</option>)}
        </select>
      </Field>
      {!cmp ? <p className="small muted">选择一个版本开始对比。</p>
        : pair.error ? <ErrorState message={pair.error} onRetry={() => void pair.reload()} />
        : pair.loading || !pair.data ? <Loading rows={4} />
        : <SourceDiff before={pair.data[0].source} after={pair.data[1].source} beforeLabel={`v${cmp}`} afterLabel={`v${current}（当前）`} />}
    </div>
  )
}

/** 插件沙箱：POST /api/plugin/task/:key/dryrun { hook, member?, args }，由服务端执行；浏览器内不运行插件代码 */
function Sandbox({ pluginKey }: { pluginKey: string }) {
  const { api, mode } = useAdmin()
  const [hook, setHook] = useState('buildSubmitRequest')
  const [args, setArgs] = useState('[{}]')
  const [err, setErr] = useState('')
  const [out, setOut] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    let parsed: unknown
    try { parsed = JSON.parse(args) } catch { setErr('参数不是合法的 JSON'); return }
    if (!Array.isArray(parsed)) { setErr('参数必须是 JSON 数组'); return }
    setErr(''); setBusy(true)
    const dot = hook.indexOf('.')
    try {
      const r = await api.dryRunPluginHook(pluginKey, { hook: dot < 0 ? hook : hook.slice(0, dot), member: dot < 0 ? undefined : hook.slice(dot + 1), args: parsed })
      setOut(JSON.stringify(r, null, 2))
    } catch (e) { setOut(JSON.stringify({ error: errMsg(e, '试运行失败') }, null, 2)) } finally { setBusy(false) }
  }
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>在服务端沙箱中单独调用插件的一个钩子，查看返回值。{mode === 'demo' ? '演示模式不执行插件代码，运行会如实返回错误。' : '不会写入任务或扣费，但插件可能访问其声明的外部地址。'}</p>
      <Field label="钩子" htmlFor="pd-hook">
        <select id="pd-hook" className="select mono" value={hook} onChange={(e) => setHook(e.target.value)}>{SANDBOX_HOOKS.map((h) => <option key={h} value={h}>{h}</option>)}</select>
      </Field>
      <Field label="参数（JSON 数组）" htmlFor="pd-args" error={err} hint="按钩子的参数顺序填写，例如 [{}]。">
        <textarea id="pd-args" className="textarea mono" rows={8} spellCheck={false} value={args} onChange={(e) => { setArgs(e.target.value); setErr('') }} aria-invalid={!!err} />
      </Field>
      <div><button className="btn btn-primary btn-sm" disabled={busy} onClick={run}>{busy ? '运行中…' : '运行试运行'}</button></div>
      {out && <div aria-live="polite"><div className="small" style={{ fontWeight: 600, marginBottom: 4 }}>试运行结果</div><CodeBlock code={out} lang="json" /></div>}
    </div>
  )
}

export function PluginDetail({ plugin, onClose, onChanged, onUpload, notify }: {
  plugin: TaskPluginListItem
  onClose: () => void
  onChanged: () => void
  onUpload: (key: string) => void
  notify: Notify
}) {
  const { api, mode } = useAdmin()
  const confirm = useConfirm()
  const key = plugin.meta.key
  const [tab, setTab] = useState<Tab>('overview')
  const vers = useLoad(() => (plugin.source === 'factory' ? Promise.resolve<TaskPluginRecord[]>([]) : api.pluginVersions(key)), [api, key, plugin.source])
  const [srcVer, setSrcVer] = useState('')
  const detail = useLoad(() => (tab === 'source' ? api.getPlugin(key, srcVer || undefined) : Promise.resolve(null)), [api, key, tab, srcVer])
  const [busy, setBusy] = useState('')

  const activate = async (v: TaskPluginRecord) => {
    if (!(await confirm({ title: `切换到 v${v.version}`, body: `「${plugin.meta.name}」将改用 v${v.version} 处理新的请求与任务。`, confirmText: '切换' }))) return
    setBusy(v.version)
    try { const n = await api.activatePluginVersion(key, v.version); notify(`已切换到 v${v.version}${pricingWarn(n)}${demoTag(mode)}`, n?.pricing_issues?.length ? 'warn' : 'ok'); void vers.reload(); onChanged() }
    catch (e) { notify(errMsg(e, '切换失败'), 'err') } finally { setBusy('') }
  }
  const remove = async (v: TaskPluginRecord) => {
    const last = (vers.data ?? []).length === 1
    const fallback = plugin.source === 'override_over_factory'
    const ok = await confirm({
      title: last ? `删除「${plugin.meta.name}」` : `删除版本 v${v.version}`,
      body: last ? (fallback ? '删除后恢复使用同名内置插件。' : '这是唯一的版本，删除后插件被移除，使用它的渠道与请求处理实例将失效。此操作无法撤销。') : v.active ? '这是当前版本，删除后会自动切换到其余版本中最新的一个。' : '删除该历史版本，此操作无法撤销。',
      danger: true, confirmText: '删除', typeToConfirm: last && !fallback ? key : undefined,
    })
    if (!ok) return
    setBusy(v.version)
    try {
      let n: TaskPluginPricingNotice | null
      try { n = await api.deletePluginVersion(key, v.version) }
      catch (e) {
        const force = await confirm({ title: '插件仍在使用', body: <>{errMsg(e)}<br />强制删除会让这些渠道立即失效，进行中的任务在超时后结束。</>, danger: true, confirmText: '强制删除' })
        if (!force) return
        n = await api.deletePluginVersion(key, v.version, true)
      }
      notify(`已删除 v${v.version}${pricingWarn(n)}${demoTag(mode)}`, n?.pricing_issues?.length ? 'warn' : 'ok')
      if (last) onClose(); else void vers.reload()
      onChanged()
    } catch (e) { notify(errMsg(e, '删除失败'), 'err') } finally { setBusy('') }
  }

  const m = plugin.meta
  const [rl, rc] = RUNTIME_LABEL[plugin.runtime_status] ?? [plugin.runtime_status, '']
  return (
    <Drawer open onClose={onClose} title={`${loc(m.name_i18n, m.name)} · v${m.version}`}
      footer={<><button className="btn" onClick={() => onUpload(key)}>上传新版本</button><button className="btn" onClick={onClose}>关闭</button></>}>
      <div className="tabs" role="tablist" aria-label="插件详情">
        {([['overview', '概览'], ['versions', '版本'], ['source', '源码'], ...(plugin.source !== 'factory' ? [['diff', '源码对比']] : []), ...(partsOf(plugin).includes('task') ? [['sandbox', '沙箱']] : [])] as [Tab, string][]).map(([k, l]) =>
          <button key={k} type="button" role="tab" id={`pd-tab-${k}`} aria-controls={`pd-panel-${k}`} className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="kbq-a-tabpanel" role="tabpanel" id={`pd-panel-${tab}`} aria-labelledby={`pd-tab-${tab}`}>
        {tab === 'overview' && <div className="stack">
          {loc(m.description) && <p className="text-2" style={{ margin: 0 }}>{loc(m.description)}</p>}
          {plugin.runtime_error && <div className="alert alert-danger" role="alert"><div><strong>{rl}</strong><div className="small mono">{plugin.runtime_error}</div></div></div>}
          <dl className="kv-list">
            <dt>标识</dt><dd className="mono">{m.key}</dd>
            <dt>组成</dt><dd><span className="row-wrap">{partsOf(plugin).map((k) => <span key={k} className="badge badge-outline">{PART_LABEL[k]}</span>)}</span></dd>
            <dt>版本</dt><dd className="mono">v{m.version}（API v{m.apiVersion}）</dd>
            <dt>作者</dt><dd>{m.author?.url ? <a href={m.author.url} target="_blank" rel="noreferrer noopener">{m.author.name}</a> : m.author?.name || '—'}</dd>
            <dt>来源</dt><dd>{SOURCE_LABEL[plugin.source] ?? plugin.source}{plugin.factory_meta && plugin.source === 'override_over_factory' && <span className="xs muted">（内置版本 v{plugin.factory_meta.version}）</span>}</dd>
            <dt>运行状态</dt><dd><span className={`badge ${rc}`}>{rl}</span></dd>
            <dt>使用情况</dt><dd>{plugin.channel_count} 个渠道 · {plugin.in_flight_count} 个进行中任务</dd>
            {m.models?.length ? <><dt>模型</dt><dd className="mono small">{m.models.join(', ')}</dd></> : null}
            {plugin.transform_hooks?.length ? <><dt>处理阶段</dt><dd className="mono small">{plugin.transform_hooks.join(' → ')}</dd></> : null}
            {plugin.skipped_routes?.length ? <><dt>仅前缀路由</dt><dd className="mono small">{plugin.skipped_routes.join('；')}</dd></> : null}
            <dt>源码哈希</dt><dd className="mono xs">{plugin.source_hash || '—'}</dd>
            {plugin.remark && <><dt>备注</dt><dd>{plugin.remark}</dd></>}
            {m.website && <><dt>主页</dt><dd><a href={m.website} target="_blank" rel="noreferrer noopener">{m.website}</a></dd></>}
          </dl>
        </div>}
        {tab === 'versions' && (plugin.source === 'factory'
          ? <p className="small muted">内置插件没有上传版本。上传同 key 的插件可以覆盖内置版本，删除自定义版本后恢复内置版本。</p>
          : vers.error ? <ErrorState message={vers.error} onRetry={() => void vers.reload()} />
          : vers.loading && !vers.data ? <Loading rows={2} />
          : !vers.data?.length ? <Empty title="没有版本记录" />
          : <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="版本列表">
              {vers.data.map((v) => <li key={v.id} className="card card-pad">
                <div className="row-wrap" style={{ alignItems: 'center' }}>
                  <b className="mono">v{v.version}</b>{v.active && <span className="badge badge-ok">当前</span>}{!v.enabled && <span className="badge">已停用</span>}
                  <span className="spacer" />
                  {!v.active && <button className="btn btn-sm" disabled={busy !== ''} onClick={() => activate(v)}>{busy === v.version ? '切换中…' : '切换到此版本'}</button>}
                  <button className="btn btn-sm btn-ghost" onClick={() => { setSrcVer(v.version); setTab('source') }}>查看源码</button>
                  <button className="btn btn-sm btn-ghost danger-text" disabled={busy !== ''} onClick={() => remove(v)}>删除</button>
                </div>
                <div className="xs muted">上传于 {dt(v.created_at)} · API v{v.api_version}{v.remark ? ` · ${v.remark}` : ''}</div>
              </li>)}
            </ul>)}
        {tab === 'source' && <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>只读查看{srcVer ? ` v${srcVer}` : '当前版本'}源码。{srcVer && <button className="btn btn-ghost btn-sm" onClick={() => setSrcVer('')}>查看当前版本</button>}</p>
          {detail.error ? <ErrorState message={detail.error} onRetry={() => void detail.reload()} /> : detail.loading || !detail.data ? <Loading rows={4} /> : <CodeBlock code={detail.data.source || '// 无源码'} lang="js" />}
        </div>}
        {tab === 'diff' && (vers.error ? <ErrorState message={vers.error} onRetry={() => void vers.reload()} /> : !vers.data ? <Loading rows={2} /> : <VersionDiff pluginKey={key} versions={vers.data} current={m.version} />)}
        {tab === 'sandbox' && <Sandbox pluginKey={key} />}
      </div>
    </Drawer>
  )
}

const MAX_SOURCE = 1024 * 1024
const EXT = ['.js', '.mjs']
const metaPick = (src: string, k: string) => src.match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`))?.[1]

export function UploadDialog({ initialKey, onClose, onInstalled, notify }: {
  initialKey?: string
  onClose: () => void
  onInstalled: () => void
  notify: Notify
}) {
  const { api, mode } = useAdmin()
  const [via, setVia] = useState<'file' | 'url'>('file')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [remark, setRemark] = useState('')
  const [trust, setTrust] = useState(false)
  const [e, setE] = useState<{ src?: string; remark?: string; trust?: string }>({})
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const er: typeof e = {}
    if (via === 'url') { if (!url.trim()) er.src = '请输入插件源码地址'; else if (!isHttpsUrl(url)) er.src = '仅支持 https:// 地址' }
    else if (!file) er.src = '请选择插件源码文件'
    else if (!EXT.some((x) => file.name.toLowerCase().endsWith(x))) er.src = `仅支持 ${EXT.join(' / ')} 文件`
    else if (file.size > MAX_SOURCE) er.src = '文件不能超过 1 MB'
    else if (file.size === 0) er.src = '文件为空'
    if (remark.length > 200) er.remark = '备注最多 200 字'
    if (!trust) er.trust = '请确认插件来源可信'
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true); setFail('')
    try {
      const source = via === 'url' ? await api.fetchPluginSource(url.trim()) : await (file as File).text()
      if (!source.trim()) throw new Error('源码为空')
      if (source.length > MAX_SOURCE) throw new Error('源码不能超过 1 MB')
      const k = metaPick(source, 'key')
      if (initialKey && k && k !== initialKey) throw new Error(`源码中的 meta.key 为「${k}」，与要更新的插件「${initialKey}」不一致`)
      const d = await api.uploadPlugin({ source, remark: remark.trim() })
      notify(`已上传「${d.meta.name}」v${d.meta.version}${demoTag(mode)}`)
      onInstalled()
    } catch (x) { setFail(errMsg(x, '上传失败')) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title={initialKey ? `上传新版本 · ${initialKey}` : '上传插件'}
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '上传中…' : '上传'}</button></>}>
      <div className="stack">
        <div className="alert alert-warn" role="note">插件代码在服务端运行，可读取经过它的请求，并访问其声明的外部地址。只上传来源可信的插件。同 key 的插件会成为新版本，同名内置插件会被覆盖。</div>
        <Seg label="来源" value={via} onChange={(v) => { setVia(v); setE({}) }} options={[{ value: 'file', label: '本地文件' }, { value: 'url', label: '从 URL 读取' }]} />
        {via === 'url'
          ? <Field label="源码地址" htmlFor="pu-url" required error={e.src} hint="浏览器直接读取该 https 地址上的 JS 文件，对方需允许跨域访问。">
              <input id="pu-url" className="input mono" type="url" inputMode="url" placeholder="https://example.com/plugin.js" value={url} onChange={(x) => { setUrl(x.target.value); setE({ ...e, src: undefined }) }} aria-invalid={!!e.src} data-autofocus />
            </Field>
          : <Field label="源码文件" htmlFor="pu-file" required error={e.src} hint={`支持 ${EXT.join(' / ')}，不超过 1 MB。文件只在本机读取后提交。`}>
              <input id="pu-file" className="input" type="file" accept={EXT.join(',')} onChange={(x) => { setFile(x.target.files?.[0] ?? null); setE({ ...e, src: undefined }) }} aria-invalid={!!e.src} />
            </Field>}
        <Field label="备注" htmlFor="pu-remark" error={e.remark} hint="可选，例如版本说明。">
          <input id="pu-remark" className="input" value={remark} onChange={(x) => setRemark(x.target.value)} aria-invalid={!!e.remark} />
        </Field>
        <label className="check"><input type="checkbox" checked={trust} onChange={(x) => { setTrust(x.target.checked); setE({ ...e, trust: undefined }) }} aria-invalid={!!e.trust} /><span>我已确认该插件来源可信</span></label>
        {e.trust && <div className="err" role="alert">{e.trust}</div>}
        {fail && <div className="alert alert-danger" role="alert"><div><strong>上传未完成</strong><div className="small">{fail}</div></div></div>}
        {mode === 'demo' && <p className="small muted">演示模式不会读取外部地址，也不会保存或执行上传的代码。</p>}
      </div>
    </Dialog>
  )
}
