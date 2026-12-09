/**
 * 请求处理：实例编辑抽屉与试运行对话框（对齐 rc.52 request-plugin-instance-editor / request-plugin-dry-run-dialog）。
 * 实例保存由页面以整表 PUT 完成；这里只组装单个实例。
 */
import { useMemo, useState } from 'react'
import { useUnsavedGuard } from '../../../hooks'
import { Dialog, Drawer, Field, Seg, Switch } from '../../../components/ui'
import { useAdmin } from '../context'
import type { Channel, DryRunInput, DryRunResult, RequestInstance, TaskPluginOption } from '../types'
import { buildConfig, ConfigForm, type ConfigDraft, errMsg, initConfigDraft, loc, useLoad } from './sys-shared'

type Scope = 'all' | 'groups' | 'channels'
const SCOPES: { value: Scope; label: string }[] = [{ value: 'all', label: '全部请求' }, { value: 'groups', label: '指定分组' }, { value: 'channels', label: '仅渠道添加' }]

export function useChannels() {
  const { api } = useAdmin()
  return useLoad(async () => (await api.listChannels({ page: 1, pageSize: 100 })).items, [api])
}

export function InstanceEditor({ value, options, groups, models, onClose, onSubmit }: {
  value: RequestInstance | null
  options: TaskPluginOption[]
  groups: string[]
  models: string[]
  onClose: () => void
  /** 抛错 = 保存失败（错误显示在抽屉内） */
  onSubmit: (inst: RequestInstance) => Promise<void>
}) {
  const isNew = !value
  const [pluginKey, setPluginKey] = useState(value?.plugin ?? options[0]?.key ?? '')
  const opt = options.find((o) => o.key === pluginKey)
  const [name, setName] = useState(value?.name ?? (isNew ? loc(options[0]?.name_i18n, options[0]?.name ?? '') : ''))
  const [enabled, setEnabled] = useState(value?.enabled ?? true)
  const [scope, setScope] = useState<Scope>(value ? (value.global ? 'all' : value.groups.length ? 'groups' : 'channels') : 'all')
  const [selGroups, setSelGroups] = useState<string[]>(value?.groups ?? [])
  const [modelScope, setModelScope] = useState<'all' | 'chosen'>(value?.models.length ? 'chosen' : 'all')
  const [selModels, setSelModels] = useState<string[]>(value?.models ?? [])
  const [extraModel, setExtraModel] = useState('')
  const [followPlugin, setFollowPlugin] = useState(!!value?.plugin_scope)
  const prevConfig = value && value.plugin === pluginKey ? value.config : {}
  const [draft, setDraft] = useState<ConfigDraft>(() => initConfigDraft(opt?.configSchema, prevConfig))
  const [e, setE] = useState<Record<string, string>>({})
  const [cfgErr, setCfgErr] = useState<Record<string, string>>({})
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  const touch = () => setDirty(true)
  const modelChoices = useMemo(() => [...new Set([...models, ...selModels])], [models, selModels])

  const pickPlugin = (k: string) => {
    setPluginKey(k); touch(); setFollowPlugin(false)
    const o = options.find((x) => x.key === k)
    setDraft(initConfigDraft(o?.configSchema, value && value.plugin === k ? value.config : {}))
    setCfgErr({})
    if (!name.trim() && o) setName(loc(o.name_i18n, o.name))
  }
  const close = () => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const addModel = () => { const m = extraModel.trim(); if (m && !selModels.includes(m)) { setSelModels([...selModels, m]); touch() } setExtraModel('') }

  const submit = async () => {
    const er: Record<string, string> = {}
    if (!pluginKey) er.plugin = '请选择插件'
    if (!name.trim()) er.name = '请输入名称'
    else if (name.trim().length > 64) er.name = '名称最多 64 字'
    if (!followPlugin && scope === 'groups' && !selGroups.length) er.groups = '至少选择一个分组'
    if (!followPlugin && modelScope === 'chosen' && !selModels.length) er.models = '至少选择一个模型'
    const cfg = buildConfig(opt?.configSchema, draft, prevConfig)
    setE(er); setCfgErr(cfg.errors)
    if (Object.keys(er).length || Object.keys(cfg.errors).length) return
    setBusy(true); setFail('')
    try {
      await onSubmit({
        id: value?.id ?? '', name: name.trim(), plugin: pluginKey, enabled,
        global: scope === 'all', groups: scope === 'groups' ? selGroups : [],
        models: followPlugin ? [] : modelScope === 'chosen' ? selModels : [],
        config: cfg.value,
        plugin_scope: followPlugin ? value?.plugin_scope ?? null : null,
      })
      setDirty(false)
    } catch (x) { setFail(errMsg(x, '保存失败')) } finally { setBusy(false) }
  }

  const missingPlugin = !!value && !opt
  return (
    <Drawer open onClose={close} title={isNew ? '新增请求处理实例' : `编辑实例 · ${value!.name}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy || !opt} onClick={submit}>{busy ? '保存中…' : isNew ? '新增' : '保存'}</button></>}>
      <div className="stack">
        {fail && <div className="alert alert-danger" role="alert">{fail}</div>}
        {!options.length && <div className="alert alert-warn" role="note">没有可用的请求处理插件。请先在「插件」页启用包含请求处理部分的插件。</div>}
        {missingPlugin && <div className="alert alert-warn" role="note">该实例使用的插件「{value!.plugin}」已停用或未安装，请先启用插件或改选其他插件。</div>}
        <Field label="插件" htmlFor="ri-plugin" required error={e.plugin} hint={opt ? loc(opt.description ?? undefined) || undefined : undefined}>
          <select id="ri-plugin" className="select" value={pluginKey} onChange={(x) => pickPlugin(x.target.value)} aria-invalid={!!e.plugin} disabled={!options.length}>
            {(!pluginKey || missingPlugin) && <option value={pluginKey}>{missingPlugin ? `${pluginKey}（不可用）` : '请选择'}</option>}
            {options.map((o) => <option key={o.key} value={o.key}>{loc(o.name_i18n, o.name)}（{o.key}）{o.optional ? ' · 失败时跳过' : ''}</option>)}
          </select>
        </Field>
        <Field label="名称" htmlFor="ri-name" required error={e.name}>
          <input id="ri-name" className="input" value={name} maxLength={80} onChange={(x) => { setName(x.target.value); touch() }} aria-invalid={!!e.name} data-autofocus />
        </Field>
        <Switch checked={enabled} onChange={(v) => { setEnabled(v); touch() }} label="启用" />
        {value?.plugin_scope && <div className="field"><Switch checked={followPlugin} onChange={(v) => { setFollowPlugin(v); touch() }} label="按插件建议的范围运行" />
          <div className="hint">插件建议：模型 {value.plugin_scope.models.join(', ') || '不限'}；渠道类型 {value.plugin_scope.channel_types.join(', ') || '不限'}。关闭后改为下方手动设置的范围。</div></div>}
        <div className="field"><span className="label">作用范围</span>
          <Seg label="作用范围" value={scope} onChange={(v) => { setScope(v); touch() }} options={SCOPES} />
          <div className="hint">{scope === 'channels' ? '实例不自动运行，需在渠道设置中添加。' : '全部请求的实例先运行，其次是请求所属分组的实例，最后是渠道添加的实例。'}</div>
        </div>
        {scope === 'groups' && <div className="field"><span className="label">分组</span>
          {groups.length ? <div className="kbq-a-checklist" role="group" aria-label="选择分组">
            {groups.map((g) => <label key={g} className="check"><input type="checkbox" checked={selGroups.includes(g)} onChange={(x) => { setSelGroups(x.target.checked ? [...selGroups, g] : selGroups.filter((y) => y !== g)); touch() }} /><span className="mono small">{g}</span></label>)}
          </div> : <p className="small muted">暂无分组。</p>}
          {e.groups && <div className="err" role="alert">{e.groups}</div>}
        </div>}
        {!followPlugin && <div className="field"><span className="label">模型</span>
          <Seg label="模型范围" value={modelScope} onChange={(v) => { setModelScope(v); touch() }} options={[{ value: 'all', label: '所有模型' }, { value: 'chosen', label: '指定模型' }]} />
          {modelScope === 'chosen' && <>
            <div className="kbq-a-checklist" role="group" aria-label="选择模型">
              {modelChoices.length ? modelChoices.map((m) => <label key={m} className="check"><input type="checkbox" checked={selModels.includes(m)} onChange={(x) => { setSelModels(x.target.checked ? [...selModels, m] : selModels.filter((y) => y !== m)); touch() }} /><span className="mono small">{m}</span></label>) : <p className="small muted">暂无已启用模型。</p>}
            </div>
            <div className="input-group"><input className="input mono" aria-label="添加其他模型" placeholder="添加其他模型名" value={extraModel} onChange={(x) => setExtraModel(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') { x.preventDefault(); addModel() } }} /><button type="button" className="btn" onClick={addModel}>添加</button></div>
          </>}
          <div className="hint">按客户端请求的模型名匹配。</div>
          {e.models && <div className="err" role="alert">{e.models}</div>}
        </div>}
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ fontWeight: 600, marginBottom: 8 }}>插件配置</legend>
          {opt ? <ConfigForm idPrefix="ri-cfg" schema={opt.configSchema} prev={prevConfig} draft={draft} errors={cfgErr} onChange={(k, v) => { setDraft((d) => ({ ...d, [k]: v })); touch() }} />
            : <p className="small muted">选择插件后显示其配置项。</p>}
        </fieldset>
      </div>
    </Drawer>
  )
}

/* ---------------- 试运行 ---------------- */
const FORMATS: { value: DryRunInput['format']; label: string; model: string }[] = [
  { value: 'openai', label: 'OpenAI Chat Completions', model: 'gpt-4.1-mini' },
  { value: 'openai_responses', label: 'OpenAI Responses', model: 'gpt-4.1-mini' },
  { value: 'claude', label: 'Claude Messages', model: 'claude-sonnet-4-5' },
  { value: 'gemini', label: 'Gemini', model: 'gemini-2.5-flash' },
]
export function dryRunPath(format: string, model: string) {
  if (format === 'openai_responses') return '/v1/responses'
  if (format === 'claude') return '/v1/messages'
  if (format === 'gemini') return `/v1beta/models/${model}:generateContent`
  return '/v1/chat/completions'
}
const PROMPT = '我的邮箱是 alice@example.com，请用三点总结附件中的销售记录。'
function example(format: string, model: string): Record<string, unknown> {
  if (format === 'openai_responses') return { model, instructions: '你是简洁的助手。', input: [{ role: 'user', content: PROMPT }], reasoning: { effort: 'low' } }
  if (format === 'claude') return { model, max_tokens: 1024, system: '你是简洁的助手。', messages: [{ role: 'user', content: PROMPT }] }
  if (format === 'gemini') return { systemInstruction: { parts: [{ text: '你是简洁的助手。' }] }, contents: [{ role: 'user', parts: [{ text: PROMPT }] }], generationConfig: { maxOutputTokens: 1024 } }
  return { model, messages: [{ role: 'system', content: '你是简洁的助手。' }, { role: 'user', content: PROMPT }], stream: false }
}
const pretty = (v: unknown) => JSON.stringify(v, null, 2)

export function DryRunDialog({ instances, groups, channels, models, onClose }: { instances: RequestInstance[]; groups: string[]; channels: Channel[]; models: string[]; onClose: () => void }) {
  const { api, mode } = useAdmin()
  const [format, setFormat] = useState<DryRunInput['format']>('openai')
  const [model, setModel] = useState(FORMATS[0].model)
  const [group, setGroup] = useState('')
  const [channel, setChannel] = useState('')
  const [body, setBody] = useState(pretty(example('openai', FORMATS[0].model)))
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState('')
  const [res, setRes] = useState<DryRunResult | null>(null)
  const nameOf = (id: string) => instances.find((i) => i.id === id)?.name || res?.steps?.find((s) => s.instance === id)?.name || id

  const pickFormat = (f: DryRunInput['format']) => {
    const d = FORMATS.find((x) => x.value === f)!
    setFormat(f); setModel(d.model); setBody(pretty(example(f, d.model))); setE({})
  }
  const run = async () => {
    const er: Record<string, string> = {}
    if (!model.trim()) er.model = '请输入模型'
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) er.body = '请求体必须是 JSON 对象'
    } catch (x) { er.body = `JSON 格式错误：${errMsg(x)}` }
    setE(er)
    if (Object.keys(er).length) return
    setBusy(true); setFail(''); setRes(null)
    try {
      setRes(await api.dryRun({ format, path: dryRunPath(format, model.trim()), model: model.trim(), group: group || undefined, channel_id: channel ? Number(channel) : undefined, body: parsed }))
    } catch (x) { setFail(errMsg(x, '试运行失败')) } finally { setBusy(false) }
  }
  const fmtJson = () => { try { setBody(pretty(JSON.parse(body))); setE({ ...e, body: '' }) } catch (x) { setE({ ...e, body: `JSON 格式错误：${errMsg(x)}` }) } }

  return (
    <Dialog open onClose={onClose} wide title="试运行请求处理"
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn btn-primary" disabled={busy} onClick={run}>{busy ? '运行中…' : '运行'}</button></>}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>用已保存的实例处理一份示例请求。不会发送给上游，也不计费。</p>
        <div className="form-grid">
          <Field label="格式" htmlFor="dr-format">
            <select id="dr-format" className="select" value={format} onChange={(x) => pickFormat(x.target.value as DryRunInput['format'])}>{FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
          </Field>
          <Field label="模型" htmlFor="dr-model" required error={e.model} hint={<span className="mono">{dryRunPath(format, model.trim() || 'model')}</span>}>
            <input id="dr-model" className="input mono" list="dr-models" value={model} onChange={(x) => setModel(x.target.value)} aria-invalid={!!e.model} />
          </Field>
          <datalist id="dr-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
          <Field label="分组" htmlFor="dr-group" hint="运行该分组的实例。">
            <select id="dr-group" className="select" value={group} onChange={(x) => setGroup(x.target.value)}><option value="">不指定</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select>
          </Field>
          <Field label="渠道" htmlFor="dr-ch" hint="同时运行该渠道添加的实例。">
            <select id="dr-ch" className="select" value={channel} onChange={(x) => setChannel(x.target.value)}>
              <option value="">不指定</option>
              {channels.map((c) => <option key={c.id} value={c.id}>#{c.id} {c.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="row-wrap"><button type="button" className="btn btn-ghost btn-sm" onClick={fmtJson}>格式化 JSON</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setBody(pretty(example(format, model.trim() || FORMATS[0].model)))}>恢复示例</button></div>
        <Field label="请求体（JSON）" htmlFor="dr-body" required error={e.body}>
          <textarea id="dr-body" className="textarea mono" rows={10} spellCheck={false} value={body} onChange={(x) => setBody(x.target.value)} aria-invalid={!!e.body} />
        </Field>
        <div aria-live="polite" className="stack">
          {fail && <div className="alert alert-danger" role="alert"><div><strong>试运行失败</strong><div className="small">{fail}</div></div></div>}
          {res && <>
            <div className="row"><strong>结果</strong>{(res.simulated || mode === 'demo') && <span className="badge badge-warn">演示 · 模拟结果</span>}</div>
            {res.rejected && <div className="alert alert-danger" role="alert"><div><strong>请求被拒绝</strong><div className="small">{nameOf(res.rejected.instance)}：{res.rejected.message}<span className="mono xs">（{res.rejected.code}）</span></div></div></div>}
            {res.failed && <div className="alert alert-danger" role="alert"><div><strong>实例出错</strong><div className="small">{nameOf(res.failed.instance)}：{res.failed.error}</div></div></div>}
            {res.steps?.length ? <ol className="kbq-a-steps" aria-label="处理步骤">
              {res.steps.map((s, i) => <li key={i}><span className="n">{i + 1}</span><div>
                <b>{s.name || nameOf(s.instance)}</b> <span className="badge badge-outline">{s.action}</span> <span className="xs muted mono">{s.plugin} · {s.stage} · {s.duration_ms} ms</span>
                <div className="d small">改动 {s.effects} 处{s.findings?.length ? ` · 发现：${s.findings.map((f) => `${f.rule}${f.category ? `/${f.category}` : ''} ×${f.count}`).join('，')}` : ''}</div>
                {s.error && <div className="xs danger-text">{s.error}</div>}
              </div></li>)}
            </ol> : <p className="small muted">没有实例处理这份请求。</p>}
            {(res.headers?.set && Object.keys(res.headers.set).length) || res.headers?.remove?.length ? <div className="field"><span className="label">请求头变化</span><pre className="kbq-a-pre">{[...Object.entries(res.headers?.set ?? {}).map(([k, v]) => `+ ${k}: ${v}`), ...(res.headers?.remove ?? []).map((k) => `- ${k}`)].join('\n')}</pre></div> : null}
            {res.reasoning_effort && <p className="small">推理强度：{res.reasoning_effort_before ? `${res.reasoning_effort_before} → ` : ''}{res.reasoning_effort}</p>}
            <div className="field"><span className="label">处理后的请求体</span><pre className="kbq-a-pre">{pretty(res.body)}</pre></div>
          </>}
        </div>
      </div>
    </Dialog>
  )
}
