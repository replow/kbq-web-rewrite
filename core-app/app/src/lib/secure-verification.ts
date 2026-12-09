// Security Proof (step-up verification) — behaviour contract of rc.52
// web/src/features/auth/secure-verification/{types,api}.ts + web/src/lib/secure-verification.ts:
//   GET  /api/verify/methods?scope=<scope>            -> VerificationRequirements
//   POST /api/verify { method, scope, context?, code | password | password_encrypted+encryption_key_id } -> SecurityProof
//   Passkey: POST /api/user/passkey/verify/begin { scope, rp_id?, context? } -> navigator.credentials.get
//            POST /api/user/passkey/verify/finish { flow_token, credential } (singleUseAuthorization)
//   The business request then sends `X-Security-Proof: <proof_token>` with singleUseAuthorization.
// A proof is only accepted when it matches the requested scope + method and is unexpired.
// UI lives in components/SecureVerification.tsx.
import { api, type ApiResp } from './api'
import { getMode } from './mode'
import { getPasskeyAssertion, isWebAuthnSupported, WebAuthnError } from './webauthn'
import { encryptPassword } from './password-encryption'
import { buildOAuthAuthorizationUrl, createOAuthAuthorization, openOAuthPopup } from './oauth'

export type VerificationMethod = '2fa' | 'passkey' | 'password' | 'oauth' | 'session'
export const SECURITY_PROOF_SCOPES = [
  'channel.key.read', 'passkey.register', 'passkey.delete', '2fa.setup', '2fa.disable', '2fa.backup_codes.regenerate',
  'access_token.generate', 'access_token.update', 'access_token.revoke', 'account.binding.bind', 'account.binding.unbind',
  'account.password.set', 'account.password.change', 'account.delete',
  'admin.user.create', 'admin.user.update', 'admin.user.delete', 'admin.user.manage', 'admin.user.passkey.reset',
  'admin.user.2fa.disable', 'admin.user.binding.clear',
] as const
export type SecurityProofScope = (typeof SECURITY_PROOF_SCOPES)[number]

/** Context shape per scope (rc.52 VerificationOperation). The server binds the proof to this exact context. */
export interface ScopeContext {
  'channel.key.read': { channel_id: number }
  'account.binding.bind': { provider: string; email?: string; code?: string }
  'account.binding.unbind': { provider_id: number }
  'admin.user.create': { role: number }
  'admin.user.update': { user_id: number }
  'admin.user.delete': { user_id: number }
  'admin.user.passkey.reset': { user_id: number }
  'admin.user.2fa.disable': { user_id: number }
  'admin.user.manage': { user_id: number; action: 'disable' | 'enable' | 'promote' | 'demote' }
  'admin.user.binding.clear': { user_id: number; binding_type: string } | { user_id: number; provider_id: number }
  'access_token.generate': { scopes: string[]; expires_at: number }
  'access_token.update': { token_id: number; scopes: string[] }
  'access_token.revoke': { token_id: number } | { legacy: true }
}
export type ContextFor<S extends string> = S extends keyof ScopeContext ? ScopeContext[S] : Record<string, never> | undefined

export interface SecurityProof { proof_token: string; expires_at: number; method: VerificationMethod; scope: string }
export interface MethodOption { method: VerificationMethod; available: boolean; reason?: string }
export interface VerificationRequirements {
  scope: string
  methods: MethodOption[]
  oauth_providers: { slug: string; name: string }[]
  password_encryption_enabled: boolean
  /** Set by the demo mock only. */
  demo?: boolean
}
export type VerificationInput =
  | { method: '2fa'; code: string }
  | { method: 'password'; password: string }
  | { method: 'passkey'; rpID?: string }
  | { method: 'oauth'; provider: string }
  | { method: 'session' }
export interface VerificationOperation { scope: string; context?: Record<string, unknown> }

export class AuthOperationError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) { super(message); this.name = 'AuthOperationError'; this.code = code }
  static from(e: unknown, fallback = '验证失败，请重试'): AuthOperationError {
    if (e instanceof AuthOperationError) return e
    if (e instanceof WebAuthnError) return new AuthOperationError(e.message, e.code === 'cancelled' ? 'PASSKEY_CANCELLED' : undefined)
    if (e instanceof DOMException && e.name === 'AbortError') return new AuthOperationError('已取消', 'AUTH_CANCELLED')
    const err = e as { message?: string; code?: string } | undefined
    return new AuthOperationError(translateAuthMessage(err?.message) || fallback, err?.code)
  }
}

