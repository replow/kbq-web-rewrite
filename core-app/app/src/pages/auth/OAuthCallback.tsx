import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { consumeOAuthLoginRedirect, OAUTH_POPUP_CALLBACK_MESSAGE, OAUTH_POPUP_RESULT_MESSAGE, parseTelegramBindCallback, resolveOAuthCallbackMode, TELEGRAM_BIND_RESULT_MESSAGE, type OAuthIntent } from '../../lib/oauth'
import { AuthShell } from './AuthShell'
import { handleLoginResult } from './auth-flow'
import { useAdmin } from '../../modules/admin/context'

type Phase = { kind: 'working' } | { kind: 'error'; msg: string } | { kind: 'done'; msg: string }

const PROVIDER_LABEL: Record<string, string> = { github: 'GitHub', discord: 'Discord', oidc: 'OIDC', linuxdo: 'LinuxDO', telegram: 'Telegram', wechat: '微信' }

/**
 * /oauth/:provider (原站 routes/oauth/$provider.tsx).
 *  - telegram_bind=success|error&flow_token&error_code → post TELEGRAM_BIND_RESULT_MESSAGE to opener, close.
 *  - bind / verify (popup stamped by lib/oauth openOAuthPopup): relay {type: OAUTH_POPUP_CALLBACK_MESSAGE,
 *    intent, provider, code, state, error, errorDescription} to the opener, which performs the
 *    authenticated exchange (bind result / SecurityProof) and answers OAUTH_POPUP_RESULT_MESSAGE.
 *  - login: GET /api/oauth/:provider?code&state&error&error_description → AuthBundle or 2FA challenge.
 */
export function OAuthProviderCallback() {
  const { provider = '' } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const label = PROVIDER_LABEL[provider.toLowerCase()] ?? provider
  useTitle(`${label} 授权回调`)
  const code = sp.get('code') ?? '', state = sp.get('state') ?? ''
  const tg = provider === 'telegram' ? parseTelegramBindCallback(sp) : null
  const [mode] = useState<OAuthIntent>(() => (tg ? 'bind' : resolveOAuthCallbackMode(provider, state)))
  const [phase, setPhase] = useState<Phase>({ kind: 'working' })
  const started = useRef(false)
  useEffect(() => {
    const closeSoon = () => window.setTimeout(() => window.close(), 1500)
    if (tg) {
      const opener = window.opener as Window | null
      if (tg.kind !== 'result' || !opener || opener.closed) { setPhase({ kind: 'error', msg: 'Telegram 绑定失败，请回到原窗口重试。' }); closeSoon(); return }
      opener.postMessage({ type: TELEGRAM_BIND_RESULT_MESSAGE, flow_token: tg.flowToken, success: tg.success, code: tg.code }, location.origin)
      setPhase(tg.success ? { kind: 'done', msg: 'Telegram 绑定结果已回传，可关闭此窗口。' } : { kind: 'error', msg: `Telegram 绑定失败${tg.code ? `（${tg.code}）` : ''}` })
      window.close()
      return
    }
    if (mode === 'bind' || mode === 'verify') {
      const opener = window.opener as Window | null
      if (!opener || opener.closed) { setPhase({ kind: 'error', msg: '发起授权的窗口已不可用，请回到原页面重试。' }); return }
      let delayed: number | undefined
      const deadline = window.setTimeout(() => { setPhase({ kind: 'error', msg: '授权超时，请重试。' }); delayed = closeSoon() }, 30_000)
      const onResult = (ev: MessageEvent) => {
        if (ev.origin !== location.origin || ev.source !== opener) return
        const r = ev.data as any
        if (!r || r.type !== OAUTH_POPUP_RESULT_MESSAGE || r.intent !== mode || r.provider !== provider || r.state !== state) return
        window.clearTimeout(deadline)
        if (r.success) { setPhase({ kind: 'done', msg: mode === 'bind' ? '绑定成功，窗口即将关闭。' : '身份验证完成，窗口即将关闭。' }); window.close(); return }
        setPhase({ kind: 'error', msg: r.message || '授权失败' }); delayed = closeSoon()
      }
      window.addEventListener('message', onResult)
      opener.postMessage({ type: OAUTH_POPUP_CALLBACK_MESSAGE, intent: mode, provider, code, state, error: sp.get('error') ?? undefined, errorDescription: sp.get('error_description') ?? undefined }, location.origin)
      return () => { window.removeEventListener('message', onResult); window.clearTimeout(deadline); if (delayed !== undefined) window.clearTimeout(delayed) }
    }
    if (!code && !sp.get('error')) { setPhase({ kind: 'error', msg: '回调缺少授权码（code），无法完成登录。' }); return }
    // the authorization code is single-use: never exchange it twice (StrictMode re-runs effects)
    if (started.current) return
    started.current = true
    api('GET', `/api/oauth/${encodeURIComponent(provider)}`, { code: code || undefined, state, error: sp.get('error') ?? undefined, error_description: sp.get('error_description') ?? undefined }).then((r) => {
      if (!r.success) { setPhase({ kind: 'error', msg: r.message || `${label} 授权失败` }); return }
      try { nav(handleLoginResult(r.data, sp.get('redirect') ?? consumeOAuthLoginRedirect(state)), { replace: true }) } catch (e) { setPhase({ kind: 'error', msg: (e as Error).message }) }
    }).catch((e) => setPhase({ kind: 'error', msg: e.message }))
  }, [])
  const headline = mode === 'bind' ? `正在绑定 ${label} 账号` : mode === 'verify' ? `正在验证 ${label} 账号` : `正在使用 ${label} 登录`
  return (
    <AuthShell title={`${label} 授权`} lead={headline}>
      <div aria-live="polite">
        {phase.kind === 'working' && <div className="state" aria-busy="true"><div className="skeleton" style={{ width: 200 }} />正在处理授权结果…<span className="small">{mode === 'login' ? '完成后将自动跳转。' : '请回到原窗口继续。'}</span></div>}
        {phase.kind === 'error' && <div className="stack"><div className="alert alert-danger" role="alert">{phase.msg}</div>{mode === 'login' ? <Link className="btn" to="/sign-in">返回登录</Link> : <button className="btn" onClick={() => window.close()}>关闭窗口</button>}</div>}
        {phase.kind === 'done' && <div className="stack"><div className="alert alert-info">{phase.msg}</div><button className="btn" onClick={() => window.close()}>关闭窗口</button></div>}
      </div>
    </AuthShell>
  )
}

