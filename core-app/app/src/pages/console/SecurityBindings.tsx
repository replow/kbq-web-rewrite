// Account bindings (rc.52 features/security/components/account-bindings.tsx +
// dialogs/email-bind|wechat-bind|telegram-bind, features/profile/api.ts).
//   OAuth bind : requestProof('account.binding.bind',{provider}) → POST /api/oauth/state (proof)
//                → user clicks 继续 → popup → GET /api/oauth/:provider?state&code (singleUse)
//   custom     : GET /api/user/oauth/bindings → CustomOAuthBinding[]; unbind requestProof('account.binding.unbind',{provider_id})
//                → DELETE /api/user/oauth/bindings/:provider_id
//   email      : requestProof(bind,{provider:'email',email}) → POST /api/oauth/email/bind/start {email}
//                → POST /api/oauth/email/bind {flow_token,new_code,old_code}; resend POST /bind/resend {flow_token}
//   wechat     : requestProof(bind,{provider:'wechat',code}) → POST /api/oauth/wechat/bind {code}
//   telegram   : POST /api/oauth/telegram/bind/start → {flow_token, callback_url}; Telegram login widget
//                redirects to callback_url, /oauth/telegram posts TELEGRAM_BIND_RESULT_MESSAGE back.
import { useEffect, useRef, useState } from 'react'
import { useApi } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { useSession } from '../../lib/session'
import { proofOptions } from '../../lib/secure-verification'
import { buildOAuthAuthorizationUrl, createOAuthAuthorization, openOAuthPopup, TELEGRAM_BIND_RESULT_MESSAGE, type CustomOAuthProviderInfo } from '../../lib/oauth'
import { useSecureVerification } from '../../components/SecureVerification'
import { Dialog, Field, useConfirm, useToast } from '../../components/ui'

interface CustomBinding { provider_id: number; provider_name: string; provider_slug: string; provider_icon: string; provider_user_id: string }
const isCancel = (e: unknown) => (e as any)?.code === 'AUTH_CANCELLED'
const msg = (e: unknown, fb = '操作失败') => (e as any)?.message || fb

