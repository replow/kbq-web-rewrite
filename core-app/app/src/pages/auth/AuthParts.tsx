// Sign-in / sign-up building blocks (原站 features/auth/components: legal-consent, terms-footer,
// oauth-providers, telegram-login-dialog; sign-in WeChat dialog; passkey login).
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { logout, useSession } from '../../lib/session'
import { buildOAuthAuthorizationUrl, createOAuthAuthorization, rememberOAuthLoginRedirect, type CustomOAuthProviderInfo } from '../../lib/oauth'
import { getPasskeyAssertion, isWebAuthnSupported, WebAuthnError } from '../../lib/webauthn'
import { Dialog, Field, useToast } from '../../components/ui'
import { handleLoginResult } from './auth-flow'

/** 原站 use-oauth-login.ts resetSession(): 先退出旧会话；失败则抛错中止 OAuth 跳转（成功时 logout() 已清本地会话）。 */
async function resetSession() {
  const r = await logout()
  if (!r.success) throw new Error(r.message || '无法退出当前会话')
}

export const needsLegalConsent = (s: Record<string, any>) => !!(s.user_agreement_enabled || s.privacy_policy_enabled)
export const hasOAuthProviders = (s: Record<string, any>) => !!(s.wechat_login || s.github_oauth || s.discord_oauth || s.oidc_enabled || s.linuxdo_oauth || s.telegram_oauth || (s.custom_oauth_providers?.length ?? 0) > 0)