/** /oauth — WeChat code exchange (原站 (auth)/oauth.tsx). */
export function WechatOAuth() {
  useTitle('微信登录')
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const [err, setErr] = useState('')
  useEffect(() => {
    const code = sp.get('code')
    if (sp.get('provider') !== 'wechat' || !code) { setErr('缺少微信授权码或 provider 不受支持。'); return }
    api('GET', '/api/oauth/wechat', { code }).then((r) => {
      if (r.success) { try { nav(handleLoginResult(r.data, sp.get('redirect')), { replace: true }) } catch (e) { setErr((e as Error).message) } } else setErr(r.message || '微信登录失败')
    })
  }, [])
  return (
    <AuthShell title="微信登录">
      {err ? <div className="stack"><div className="alert alert-danger" role="alert">{err}</div><Link className="btn" to="/sign-in">返回登录</Link></div> : <div className="state" aria-busy="true">处理中…</div>}
    </AuthShell>
  )
}

/** /oauth/plugin/:key/callback — channel plugin credential login result (admin). */
export function PluginCallback() {
  const { key = '' } = useParams()
  const [sp] = useSearchParams()
  const { api: adminApi } = useAdmin()
  useTitle('插件授权回调')
  const [phase, setPhase] = useState<Phase>({ kind: 'working' })
  useEffect(() => {
    // rc.52 forwards every callback query parameter: {plugin, params}
    const params = Object.fromEntries(sp.entries())
    if (!Object.keys(params).length) { setPhase({ kind: 'error', msg: '回调缺少参数。请回到渠道编辑页重新发起插件登录。' }); return }
    adminApi.completePluginOAuth(key, params).then(
      (r) => setPhase(r.ok ? { kind: 'done', msg: r.message || '插件凭据已保存，可返回渠道列表。' } : { kind: 'error', msg: r.message || '插件登录失败' }),
      (e) => setPhase({ kind: 'error', msg: e instanceof Error ? e.message : '插件登录失败' }))
  }, [])
  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: 'var(--fs-xl)' }}>插件授权：{key}</h1>
      {phase.kind === 'working' && <div className="state" aria-busy="true">处理中…</div>}
      {phase.kind === 'error' && <div className="alert alert-danger" role="alert">{phase.msg}</div>}
      {phase.kind === 'done' && <div className="alert alert-info">{phase.msg}</div>}
      <Link className="btn" to="/channels" style={{ alignSelf: 'flex-start' }}>返回渠道</Link>
    </div>
  )
}