export function AccountBindings({ profile, onUpdate }: { profile: Record<string, any>; onUpdate: () => void }) {
  const { status } = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { requestProof } = useSecureVerification()
  const customProviders = (status.custom_oauth_providers as CustomOAuthProviderInfo[] | undefined) ?? []
  const custom = useApi<CustomBinding[]>(customProviders.length ? '/api/user/oauth/bindings' : null)
  const [dialog, setDialog] = useState<'' | 'email' | 'wechat' | 'telegram'>('')
  const [prepared, setPrepared] = useState<{ provider: string; label: string; state: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const startOAuth = async (provider: string, label: string) => {
    if (busy) return
    if (isDemo()) { toast('演示模式未配置第三方 OAuth 凭据，未发起授权。', 'warn'); return }
    setBusy(true)
    try {
      const proof = await requestProof('account.binding.bind', { provider }, { title: `绑定 ${label}` })
      const a = await createOAuthAuthorization(provider, 'bind', { proofToken: proof })
      setPrepared({ provider, label, state: a.state, url: a.authorizationUrl ?? buildOAuthAuthorizationUrl(provider, a.state, status) })
    } catch (e) { if (!isCancel(e)) toast(msg(e, '无法发起绑定'), 'err') } finally { setBusy(false) }
  }
  // Separate click so the popup opens inside a user gesture (Safari blocks popups after await).
  const continueOAuth = async () => {
    const p = prepared; if (!p) return
    setPrepared(null); setBusy(true)
    let ex: Awaited<ReturnType<typeof openOAuthPopup>> | undefined
    try {
      ex = await openOAuthPopup({ provider: p.provider, intent: 'bind', prepare: async () => ({ state: p.state, url: p.url }) })
      const cb = ex.callback
      const r = await api('GET', `/api/oauth/${encodeURIComponent(p.provider)}`, { state: cb.state, code: cb.code, error: cb.error, error_description: cb.errorDescription }, { singleUseAuthorization: true, signal: ex.signal })
      if (!r.success) throw new Error(r.message || '绑定失败')
      ex.finish({ success: true }); toast(`已绑定 ${p.label}`); onUpdate(); custom.reload()
    } catch (e) { ex?.finish({ success: false, message: msg(e) }); toast(msg(e, '绑定失败'), 'err') } finally { setBusy(false) }
  }
  const unbind = async (b: CustomBinding) => {
    if (!(await confirm({ title: `解绑 ${b.provider_name}`, body: '解绑后将无法再通过该方式登录。', danger: true, confirmText: '确认解绑' }))) return
    setBusy(true)
    try {
      const proof = await requestProof('account.binding.unbind', { provider_id: b.provider_id }, { title: `解绑 ${b.provider_name}` })
      const r = await api('DELETE', `/api/user/oauth/bindings/${b.provider_id}`, undefined, proofOptions(proof))
      r.success ? (toast(`已解绑 ${b.provider_name}`), custom.reload(), onUpdate()) : toast(r.message || '解绑失败', 'err')
    } catch (e) { if (!isCancel(e)) toast(msg(e, '解绑失败'), 'err') } finally { setBusy(false) }
  }

  const rows: { id: string; label: string; value?: string; bound: boolean; on: boolean; act: () => void }[] = [
    { id: 'email', label: '邮箱', value: profile.email, bound: !!profile.email, on: true, act: () => setDialog('email') },
    { id: 'wechat', label: '微信', value: profile.wechat_id ? '已绑定' : undefined, bound: !!profile.wechat_id, on: !!status.wechat_login, act: () => setDialog('wechat') },
    { id: 'github', label: 'GitHub', value: profile.github_id, bound: !!profile.github_id, on: !!status.github_oauth, act: () => startOAuth('github', 'GitHub') },
    { id: 'discord', label: 'Discord', value: profile.discord_id, bound: !!profile.discord_id, on: !!status.discord_oauth, act: () => startOAuth('discord', 'Discord') },
    { id: 'oidc', label: 'OIDC', value: profile.oidc_id, bound: !!profile.oidc_id, on: !!status.oidc_enabled, act: () => startOAuth('oidc', 'OIDC') },
    { id: 'telegram', label: 'Telegram', value: profile.telegram_id, bound: !!profile.telegram_id, on: !!status.telegram_oauth, act: () => setDialog('telegram') },
    { id: 'linuxdo', label: 'LinuxDO', value: profile.linux_do_id, bound: !!profile.linux_do_id, on: !!status.linuxdo_oauth, act: () => startOAuth('linuxdo', 'LinuxDO') },
  ].filter((r) => r.on)
  const byId = new Map((custom.data ?? []).map((b) => [b.provider_id, b]))
  return (
    <>
      <ul className="stack-sm" aria-label="账号绑定" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map((r) => <li key={r.id} className="row"><span style={{ minWidth: 72 }}>{r.label}</span>{r.bound && <span className="badge badge-ok">已绑定</span>}<span className="muted small ellipsis">{r.value || (r.bound ? '' : '未绑定')}</span><span className="spacer" />
          <button className="btn btn-sm" disabled={busy || (r.bound && r.id !== 'email')} onClick={r.act}>{r.id === 'email' && r.bound ? '更换' : r.bound ? '已绑定' : '绑定'}</button></li>)}
        {customProviders.map((p) => { const b = p.id !== undefined ? byId.get(p.id) : undefined
          return <li key={p.slug} className="row"><span style={{ minWidth: 72 }}>{p.name}</span>{b && <span className="badge badge-ok">已绑定</span>}<span className="muted small ellipsis">{b ? b.provider_user_id || '已绑定' : '未绑定'}</span><span className="spacer" />
            {b ? <button className="btn btn-sm btn-ghost danger-text" disabled={busy} onClick={() => unbind(b)}>解绑</button> : <button className="btn btn-sm" disabled={busy} onClick={() => startOAuth(p.slug, p.name)}>绑定</button>}</li> })}
        {custom.error && <li className="xs danger-text" role="alert">自定义 OAuth 绑定读取失败：{custom.error}</li>}
      </ul>
      <Dialog open={!!prepared} onClose={() => setPrepared(null)} title="继续绑定"
        footer={<><button className="btn" onClick={() => setPrepared(null)}>取消</button><button className="btn btn-primary" onClick={continueOAuth}>继续</button></>}>
        <p className="small text-2">身份已验证。点击「继续」将在新窗口打开 {prepared?.label} 完成授权。</p>
      </Dialog>
      <EmailBindDialog open={dialog === 'email'} current={profile.email} onClose={() => setDialog('')} onDone={() => { setDialog(''); onUpdate() }} />
      <WeChatBindDialog open={dialog === 'wechat'} qr={typeof status.wechat_qrcode === 'string' ? status.wechat_qrcode : ''} onClose={() => setDialog('')} onDone={() => { setDialog(''); onUpdate() }} />
      <TelegramBindDialog open={dialog === 'telegram'} bot={String(status.telegram_bot_name ?? '')} onClose={() => setDialog('')} onDone={() => { setDialog(''); onUpdate() }} />
    </>
  )
}

