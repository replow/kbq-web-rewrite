// CC Switch import dialog (rc.52 keys/components/dialogs/cc-switch-dialog.tsx).
// Builds a ccswitch://v1/import deep link for Claude / Codex / Gemini. The full
// key is fetched with POST /api/token/:id/key only while this dialog is open,
// kept in component state, masked by default and dropped on close.
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useApi } from '../../hooks'
import { useSession } from '../../lib/session'
import { getMode } from '../../lib/mode'
import { maskKey } from '../../lib/format'
import { CopyButton, Dialog, Field, Loading, useToast } from '../../components/ui'

const APPS = {
  claude: { label: 'Claude', defaultName: 'My Claude', fields: [{ key: 'model', label: '主模型', required: true }, { key: 'haikuModel', label: 'Haiku 模型' }, { key: 'sonnetModel', label: 'Sonnet 模型' }, { key: 'opusModel', label: 'Opus 模型' }] },
  codex: { label: 'Codex', defaultName: 'My Codex', fields: [{ key: 'model', label: '主模型', required: true }] },
  gemini: { label: 'Gemini', defaultName: 'My Gemini', fields: [{ key: 'model', label: '主模型', required: true }] },
} as const
type App = keyof typeof APPS

export function buildCCSwitchURL(server: string, app: App, name: string, models: Record<string, string>, apiKey: string) {
  const endpoint = app === 'codex' ? `${server}/v1` : server
  const p = new URLSearchParams()
  p.set('resource', 'provider'); p.set('app', app); p.set('name', name); p.set('endpoint', endpoint); p.set('apiKey', apiKey)
  for (const [k, v] of Object.entries(models)) if (v) p.set(k, v)
  p.set('homepage', server); p.set('enabled', 'true')
  return `ccswitch://v1/import?${p.toString()}`
}

export function CCSwitchDialog({ token, onClose }: { token: { id: number; name: string } | null; onClose: () => void }) {
  const { status } = useSession()
  const toast = useToast()
  const open = !!token
  const models = useApi<string[]>(open ? '/api/user/models' : null)
  const [app, setApp] = useState<App>('claude')
  const [name, setName] = useState<string>(APPS.claude.defaultName)
  const [sel, setSel] = useState<Record<string, string>>({})
  const [key, setKey] = useState<string | null>(null)
  const [keyErr, setKeyErr] = useState('')
  const [reveal, setReveal] = useState(false)
  const [err, setErr] = useState('')
  const server = String(status.server_address || window.location.origin).replace(/\/+$/, '')

  useEffect(() => {
    if (!token) { setKey(null); setReveal(false); return }
    setApp('claude'); setName(APPS.claude.defaultName); setSel({}); setErr(''); setKeyErr(''); setKey(null); setReveal(false)
    let live = true
    api<{ key: string }>('POST', `/api/token/${token.id}/key`, {}).then((r) => {
      if (!live) return
      if (r.success && r.data?.key) setKey(r.data.key.startsWith('sk-') ? r.data.key : `sk-${r.data.key}`)
      else setKeyErr(r.message || '获取密钥失败')
    }).catch((e) => live && setKeyErr((e as Error).message || '网络错误'))
    return () => { live = false }
  }, [token])

  const cfg = APPS[app]
  const url = key ? buildCCSwitchURL(server, app, name.trim() || cfg.defaultName, sel, key) : ''
  const submit = () => {
    if (!sel.model) { setErr('请选择主模型'); return }
    if (!key) return
    window.open(url, '_blank')
    toast(getMode() === 'demo' ? '已尝试打开 CC Switch（演示密钥，不可用于真实调用）' : '已尝试打开 CC Switch；若无反应请确认已安装客户端', 'ok')
    onClose()
  }
  return (
    <Dialog open={open} onClose={onClose} title="导入到 CC Switch"
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" onClick={submit} disabled={!key}>打开 CC Switch</button></>}>
      {token && <div className="stack">
        <p className="small muted">为令牌「{token.name}」生成 CC Switch 客户端配置。服务地址：<code className="inline-code">{server}</code>{app === 'codex' ? '（Codex 使用 /v1）' : ''}</p>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">应用</legend>
          <div className="row-wrap">{(Object.keys(APPS) as App[]).map((k) => <label key={k} className="check"><input type="radio" name="cc-app" value={k} checked={app === k} onChange={() => { setApp(k); setName(APPS[k].defaultName); setSel({}) }} />{APPS[k].label}</label>)}</div>
        </fieldset>
        <Field label="名称" htmlFor="cc-name"><input id="cc-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={cfg.defaultName} /></Field>
        {cfg.fields.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`cc-${f.key}`} required={'required' in f && f.required} error={f.key === 'model' ? err : undefined}>
            <input id={`cc-${f.key}`} className="input mono" list="cc-models" value={sel[f.key] ?? ''} onChange={(e) => { setSel({ ...sel, [f.key]: e.target.value }); if (f.key === 'model') setErr('') }} placeholder="选择或输入模型名" />
          </Field>
        ))}
        <datalist id="cc-models">{(models.data ?? []).map((m) => <option key={m} value={m} />)}</datalist>
        <div className="field"><span className="label">密钥</span>
          {keyErr ? <div className="err" role="alert">{keyErr}</div> : !key ? <Loading rows={1} /> :
            <div className="row" style={{ minWidth: 0 }}><code className="inline-code ellipsis mono">{reveal ? key : maskKey(key)}</code><button type="button" className="btn btn-ghost btn-sm" onClick={() => setReveal(!reveal)} aria-pressed={reveal}>{reveal ? '隐藏' : '显示'}</button></div>}
          <div className="hint">完整密钥仅在本对话框打开期间保存在内存中，关闭即清除。</div>
        </div>
        {key && sel.model && <div className="row-wrap small"><span className="muted">无法自动打开时可复制导入链接（含密钥，请勿外传）：</span><CopyButton text={url} label="复制导入链接" /></div>}
      </div>}
    </Dialog>
  )
}