export function LegalConsent({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  const { status } = useSession()
  const ua = !!status.user_agreement_enabled, pp = !!status.privacy_policy_enabled
  if (!ua && !pp) return null
  return (
    <div className="field">
      <label className="check small" htmlFor="legal-consent">
        <input id="legal-consent" type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={!!error} aria-describedby={error ? 'legal-consent-err' : undefined} />
        <span>我已阅读并同意
          {ua && <> <a href="/user-agreement" target="_blank" rel="noopener noreferrer">用户协议</a></>}
          {ua && pp && ' 与'}
          {pp && <> <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">隐私政策</a></>}
        </span>
      </label>
      {error && <div className="err" id="legal-consent-err" role="alert">{error}</div>}
    </div>
  )
}

export function TermsFooter({ variant }: { variant: 'sign-in' | 'sign-up' }) {
  const { status } = useSession()
  const links = [status.user_agreement_enabled && { href: '/user-agreement', l: '用户协议' }, status.privacy_policy_enabled && { href: '/privacy-policy', l: '隐私政策' }].filter(Boolean) as { href: string; l: string }[]
  if (!links.length) return null
  return (
    <p className="xs muted" style={{ textAlign: 'center', marginTop: 16 }}>
      {variant === 'sign-in' ? '点击登录即表示你同意我们的' : '创建账号即表示你同意我们的'}
      {links.map((x, i) => <span key={x.href}>{i ? ' 和 ' : ' '}<a href={x.href}>{x.l}</a></span>)}。
    </p>
  )
}

type Btn = { key: string; label: string; run: () => void }

/** Third-party login buttons + WeChat / Telegram dialogs. `blocked` returns an error message when consent is missing. */
export function OAuthButtons({ redirect, blocked, disabled }: { redirect: string; blocked: () => string | null; disabled?: boolean }) {
  const { status } = useSession()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState('')
  const [wechat, setWechat] = useState(false)
  const [tg, setTg] = useState(false)
  const [demoNote, setDemoNote] = useState('')

  const guard = (label: string, fn: () => void) => () => {
    const b = blocked(); if (b) { toast(b, 'err'); return }
    if (isDemo()) { setDemoNote(`演示模式：未配置真实 ${label} 凭据，不会跳转到授权页。生产环境点击后将跳转 ${label} 完成授权并回到 /oauth/<provider>。`); return }
    fn()
  }
  const start = async (provider: string, label: string) => {
    setBusy(provider)
    try {
      // 原站 use-oauth-login resetSession: logout (X-Auth-Session, 409 恢复) 失败则中止, 然后 POST /api/oauth/state {provider, intent:'login', aff}
      await resetSession()
      const a = await createOAuthAuthorization(provider, 'login')
      const url = a.authorizationUrl ?? buildOAuthAuthorizationUrl(provider, a.state, status)
      rememberOAuthLoginRedirect(a.state, redirect)
      window.open(url, '_self')
    } catch (e) { toast(`${label} 登录无法开始：${(e as Error).message}`, 'err'); setBusy('') }
  }
  const startTelegram = async () => {
    if (status.telegram_oauth_configured) {
      setBusy('telegram')
      try {
        const a = await createOAuthAuthorization('telegram', 'login')
        if (!a.authorizationUrl) throw new Error('服务器未返回 Telegram 授权地址')
        await resetSession()
        rememberOAuthLoginRedirect(a.state, redirect)
        window.open(a.authorizationUrl, '_self')
      } catch (e) { toast((e as Error).message, 'err'); setBusy('') }
      return
    }
    if (status.telegram_bot_name) { setTg(true); return }
    toast('Telegram 登录未配置或未启用，请联系管理员。', 'err')
  }

  const btns: Btn[] = []
  if (status.wechat_login) btns.push({ key: 'wechat', label: '使用微信登录', run: () => { const b = blocked(); if (b) toast(b, 'err'); else setWechat(true) } })
  if (status.github_oauth) btns.push({ key: 'github', label: '使用 GitHub 登录', run: guard('GitHub', () => status.github_client_id ? start('github', 'GitHub') : toast('GitHub Client ID 未配置', 'err')) })
  if (status.discord_oauth) btns.push({ key: 'discord', label: '使用 Discord 登录', run: guard('Discord', () => start('discord', 'Discord')) })
  if (status.oidc_enabled) { const n = String(status.oidc_display_name || '').trim() || 'OIDC'; btns.push({ key: 'oidc', label: `使用 ${n} 登录`, run: guard(n, () => start('oidc', n)) }) }
  if (status.linuxdo_oauth) btns.push({ key: 'linuxdo', label: '使用 LinuxDO 登录', run: guard('LinuxDO', () => start('linuxdo', 'LinuxDO')) })
  if (status.telegram_oauth) btns.push({ key: 'telegram', label: '使用 Telegram 登录', run: guard('Telegram', startTelegram) })
  for (const p of (status.custom_oauth_providers as CustomOAuthProviderInfo[] | undefined) ?? [])
    btns.push({ key: `custom-${p.slug}`, label: `使用 ${p.name} 登录`, run: guard(p.name, () => start(p.slug, p.name)) })
  if (!btns.length) return null

  const finish = (data: unknown) => { try { nav(handleLoginResult(data, redirect), { replace: true }) } catch (e) { toast((e as Error).message, 'err') } }

  return (
    <div className="stack-sm">
      {btns.map((b) => <button key={b.key} type="button" className="btn btn-block" disabled={disabled || !!busy} onClick={b.run}>{busy === b.key ? '正在跳转…' : b.label}</button>)}
      {demoNote && <div className="alert alert-warn small" role="status">{demoNote}</div>}
      <WeChatDialog open={wechat} onClose={() => setWechat(false)} onDone={finish} />
      <TelegramDialog open={tg} onClose={() => setTg(false)} onDone={finish} />
    </div>
  )
}

function WeChatDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (d: unknown) => void }) {
  const { status } = useSession()
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const qr = status.wechat_qrcode || status.wechat_qr_code || status.wechat_qrcode_image_url || status.wechat_qr_code_image_url || status.wechat_account_qrcode_image_url || status.WeChatAccountQRCodeImageURL || ''
  const submit = async () => {
    if (!code.trim()) { setErr('请输入验证码'); return }
    setBusy(true); setErr('')
    const r = await api('GET', '/api/oauth/wechat', { code: code.trim() }).catch((e) => ({ success: false, message: (e as Error).message }))
    setBusy(false)
    if (r.success) { onClose(); setCode(''); onDone((r as any).data) } else setErr(r.message || '微信登录失败')
  }
  return (
    <Dialog open={open} onClose={() => { onClose(); setCode(''); setErr('') }} title="微信登录"
      footer={<><button className="btn" type="button" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-primary" type="button" onClick={submit} disabled={busy || !code.trim()}>{busy ? '验证中…' : '确认'}</button></>}>
      <div className="stack">
        <p className="small muted">扫码关注公众号，回复「验证码」获取登录验证码。</p>
        {qr ? <img src={qr} alt="微信公众号二维码" width={160} height={160} style={{ alignSelf: 'center', border: '1px solid var(--border)', borderRadius: 6, objectFit: 'contain' }} />
          : <p className="small muted">管理员未配置公众号二维码。</p>}
        <Field label="验证码" htmlFor="wx-code" error={err}><input id="wx-code" className="input" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      </div>
    </Dialog>
  )
}

let tgSeq = 0
/** Telegram Login Widget (telegram.org script) → GET /api/oauth/telegram/login with the widget payload. */
function TelegramDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (d: unknown) => void }) {
  const { status } = useSession()
  const box = useRef<HTMLDivElement | null>(null)
  const [cb] = useState(() => `kbqTelegramLogin${++tgSeq}`)
  const [st, setSt] = useState<'idle' | 'loading' | 'ready' | 'failed' | 'pending'>('idle')
  const [err, setErr] = useState('')
  const bot = String(status.telegram_bot_name || '').trim()
  useEffect(() => {
    const el = box.current
    if (!open || !el || !bot) return
    setSt('loading'); setErr('')
    const w = window as unknown as Record<string, unknown>
    w[cb] = async (u: any) => {
      const id = u?.id, auth_date = u?.auth_date, hash = typeof u?.hash === 'string' ? u.hash.trim() : ''
      if (id == null || auth_date == null || !hash) { setErr('Telegram 返回的授权数据无效'); return }
      const params: Record<string, unknown> = { id, auth_date, hash }
      for (const k of ['first_name', 'last_name', 'username', 'photo_url', 'lang']) if (typeof u[k] === 'string' && u[k]) params[k] = u[k]
      setSt('pending')
      const r = await api('GET', '/api/oauth/telegram/login', params).catch((e) => ({ success: false, message: (e as Error).message }))
      if (r.success) { onClose(); onDone((r as any).data) } else { setSt('ready'); setErr(r.message || '登录失败') }
    }
    const s = document.createElement('script')
    s.async = true; s.src = 'https://telegram.org/js/telegram-widget.js?22'
    s.dataset.telegramLogin = bot; s.dataset.size = 'large'; s.dataset.radius = '8'; s.dataset.onauth = `${cb}(user)`
    const onLoad = () => setSt('ready'), onErr = () => setSt('failed')
    s.addEventListener('load', onLoad); s.addEventListener('error', onErr)
    el.replaceChildren(s)
    return () => { s.removeEventListener('load', onLoad); s.removeEventListener('error', onErr); el.replaceChildren(); delete w[cb] }
  }, [open, bot, cb])
  return (
    <Dialog open={open} onClose={onClose} title="Telegram 登录">
      <div className="stack" aria-busy={st === 'loading' || st === 'pending'} aria-live="polite">
        {(st === 'loading' || st === 'pending') && <p className="small muted">{st === 'pending' ? '正在验证…' : '正在加载 Telegram 登录组件…'}</p>}
        {st === 'failed' && <p className="err">Telegram 组件加载失败，请检查网络后重试。</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div ref={box} style={{ display: st === 'ready' ? 'flex' : 'none', justifyContent: 'center', minHeight: 48 }} />
      </div>
    </Dialog>
  )
}

/** Passkey login: POST /api/user/passkey/login/begin → WebAuthn get → POST /api/user/passkey/login/finish {flow_token, credential}. */
export function PasskeyLogin({ redirect, blocked }: { redirect: string; blocked: () => string | null }) {
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const supported = isWebAuthnSupported()
  const ctl = useRef<AbortController | null>(null)
  useEffect(() => () => ctl.current?.abort(), [])
  const run = async () => {
    const b = blocked(); if (b) { toast(b, 'err'); return }
    if (isDemo()) { setMsg('演示模式：Passkey 需要真实设备与后端校验，未调用浏览器认证器。'); return }
    if (!supported) { toast('当前设备或浏览器不支持 Passkey', 'err'); return }
    if (ctl.current) return
    const c = new AbortController(); ctl.current = c
    setBusy(true); setMsg('')
    try {
      const begin = await api<any>('POST', '/api/user/passkey/login/begin', undefined, { signal: c.signal })
      if (!begin.success || !begin.data) throw new Error(begin.message || '无法开始 Passkey 登录')
      if (!begin.data.flow_token) throw new Error('验证流程已过期，请重试')
      const credential = await getPasskeyAssertion(begin.data, c.signal)
      const fin = await api<any>('POST', '/api/user/passkey/login/finish', { flow_token: begin.data.flow_token, credential }, { signal: c.signal })
      if (!fin.success) throw new Error(fin.message || 'Passkey 登录失败')
      toast('已使用 Passkey 登录')
      nav(handleLoginResult(fin.data, redirect), { replace: true })
    } catch (e) {
      if (c.signal.aborted) return
      if (e instanceof WebAuthnError && e.code === 'cancelled') toast('Passkey 登录已取消或超时', 'warn')
      else toast((e as Error).message || 'Passkey 登录失败', 'err')
    } finally { if (ctl.current === c) ctl.current = null; setBusy(false) }
  }
  return (
    <div className="stack-sm">
      <button type="button" className="btn btn-block" disabled={busy || (!supported && !isDemo())} onClick={run}>{busy ? '等待认证器…' : '使用 Passkey 登录'}</button>
      {!supported && !isDemo() && <p className="xs muted">当前设备不支持 Passkey。</p>}
      {msg && <div className="alert alert-warn small" role="status">{msg}</div>}
    </div>
  )
}