function EmailBindDialog({ open, current, onClose, onDone }: { open: boolean; current?: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const { requestProof } = useSecureVerification()
  const [email, setEmail] = useState('')
  const [flow, setFlow] = useState<{ flow_token: string; email: string; current_email?: string; old_email_required?: boolean; resend_at: number; expires_at: number } | null>(null)
  const [newCode, setNewCode] = useState('')
  const [oldCode, setOldCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => { if (!open) { setEmail(''); setFlow(null); setNewCode(''); setOldCode(''); setErr('') } }, [open])
  useEffect(() => { if (!flow) return; const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t) }, [flow])
  if (!open) return null
  const expired = !!flow && now >= flow.expires_at
  const resendIn = flow ? Math.max(0, Math.ceil(flow.resend_at - now)) : 0
  const apply = (d: any) => { setFlow(d); setEmail(d.email ?? email); setNewCode(''); setOldCode(''); setNow(Date.now() / 1000) }
  const submit = async () => {
    setErr('')
    if (!flow) {
      const e = email.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 50) { setErr('请输入有效的邮箱地址'); return }
      setBusy(true)
      try {
        const proof = await requestProof('account.binding.bind', { provider: 'email', email: e }, { title: '绑定邮箱' })
        const r = await api('POST', '/api/oauth/email/bind/start', { email: e }, proofOptions(proof))
        r.success && r.data?.flow_token ? apply(r.data) : setErr(r.message || '发送失败')
      } catch (x) { if (!isCancel(x)) setErr(msg(x)) } finally { setBusy(false) }
      return
    }
    if (expired) return
    if (!/^\d{6}$/.test(newCode.trim())) { setErr('请输入新邮箱收到的 6 位验证码'); return }
    if (flow.old_email_required && !/^\d{6}$/.test(oldCode.trim())) { setErr('请输入当前邮箱收到的 6 位验证码'); return }
    setBusy(true)
    try {
      const r = await api('POST', '/api/oauth/email/bind', { flow_token: flow.flow_token, new_code: newCode.trim(), old_code: oldCode.trim() }, { singleUseAuthorization: true })
      r.success ? (toast('邮箱已绑定'), onDone()) : setErr(r.message || '验证失败')
    } catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }
  const resend = async () => {
    if (!flow || resendIn > 0 || expired) return
    setBusy(true); setErr('')
    try { const r = await api('POST', '/api/oauth/email/bind/resend', { flow_token: flow.flow_token }, { singleUseAuthorization: true }); r.success && r.data ? (apply(r.data), toast('验证码已重新发送')) : setErr(r.message || '发送失败') }
    catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="绑定邮箱"
      footer={<><button className="btn" onClick={onClose}>取消</button>{expired ? <button className="btn btn-primary" onClick={() => { setFlow(null); setErr('') }}>重新开始</button> : <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '处理中…' : flow ? '确认绑定' : '发送验证码'}</button>}</>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="small text-2">{current ? `当前邮箱：${current}。输入新邮箱以更换。` : '为账户绑定一个邮箱地址。'}</p>
        <Field label="邮箱地址" htmlFor="eb-email"><input id="eb-email" className="input" type="email" autoComplete="email" value={email} disabled={busy || !!flow} onChange={(e) => setEmail(e.target.value)} data-autofocus /></Field>
        {flow && <>
          <p className="small text-2">{flow.old_email_required ? '请分别输入当前邮箱和新邮箱收到的验证码。' : '请输入新邮箱收到的验证码。'}</p>
          <Field label="新邮箱验证码" htmlFor="eb-new"><input id="eb-new" className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={newCode} disabled={busy || expired} onChange={(e) => setNewCode(e.target.value)} /></Field>
          {flow.old_email_required && <Field label={`当前邮箱验证码（${flow.current_email ?? current ?? ''}）`} htmlFor="eb-old"><input id="eb-old" className="input mono" inputMode="numeric" maxLength={6} value={oldCode} disabled={busy || expired} onChange={(e) => setOldCode(e.target.value)} /></Field>}
          {expired ? <div className="alert alert-warn" role="alert">验证已过期，请重新开始。</div>
            : <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy || resendIn > 0} onClick={resend}>{resendIn > 0 ? `${resendIn} 秒后可重发` : '重新发送验证码'}</button>}
        </>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </form>
    </Dialog>
  )
}

