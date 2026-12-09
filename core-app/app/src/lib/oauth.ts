// Third-party OAuth helpers (原站 lib/oauth.ts, features/auth/api.ts createOAuthAuthorization,
// features/auth/lib/oauth-callback-mode.ts, oauth-popup.ts, oauth-bind-window.ts, constants.ts).
//
// Flows:
//  login  : POST /api/oauth/state {provider, intent:'login', aff} → state (or {flow_token, authorization_url})
//           → window.open(authUrl, '_self') → /oauth/:provider?code&state → GET /api/oauth/:provider?code&state
//  bind / verify (popup): opener opens a blank popup, stamps sessionStorage `oauth_popup_flow:<provider>`
//           = {state,intent}, navigates it to the provider. The callback page posts
//           {type: OAUTH_POPUP_CALLBACK_MESSAGE, intent, provider, code, state, error, errorDescription}
//           to the opener; the OPENER performs GET /api/oauth/:provider (bind → success, verify →
//           SecurityProof {proof_token,...}) and answers {type: OAUTH_POPUP_RESULT_MESSAGE, intent,
//           provider, state, success, message}; the popup then closes.
//  telegram bind: /oauth/telegram?telegram_bind=success|error&flow_token=..&error_code=.. posts
//           {type: TELEGRAM_BIND_RESULT_MESSAGE, flow_token, success, code} to the opener.
import { api, type ApiOptions } from './api'

export const OAUTH_POPUP_CALLBACK_MESSAGE = 'oauth:popup:callback'
export const OAUTH_POPUP_RESULT_MESSAGE = 'oauth:popup:result'
export const TELEGRAM_BIND_RESULT_MESSAGE = 'telegram:binding:result'
const POPUP_FLOW_PREFIX = 'oauth_popup_flow:'

export type OAuthIntent = 'login' | 'bind' | 'verify'
export interface CustomOAuthProviderInfo { id?: number; name: string; slug: string; icon?: string; client_id: string; authorization_endpoint: string; scopes?: string }

/* ---------------- state ---------------- */
export async function createOAuthAuthorization(provider: string, intent: OAuthIntent, opts?: {
  scope?: string; context?: Record<string, unknown>; proofToken?: string; signal?: AbortSignal
}): Promise<{ state: string; authorizationUrl?: string }> {
  let aff = ''
  if (intent === 'login') { try { aff = localStorage.getItem('kbq.aff') || '' } catch { /* ignore */ } }
  const o: ApiOptions = { signal: opts?.signal }
  if (opts?.proofToken) o.headers = { 'X-Security-Proof': opts.proofToken }
  if (intent === 'bind') o.singleUseAuthorization = true
  const r = await api<any>('POST', '/api/oauth/state', {
    provider, intent, aff: aff || undefined, scope: opts?.scope, ...(opts?.context ? { context: opts.context } : {}),
  }, o)
  if (r.success) {
    if (typeof r.data === 'string' && r.data) return { state: r.data }
    if (typeof r.data?.flow_token === 'string') return { state: r.data.flow_token, authorizationUrl: r.data.authorization_url }
  }
  throw new Error(r.message || '无法初始化第三方授权')
}

/* ---------------- authorization URLs (exact 原站 construction) ---------------- */
export function buildOAuthAuthorizationUrl(provider: string, state: string, status: Record<string, any>): string {
  const origin = window.location.origin
  switch (provider) {
    case 'github':
      if (status.github_client_id) return `https://github.com/login/oauth/authorize?client_id=${status.github_client_id}&state=${state}&scope=user:email`
      break
    case 'discord':
      if (status.discord_client_id) {
        const u = new URL('https://discord.com/oauth2/authorize')
        u.searchParams.set('client_id', status.discord_client_id); u.searchParams.set('redirect_uri', `${origin}/oauth/discord`)
        u.searchParams.set('response_type', 'code'); u.searchParams.set('scope', 'identify+openid'); u.searchParams.set('state', state)
        return u.toString()
      }
      break
    case 'oidc':
      if (status.oidc_authorization_endpoint && status.oidc_client_id) {
        const u = new URL(status.oidc_authorization_endpoint)
        u.searchParams.set('client_id', status.oidc_client_id); u.searchParams.set('redirect_uri', `${origin}/oauth/oidc`)
        u.searchParams.set('response_type', 'code'); u.searchParams.set('scope', 'openid profile email'); u.searchParams.set('state', state)
        return u.toString()
      }
      break
    case 'linuxdo':
      if (status.linuxdo_client_id) return `https://connect.linux.do/oauth2/authorize?response_type=code&client_id=${status.linuxdo_client_id}&state=${state}`
      break
    default: {
      const custom = (status.custom_oauth_providers as CustomOAuthProviderInfo[] | undefined)?.find((c) => c.slug === provider)
      if (custom) {
        const u = new URL(custom.authorization_endpoint)
        u.searchParams.set('client_id', custom.client_id); u.searchParams.set('redirect_uri', `${origin}/oauth/${provider}`)
        u.searchParams.set('response_type', 'code'); u.searchParams.set('state', state)
        if (custom.scopes) u.searchParams.set('scope', custom.scopes)
        return u.toString()
      }
    }
  }
  throw new Error('该第三方登录未配置 Client ID 或授权地址')
}

