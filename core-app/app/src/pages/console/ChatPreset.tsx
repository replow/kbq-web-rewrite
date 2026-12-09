// /chat/:chatId and /chat2link.
// Contract (rc.52 web/src/features/chat + routes/_authenticated/chat*.tsx):
//   - presets come from GET /api/status `chats` (array of single-key objects
//     { "<name>": "<url template>" }, may arrive as a JSON string);
//   - id = array index; non-integer id -> /dashboard;
//   - placeholders {key} {address} {cherryConfig} {aionuiConfig} {deepchatConfig} {aqbotConfig};
//   - the key is the user's first enabled token: GET /api/token/?p=1&size=50
//     then POST /api/token/:id/key -> `sk-${key}`. It lives only in component
//     memory and is never rendered as text.
// Demo mode: no external page is loaded and no redirect leaves the site.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { isRoot } from '../../lib/roles'
import { useSession, type Status } from '../../lib/session'
import { useTitle } from '../../hooks'
import { DemoNote, PageHead, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import '../../styles/console-chat.css'

type ChatLinkType = 'web' | 'custom-protocol' | 'fluent'
interface Preset { id: string; name: string; url: string; type: ChatLinkType }

const HTTP_RE = /^https?:\/\//i
const CONFIG_TOKENS = ['{cherryConfig}', '{aionuiConfig}', '{deepchatConfig}', '{aqbotConfig}']

function detectType(url: string): ChatLinkType {
  if (HTTP_RE.test(url)) return 'web'
  if (url.toLowerCase().startsWith('fluent')) return 'fluent'
  return 'custom-protocol'
}
const needsKey = (url: string) => url.includes('{key}') || CONFIG_TOKENS.some((t) => url.includes(t))

function parseChats(raw: unknown): Preset[] {
  let v: unknown = raw
  if (typeof raw === 'string') { try { v = JSON.parse(raw) } catch { return [] } }
  if (!Array.isArray(v)) return []
  const out: Preset[] = []
  v.forEach((e, i) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return
    const entries = Object.entries(e as Record<string, unknown>)
    let name: unknown, url: unknown
    if (entries.length === 1) [name, url] = entries[0]
    // tolerated legacy shape { name, url } (not produced by rc.52, accepted defensively)
    else if (typeof (e as any).name === 'string' && typeof (e as any).url === 'string') { name = (e as any).name; url = (e as any).url }
    if (typeof name !== 'string' || typeof url !== 'string' || !url.trim()) return
    out.push({ id: String(i), name, url: url.trim(), type: detectType(url.trim()) })
  })
  return out
}

function serverAddress(status: Status) {
  const s = status?.server_address ?? status?.serverAddress
  return typeof s === 'string' && s ? s.replace(/\/+$/, '') : location.origin
}

function b64(s: string) {
  try { return btoa(s) } catch { return btoa(String.fromCharCode(...new TextEncoder().encode(s))) }
}
const normKey = (k: string) => { const t = k.trim(); return !t ? '' : t.startsWith('sk-') ? t : `sk-${t}` }
const rep = (s: string, token: string, v: string) => s.split(token).join(v)