function WeChatBindDialog({ open, qr, onClose, onDone }: { open: boolean; qr: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const { requestProof } = useSecureVerification()
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!open) { setCode(''); setErr('') } }, [open])
  if (!open) return null
  const submit = async () => {
    const c = code.trim()
    if (!c) { setErr('请输入验证码'); return }
    if (c.length > 128) { setErr('验证码无效'); return }
    setBusy(true); setErr('')
    try {
      const proof = await requestProof('account.binding.bind', { provider: 'wechat', code: c }, { title: '绑定微信' })
      const r = await api('POST', '/api/oauth/wechat/bind', { code: c }, proofOptions(proof))
      r.success ? (toast('微信已绑定'), onDone()) : setErr(r.message || '绑定失败')
    } catch (e) { if (!isCancel(e)) setErr(msg(e)) } finally { setBusy(false) }
  }
  const safeQr = /^https?:\/\//i.test(qr) || qr.startsWith('/') ? qr : ''
  return (
    <Dialog open onClose={onClose} title="绑定微信" footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '绑定中…' : '绑定'}</button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {safeQr ? <img src={safeQr} alt="微信公众号二维码" width={180} height={180} style={{ alignSelf: 'center', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', objectFit: 'contain' }} />
          : <p className="small muted">管理员未配置公众号二维码，请联系管理员。</p>}
        <p className="small text-2">扫码关注公众号，发送「验证码」获取验证码后填入。</p>
        <Field label="验证码" htmlFor="wx-code"><input id="wx-code" className="input" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} data-autofocus /></Field>
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </form>
    </Dialog>
  )
}

function TelegramBindDialog({ open, bot, onClose, onDone }: { open: boolean; bot: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const box = useRef<HTMLDivElement | null>(null)
  const [flow, setFlow] = useState<{ token: string; url: string } | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const start = async () => {
    setErr(''); setFlow(null)
    if (isDemo()) { setErr('演示模式不连接 Telegram，未发起绑定。'); return }
    setLoading(true)
    try {
      const r = await api('POST', '/api/oauth/telegram/bind/start')
      if (!r.success || !r.data?.callback_url) throw new Error(r.message || '无法开始 Telegram 绑定')
      setFlow({ token: r.data.flow_token, url: new URL(r.data.callback_url, location.origin).toString() })
    } catch (e) { setErr(msg(e, '无法开始 Telegram 绑定')) } finally { setLoading(false) }
  }
  useEffect(() => { if (open) void start(); else { setFlow(null); setErr('') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !flow) return
    const on = (ev: MessageEvent) => {
      if (ev.origin !== location.origin) return
      const m = ev.data as any
      if (!m || m.type !== TELEGRAM_BIND_RESULT_MESSAGE || m.flow_token !== flow.token) return
      if (!m.success) { setErr(m.code ? `Telegram 绑定失败（${m.code}），请重试。` : 'Telegram 绑定失败，请重试。'); return }
      toast('Telegram 已绑定'); onDone()
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [open, flow, onDone, toast])
  useEffect(() => {
    const el = box.current
    if (!el || !flow || !bot) return
    el.replaceChildren()
    const s = document.createElement('script')
    s.async = true; s.src = 'https://telegram.org/js/telegram-widget.js?22'
    s.setAttribute('data-telegram-login', bot.replace(/^@/, '')); s.setAttribute('data-size', 'large')
    s.setAttribute('data-auth-url', flow.url); s.setAttribute('data-request-access', 'write')
    el.appendChild(s)
    return () => el.replaceChildren()
  }, [flow, bot])
  if (!open) return null
  return (
    <Dialog open onClose={onClose} title="绑定 Telegram" footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <p className="small text-2">点击下方按钮，在 Telegram 中授权机器人{bot ? <> <b className="mono">@{bot.replace(/^@/, '')}</b></> : ''}。授权完成后自动绑定。</p>
        {!bot && <div className="alert alert-warn">管理员未配置 Telegram 机器人名称。</div>}
        {loading && <div className="skeleton" style={{ width: 200, height: 40 }} aria-label="加载中" />}
        <div ref={box} style={{ minHeight: 40 }} />
        {err && <div className="stack-sm" style={{ alignItems: 'center' }}><div className="alert alert-danger" role="alert">{err}</div>{!isDemo() && <button className="btn btn-sm" onClick={start}>重试</button>}</div>}
      </div>
    </Dialog>
  )
}