/** Server messages are fixed English keys (controller/secure_verification.go); show them in Chinese. */
const MESSAGES: Record<string, string> = {
  'The current sign-in method does not support security verification': '当前登录方式不支持安全验证，请使用账号密码等方式重新登录',
  'This Passkey domain is not available on this website. Use its original website or another verification method.': '该 Passkey 所属域名在本站不可用，请到原站点使用或选择其他验证方式',
  'Invalid Passkey domain. Enter a domain without a scheme, port, path or wildcard.': 'Passkey 域名无效',
  'This verification method is not allowed for this action.': '该操作不允许使用此验证方式',
  'Verification does not match this action.': '验证结果与当前操作不匹配',
  'Verification flow expired': '验证流程已过期，请重试',
  'Verification failed. Please try again.': '验证失败，请重试',
  'Please try again later.': '服务暂时不可用，请稍后重试',
  'Invalid parameters': '参数无效',
}
export function translateAuthMessage(m?: string): string | undefined {
  if (!m) return m
  return MESSAGES[m] ?? m
}

function result<T>(r: ApiResp<T>, fallback = '验证失败，请重试'): T {
  if (!r.success || r.data === undefined) throw new AuthOperationError(translateAuthMessage(r.message) || fallback, r.code)
  return r.data
}

export async function checkVerificationMethods(scope: string, signal?: AbortSignal): Promise<VerificationRequirements> {
  const req = result(await api<VerificationRequirements>('GET', '/api/verify/methods', { scope }, { signal }), '无法获取可用的验证方式')
  const passkeyOk = getMode() !== 'demo' && isWebAuthnSupported()
  return {
    ...req,
    methods: (req.methods ?? []).map((o) => {
      if (o.method === 'passkey' && o.available && !passkeyOk) return { ...o, available: false, reason: '当前设备或浏览器不支持 Passkey 验证' }
      if (o.method === 'oauth' && o.available && (getMode() === 'demo' || !(req.oauth_providers ?? []).length)) {
        return { ...o, available: false, reason: getMode() === 'demo' ? '演示模式不连接第三方授权' : '没有可用于验证的已绑定账号' }
      }
      return o
    }),
    oauth_providers: req.oauth_providers ?? [],
    password_encryption_enabled: !!req.password_encryption_enabled,
  }
}

/* ---------- Passkey: remembered RP ID (hint only, never authorizes anything) ---------- */
const RP_KEY = 'kbq.passkey.rp-id'
const rememberRP = (rp?: string) => { if (rp) try { localStorage.setItem(RP_KEY, rp) } catch { /* optional */ } }
export interface PasskeyDomains { rpID?: string; rpIDs: string[] }

async function verifyPasskey(op: VerificationOperation, signal: AbortSignal, rpID?: string, onDomains?: (d: PasskeyDomains) => void): Promise<SecurityProof> {
  let remembered: string | undefined
  try { const v = localStorage.getItem(RP_KEY); if (v && v.length <= 253) remembered = v } catch { /* optional */ }
  const begin = async (rp?: string) => result<any>(await api('POST', '/api/user/passkey/verify/begin',
    { scope: op.scope, ...(rp ? { rp_id: rp } : {}), ...(op.context ? { context: op.context } : {}) }, { signal }))
  let payload: any
  try { payload = await begin(rpID ?? remembered) } catch (e) {
    const f = AuthOperationError.from(e)
    if (rpID || !remembered || f.code !== 'PASSKEY_RP_ID_UNAVAILABLE') throw f
    try { localStorage.removeItem(RP_KEY) } catch { /* optional */ }
    payload = await begin()
  }
  signal.throwIfAborted()
  if (!payload?.flow_token) throw new AuthOperationError('验证流程已过期，请重试')
  const pk = payload.options?.publicKey ?? payload.publicKey ?? payload.options
  const usedRP: string | undefined = typeof pk?.rpId === 'string' ? pk.rpId : undefined
  const rpIDs = Array.isArray(payload.rp_ids) ? payload.rp_ids.filter((x: unknown): x is string => typeof x === 'string') : usedRP ? [usedRP] : []
  onDomains?.({ rpID: usedRP, rpIDs })
  const credential = await getPasskeyAssertion(payload, signal)
  signal.throwIfAborted()
  const proof = result<SecurityProof>(await api('POST', '/api/user/passkey/verify/finish',
    { flow_token: payload.flow_token, credential }, { signal, singleUseAuthorization: true }))
  if (proof.proof_token && proof.method === 'passkey' && proof.scope === op.scope) rememberRP(usedRP)
  return proof
}