function resolveUrl(template: string, apiKey: string | undefined, server: string) {
  const key = normKey(apiKey ?? '')
  const enc = (o: unknown) => encodeURIComponent(b64(JSON.stringify(o)))
  if (template.includes('{cherryConfig}')) return rep(template, '{cherryConfig}', enc({ id: 'new-api', baseUrl: server, apiKey: key }))
  if (template.includes('{aionuiConfig}')) return rep(template, '{aionuiConfig}', enc({ platform: 'new-api', baseUrl: server, apiKey: key }))
  if (template.includes('{deepchatConfig}')) return rep(template, '{deepchatConfig}', enc({ id: 'new-api', baseUrl: server, apiKey: key }))
  if (template.includes('{aqbotConfig}')) return rep(template, '{aqbotConfig}', [`name=${encodeURIComponent('KBQ API')}`, `baseurl=${encodeURIComponent(server)}`, `apikey=${encodeURIComponent(key)}`, 'type=openai'].join('&'))
  let url = template
  if (server) url = rep(url, '{address}', encodeURIComponent(server))
  if (key) url = rep(url, '{key}', key)
  return url
}
const hostOf = (url: string) => { try { return new URL(url).host } catch { return url.split(/[/?#]/)[0] } }

/* ---------------- active key ---------------- */
class NoTokenError extends Error { constructor() { super('没有已启用的令牌。请先创建或启用一个令牌。') } }

async function fetchActiveKey(): Promise<{ key: string; tokenName: string }> {
  const r = await api<{ items: { id: number; name: string; status: number }[] }>('GET', '/api/token/', { p: 1, size: 50, page_size: 50 })
  if (!r.success) throw new Error(r.message || '加载令牌失败')
  const active = (r.data?.items ?? []).find((t) => t.status === 1)
  if (!active) throw new NoTokenError()
  const k = await api<{ key: string }>('POST', `/api/token/${active.id}/key`, {})
  if (!k.success || !k.data?.key) throw new Error(k.message || '获取令牌密钥失败')
  return { key: normKey(k.data.key), tokenName: active.name }
}

interface KeyState { loading: boolean; key?: string; tokenName?: string; error?: string; noToken?: boolean }
function useActiveKey(enabled: boolean) {
  const [st, setSt] = useState<KeyState>({ loading: enabled })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!enabled) { setSt({ loading: false }); return }
    let alive = true
    setSt({ loading: true })
    fetchActiveKey()
      .then((r) => { if (alive) setSt({ loading: false, ...r }) })
      .catch((e: Error) => { if (alive) setSt({ loading: false, error: e.message || '获取令牌失败', noToken: e instanceof NoTokenError }) })
    return () => { alive = false }
  }, [enabled, nonce])
  return { ...st, retry: useCallback(() => setNonce((n) => n + 1), []) }
}

function usePresets() {
  const { status, user } = useSession()
  const presets = useMemo(() => parseChats(status?.chats ?? status?.Chats), [status])
  return { presets, server: serverAddress(status), root: !!user && isRoot(user.role) }
}

function NotConfigured({ root }: { root: boolean }) {
  return (
    <div className="card kbq-c-center">
      <Icon name="chat" size={28} />
      <h2>尚未配置聊天预设</h2>
      <p>管理员还没有在系统设置中添加聊天客户端链接，暂时无法从这里打开聊天页面。</p>
      <div className="row-wrap">
        {root && <Link className="btn btn-primary" to="/system-settings/content/chat">去配置聊天预设</Link>}
        <Link className="btn" to="/playground">使用操练场</Link>
      </div>
    </div>
  )
}

function NoToken({ message }: { message?: string }) {
  return (
    <div className="card kbq-c-center" role="alert">
      <Icon name="key" size={28} />
      <h2>没有可用的令牌</h2>
      <p>{message || '该聊天链接需要使用你的 API 令牌。请先创建或启用一个令牌。'}</p>
      <Link className="btn btn-primary" to="/keys">前往 API 令牌</Link>
    </div>
  )
}

/* ---------------- /chat/:chatId ---------------- */
export function ChatPreset() {
  const { chatId = '' } = useParams()
  const { presets, server, root } = usePresets()
  const validId = chatId.trim() !== '' && Number.isInteger(Number(chatId))
  const preset = validId ? presets.find((p) => p.id === String(Number(chatId))) : undefined
  const isWeb = preset?.type === 'web'
  const wantKey = !!preset && isWeb && needsKey(preset.url)
  const key = useActiveKey(wantKey)
  const demo = isDemo()
  const [frameNonce, setFrameNonce] = useState(0)
  useTitle(preset?.name ?? '聊天')

  const src = useMemo(() => {
    if (!preset || !isWeb) return ''
    if (wantKey && !key.key) return ''
    return resolveUrl(preset.url, wantKey ? key.key : undefined, server)
  }, [preset, isWeb, wantKey, key.key, server])

  if (!validId) return <Navigate to="/dashboard/overview" replace />

  const head = <PageHead title={preset?.name ?? '聊天'} desc={preset ? '通过聊天预设打开的第三方客户端。链接中的令牌仅在本页内存中使用，不会显示或保存。' : undefined} />

  if (!presets.length) return <>{head}<NotConfigured root={root} /></>
  if (!preset) return (
    <>{head}
      <div className="card kbq-c-center">
        <Icon name="chat" size={28} />
        <h2>未找到聊天预设</h2>
        <p>编号为 {chatId} 的聊天预设不存在或已被移除。</p>
        <div className="kbq-c-preset-list" aria-label="可用的聊天预设">
          {presets.map((p) => <Link key={p.id} className="btn btn-sm" to={`/chat/${p.id}`}>{p.name}</Link>)}
        </div>
        <Link className="btn btn-ghost" to="/dashboard/overview">返回数据概览</Link>
      </div>
    </>
  )

  if (!isWeb) return (
    <>{head}
      <div className="card kbq-c-center">
        <Icon name="monitor" size={28} />
        <h2>{preset.name} 是外部客户端</h2>
        <p>{preset.type === 'fluent'
          ? '「流畅阅读」通过浏览器扩展接收配置，无法在网页中嵌入打开。请在扩展中手动填写接口地址与令牌。'
          : '该预设会唤起本机已安装的客户端应用，无法在网页中嵌入。点击下方按钮后，浏览器会询问是否打开该应用。'}</p>
        <p className="kbq-c-tpl">{preset.url}</p>
        {preset.type === 'custom-protocol' && <LaunchClient preset={preset} server={server} />}
        <Link className="btn btn-ghost" to="/dashboard/overview">返回数据概览</Link>
      </div>
    </>
  )

  if (wantKey && key.loading) return <>{head}<div className="card kbq-c-center" aria-busy="true"><span className="kbq-c-spin" aria-hidden /><p role="status">正在准备聊天链接…</p></div></>
  if (wantKey && key.noToken) return <>{head}<NoToken message={key.error} /></>
  if (wantKey && (key.error || !src)) return (
    <>{head}
      <div className="card kbq-c-center" role="alert">
        <h2>无法打开聊天</h2>
        <p>{key.error || '无法生成聊天链接，请检查你的 API 令牌。'}</p>
        <button className="btn" onClick={key.retry}><Icon name="refresh" />重试</button>
      </div>
    </>
  )
  if (!src) return <>{head}<div className="card kbq-c-center" role="alert"><h2>无法打开聊天</h2><p>无法生成聊天链接，请联系管理员检查预设配置。</p></div></>

  const host = hostOf(src)
  return (
    <>
      {head}
      {demo && <DemoNote>演示模式：不会加载外部聊天页面，也不会把令牌发送到任何站点。生产模式下此处将以内嵌页面打开 <span className="mono">{host}</span>。</DemoNote>}
      <div className="card kbq-c-frame-card" style={{ marginTop: demo ? 'var(--sp-4)' : undefined }}>
        <div className="kbq-c-frame-bar">
          <strong>{preset.name}</strong>
          <span className="kbq-c-host" title={host}>{host}</span>
          {wantKey && key.tokenName && <span className="badge badge-outline">令牌：{key.tokenName}</span>}
          <span className="spacer" />
          {!demo && <>
            <button className="btn btn-ghost btn-sm" onClick={() => setFrameNonce((n) => n + 1)}><Icon name="refresh" />重新加载</button>
            <a className="btn btn-sm" href={src} target="_blank" rel="noopener noreferrer">新标签页打开</a>
          </>}
        </div>
        {demo
          ? <div className="kbq-c-center">
              <Icon name="globe" size={28} />
              <h2>演示：未加载外部页面</h2>
              <p>{wantKey ? `已从令牌「${key.tokenName ?? ''}」取得密钥并替换到链接占位符中（仅在内存中，未显示、未发送）。` : '该预设不需要令牌。'}</p>
              <p className="kbq-c-tpl">链接模板：{preset.url}</p>
            </div>
          : <iframe key={`${src}#${frameNonce}`} src={src} className="kbq-c-frame" title={`聊天预设：${preset.name}`} allow="camera; microphone; clipboard-write" referrerPolicy="no-referrer" />}
      </div>
      {!demo && <p className="small muted" style={{ marginTop: 'var(--sp-2)' }}>如果页面空白，可能是该站点禁止被嵌入，请使用「新标签页打开」。</p>}
    </>
  )
}

function LaunchClient({ preset, server }: { preset: Preset; server: string }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (isDemo()) return <button className="btn" disabled title="演示模式不会唤起本机应用">启动客户端（演示模式不可用）</button>
  const launch = async () => {
    setBusy(true)
    try {
      const k = needsKey(preset.url) ? (await fetchActiveKey()).key : undefined
      window.location.href = resolveUrl(preset.url, k, server)
    } catch (e) {
      toast((e as Error).message || '无法生成客户端链接', 'err')
    } finally { setBusy(false) }
  }
  return <button className="btn btn-primary" onClick={launch} disabled={busy}>{busy ? '准备中…' : '启动客户端'}</button>
}

/* ---------------- /chat2link ---------------- */
export function Chat2Link() {
  useTitle('跳转聊天')
  const nav = useNavigate()
  const toast = useToast()
  const { presets, server, root } = usePresets()
  const first = useMemo(() => presets.find((p) => p.type === 'web'), [presets])
  const wantKey = !!first && needsKey(first.url)
  const key = useActiveKey(wantKey)
  const [demoTarget, setDemoTarget] = useState<Preset | null>(null)
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    if (!first) {
      if (presets.length) { done.current = true; toast('没有可用的 Web 聊天链接', 'err') }
      return
    }
    if (wantKey && key.loading) return
    if (wantKey && (key.error || !key.key)) {
      done.current = true
      toast(key.error || '没有可用的已启用令牌', 'err')
      nav('/keys', { replace: true })
      return
    }
    done.current = true
    if (isDemo()) { setDemoTarget(first); return }
    window.location.href = resolveUrl(first.url, wantKey ? key.key : undefined, server)
  }, [first, presets.length, wantKey, key.loading, key.error, key.key, server, nav, toast])

  if (!presets.length) return <><PageHead title="跳转聊天" /><NotConfigured root={root} /></>
  if (!first) return (
    <><PageHead title="跳转聊天" />
      <div className="card kbq-c-center" role="alert">
        <h2>没有可用的 Web 聊天链接</h2>
        <p>当前聊天预设都是本机客户端链接，无法直接跳转。可以在下列预设页中查看说明。</p>
        <div className="kbq-c-preset-list">{presets.map((p) => <Link key={p.id} className="btn btn-sm" to={`/chat/${p.id}`}>{p.name}</Link>)}</div>
      </div>
    </>
  )
  if (demoTarget) return (
    <><PageHead title="跳转聊天" />
      <div className="card kbq-c-center">
        <Icon name="globe" size={28} />
        <h2>演示：未执行跳转</h2>
        <p>生产模式下会携带你的令牌直接跳转到「{demoTarget.name}」（{hostOf(demoTarget.url)}）。演示模式不会离开本站，也不会发送令牌。</p>
        <div className="row-wrap">
          <Link className="btn btn-primary" to={`/chat/${demoTarget.id}`}>在本站查看该预设</Link>
          <Link className="btn" to="/dashboard/overview">返回数据概览</Link>
        </div>
      </div>
    </>
  )
  return <div className="card kbq-c-center" aria-busy="true"><span className="kbq-c-spin" aria-hidden /><p role="status">正在跳转到聊天页面…</p></div>
}