/* ---------------- login redirect memo ---------------- */
export function rememberOAuthLoginRedirect(state: string, redirect?: string) {
  if (!redirect) return
  try { sessionStorage.setItem(`oauth_login_redirect:${state}`, redirect) } catch { /* ignore */ }
}
export function consumeOAuthLoginRedirect(state: string): string | null {
  try { const k = `oauth_login_redirect:${state}`; const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v } catch { return null }
}

/* ---------------- popup mode detection ---------------- */
function popupStorage(w: Window | null | undefined): Storage | null { try { return w?.sessionStorage ?? null } catch { return null } }

export function markOAuthPopup(popup: Window, provider: string, state: string, intent: 'bind' | 'verify'): boolean {
  const s = popupStorage(popup)
  if (!s || !provider || !state) return false
  try { const v = JSON.stringify({ state, intent }); s.setItem(`${POPUP_FLOW_PREFIX}${provider}`, v); return s.getItem(`${POPUP_FLOW_PREFIX}${provider}`) === v } catch { return false }
}

/** bind/verify only with our own stamp for this provider+state AND a live opener; otherwise login. */
export function resolveOAuthCallbackMode(provider: string, state: string): OAuthIntent {
  const opener = window.opener as Window | null
  const s = popupStorage(window)
  if (!opener || opener.closed || !s || !state) return 'login'
  try {
    const m = JSON.parse(s.getItem(`${POPUP_FLOW_PREFIX}${provider}`) || 'null')
    if (m && m.state === state && (m.intent === 'bind' || m.intent === 'verify')) return m.intent
  } catch { /* ignore */ }
  return 'login'
}

/* ---------------- telegram bind callback ---------------- */
export type TelegramBindCallback = { kind: 'result'; flowToken: string; success: boolean; code?: string } | { kind: 'invalid' } | null
export function parseTelegramBindCallback(q: URLSearchParams): TelegramBindCallback {
  const tb = q.get('telegram_bind')
  if (tb !== 'success' && tb !== 'error') return null
  const flowToken = q.get('flow_token')
  if (!flowToken) return { kind: 'invalid' }
  return tb === 'success' ? { kind: 'result', flowToken, success: true } : { kind: 'result', flowToken, success: false, code: q.get('error_code') || undefined }
}

/* ---------------- opener side: popup transport ---------------- */
export interface OAuthPopupExchange {
  callback: { provider: string; state: string; code?: string; error?: string; errorDescription?: string }
  signal: AbortSignal
  finish: (result: { success: boolean; message?: string }) => void
}

/**
 * Opens the provider in a popup and resolves with the callback (code/state) relayed by
 * /oauth/:provider. The caller performs the authenticated exchange (bind: GET /api/oauth/:provider;
 * verify: same GET returning a SecurityProof) and then calls finish().
 * Must be called synchronously from a user gesture (popup blockers).
 */
export function openOAuthPopup(opts: {
  provider: string; intent: 'bind' | 'verify'; signal?: AbortSignal
  prepare: (signal: AbortSignal) => Promise<{ state: string; url: string }>
}): Promise<OAuthPopupExchange> {
  if (opts.signal?.aborted) return Promise.reject(new Error('已取消'))
  const popup = window.open('', '_blank')
  if (!popup) return Promise.reject(new Error('授权弹窗被浏览器拦截，请允许弹出窗口后重试'))
  const ctl = new AbortController()
  return new Promise((resolve, reject) => {
    let state = '', received = false, done = false
    const cleanup = () => { window.removeEventListener('message', onMsg); opts.signal?.removeEventListener('abort', onAbort); clearInterval(watch); clearTimeout(deadline) }
    const fail = (e: unknown) => { if (done) return; done = true; ctl.abort(); cleanup(); if (!popup.closed) popup.close(); reject(e instanceof Error ? e : new Error(String(e))) }
    const onAbort = () => fail(new Error('已取消'))
    const finish: OAuthPopupExchange['finish'] = (result) => {
      if (done) return
      done = true; cleanup()
      if (!popup.closed) { popup.postMessage({ type: OAUTH_POPUP_RESULT_MESSAGE, intent: opts.intent, provider: opts.provider, state, ...result }, window.location.origin); popup.close() }
    }
    const onMsg = (ev: MessageEvent) => {
      if (received || done || !state || ev.origin !== window.location.origin || ev.source !== popup) return
      const m = ev.data as any
      if (!m || m.type !== OAUTH_POPUP_CALLBACK_MESSAGE || m.intent !== opts.intent || m.provider !== opts.provider || m.state !== state) return
      if (typeof m.code !== 'string' && typeof m.error !== 'string') return
      received = true; clearInterval(watch); clearTimeout(deadline); window.removeEventListener('message', onMsg)
      resolve({ callback: { provider: opts.provider, state, code: m.code || undefined, error: m.error, errorDescription: typeof m.errorDescription === 'string' ? m.errorDescription : undefined }, signal: ctl.signal, finish })
    }
    window.addEventListener('message', onMsg)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const watch = setInterval(() => { if (popup.closed && !received) fail(new Error('授权已取消（窗口已关闭）')) }, 500)
    const deadline = setTimeout(() => fail(new Error('授权超时，请重试')), 10 * 60_000)
    opts.prepare(ctl.signal).then((a) => {
      if (done || popup.closed) return
      state = a.state
      if (!markOAuthPopup(popup, opts.provider, state, opts.intent)) throw new Error('授权窗口存储不可用')
      popup.location.replace(a.url)
    }).catch(fail)
  })
}