/**
 * OAuth (rc.52 verifyOAuth): popup → POST /api/oauth/state {provider, intent:'verify', scope, context}
 * → provider → /oauth/:provider relays {code,state} by postMessage → opener GET /api/oauth/:provider
 * (singleUseAuthorization) returns the SecurityProof → exchange.finish() tells the popup to close.
 */
async function verifyOAuth(provider: string, op: VerificationOperation, signal: AbortSignal): Promise<SecurityProof> {
  if (!provider) throw new AuthOperationError('请选择一个已绑定的账号')
  const exchange = await openOAuthPopup({
    provider, intent: 'verify', signal,
    prepare: async (popupSignal) => {
      const [auth, status] = await Promise.all([
        createOAuthAuthorization(provider, 'verify', { scope: op.scope, context: op.context, signal: popupSignal }),
        api<Record<string, any>>('GET', '/api/status', undefined, { signal: popupSignal }).then((r) => result(r, '无法读取站点配置')),
      ])
      return { state: auth.state, url: auth.authorizationUrl ?? buildOAuthAuthorizationUrl(provider, auth.state, status) }
    },
  })
  try {
    const cb = exchange.callback
    const proof = result(await api<SecurityProof>('GET', `/api/oauth/${encodeURIComponent(provider)}`,
      { state: cb.state, code: cb.code, error: cb.error, error_description: cb.errorDescription },
      { signal: exchange.signal, singleUseAuthorization: true }))
    exchange.signal.throwIfAborted()
    exchange.finish({ success: true })
    return proof
  } catch (e) {
    const f = AuthOperationError.from(e)
    exchange.finish({ success: false, message: f.message })
    throw f
  }
}

/** Exchange one verification input for a proof. Throws AuthOperationError. */
export async function verify(input: VerificationInput, op: VerificationOperation, passwordEncryption: boolean, signal: AbortSignal,
  onDomains?: (d: PasskeyDomains) => void): Promise<SecurityProof> {
  try {
    const fields = { scope: op.scope, ...(op.context ? { context: op.context } : {}) }
    let proof: SecurityProof
    switch (input.method) {
      case 'session':
        proof = result(await api<SecurityProof>('POST', '/api/verify', { method: 'session', ...fields }, { signal }))
        break
      case '2fa':
        proof = result(await api<SecurityProof>('POST', '/api/verify', { method: '2fa', ...fields, code: input.code.trim() }, { signal }))
        break
      case 'password': {
        const pw = passwordEncryption ? await encryptPassword(input.password) : { password: input.password }
        signal.throwIfAborted()
        proof = result(await api<SecurityProof>('POST', '/api/verify', { method: 'password', ...fields, ...pw }, { signal }))
        break
      }
      case 'passkey':
        proof = await verifyPasskey(op, signal, input.rpID, onDomains)
        break
      case 'oauth':
        // Called synchronously from the provider button's click so window.open is not blocked.
        proof = await verifyOAuth(input.provider, op, signal)
        break
    }
    signal.throwIfAborted()
    if (!proof?.proof_token || proof.scope !== op.scope || proof.method !== input.method || proof.expires_at * 1000 <= Date.now()) {
      throw new AuthOperationError('未获得有效的验证凭证')
    }
    return proof
  } catch (e) {
    throw AuthOperationError.from(e)
  }
}

/** Header helper for the business request: api(m, url, body, proofOptions(proof)). */
export const proofOptions = (proof: string) => ({ headers: { 'X-Security-Proof': proof }, singleUseAuthorization: true })
