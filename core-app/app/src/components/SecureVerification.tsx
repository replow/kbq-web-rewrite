// <SecureVerificationProvider> + useSecureVerification(): one dialog per app that
// turns "this action needs step-up verification" into a one-time proof token.
//   const { requestProof } = useSecureVerification()
//   const proof = await requestProof('admin.user.delete', { user_id: 7 })   // rejects AuthOperationError('已取消') on cancel
//   await call('DELETE', '/api/user/7/', undefined, { headers: { 'X-Security-Proof': proof }, singleUseAuthorization: true })
// Behaviour follows rc.52 use-secure-verification.ts: a lone available `session`
// method (or a lone `password` method with initialPassword) completes without
// user input; passkey is preferred when available; one request at a time.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Dialog } from './ui'
import { Icon } from './Icon'
import {
  AuthOperationError, checkVerificationMethods, verify,
  type PasskeyDomains, type VerificationInput, type VerificationMethod, type VerificationRequirements,
} from '../lib/secure-verification'

export interface ProofRequestOptions {
  title?: string
  description?: string
  /** Password the user already typed for this action (e.g. current password). Used only when password is the sole method. */
  initialPassword?: string
}
export type RequestProof = (scope: string, context?: Record<string, unknown>, opts?: ProofRequestOptions) => Promise<string>

interface Req { scope: string; context?: Record<string, unknown>; title?: string; description?: string }
type State =
  | { phase: 'idle' }
  | { phase: 'loading'; req: Req }
  | { phase: 'error'; req: Req; error: string }
  | { phase: 'ready' | 'verifying'; req: Req; reqs: VerificationRequirements; input: VerificationInput | null; error?: string }

type Action =
  | { type: 'reset' } | { type: 'loading'; req: Req } | { type: 'loaded'; reqs: VerificationRequirements }
  | { type: 'input'; input: VerificationInput } | { type: 'submit' } | { type: 'error'; error: string }

function emptyInput(m: VerificationMethod | undefined, reqs: VerificationRequirements): VerificationInput | null {
  switch (m) {
    case '2fa': return { method: '2fa', code: '' }
    case 'password': return { method: 'password', password: '' }
    case 'passkey': return { method: 'passkey' }
    case 'oauth': return { method: 'oauth', provider: reqs.oauth_providers[0]?.slug ?? '' }
    default: return null
  }
}

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'reset': return { phase: 'idle' }
    case 'loading': return { phase: 'loading', req: a.req }
    case 'loaded': {
      if (s.phase !== 'loading') return s
      const avail = a.reqs.methods.filter((o) => o.available)
      const pref = avail.find((o) => o.method === 'passkey') ?? avail[0]
      return { phase: 'ready', req: s.req, reqs: a.reqs, input: emptyInput(pref?.method, a.reqs) }
    }
    case 'input':
      if (s.phase !== 'ready' || !s.reqs.methods.some((o) => o.method === a.input.method && o.available)) return s
      return { ...s, input: a.input, error: undefined }
    case 'submit': {
      if (s.phase !== 'ready') return s
      // Secrets are cleared as soon as they are submitted (原版行为).
      let input = s.input
      if (input?.method === 'password') input = { method: 'password', password: '' }
      if (input?.method === '2fa') input = { method: '2fa', code: '' }
      return { ...s, phase: 'verifying', input, error: undefined }
    }
    case 'error':
      if (s.phase === 'idle') return s
      if (s.phase === 'loading' || s.phase === 'error') return { phase: 'error', req: s.req, error: a.error }
      return { ...s, phase: 'ready', error: a.error }
  }
}

interface Pending { req: Req; controller: AbortController; resolve: (p: string) => void; reject: (e: unknown) => void; initialPassword?: string; submitting: boolean }

const Ctx = createContext<{ requestProof: RequestProof } | null>(null)

const cancelled = () => new AuthOperationError('已取消', 'AUTH_CANCELLED')

export function SecureVerificationProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { phase: 'idle' })
  const pending = useRef<Pending | null>(null)
  const [domains, setDomains] = useState<PasskeyDomains | null>(null)

  const cancel = useCallback(() => {
    const cur = pending.current
    pending.current = null
    if (cur) { cur.initialPassword = undefined; cur.controller.abort(); cur.reject(cancelled()) }
    setDomains(null)
    dispatch({ type: 'reset' })
  }, [])
  useEffect(() => () => { const cur = pending.current; pending.current = null; cur?.controller.abort(); cur?.reject(cancelled()) }, [])

  const finish = (cur: Pending, token: string) => {
    if (pending.current !== cur) return
    pending.current = null
    dispatch({ type: 'reset' })
    cur.resolve(token)
  }

  const load = useCallback(async (cur: Pending) => {
    dispatch({ type: 'loading', req: cur.req })
    try {
      const reqs = await checkVerificationMethods(cur.req.scope, cur.controller.signal)
      if (pending.current !== cur) return
      const only = reqs.methods.length === 1 && reqs.methods[0].available ? reqs.methods[0].method : null
      const initialPassword = cur.initialPassword
      cur.initialPassword = undefined
      if (only === 'password' && initialPassword !== undefined) {
        try {
          const p = await verify({ method: 'password', password: initialPassword }, cur.req, reqs.password_encryption_enabled, cur.controller.signal)
          finish(cur, p.proof_token)
        } catch (e) {
          if (pending.current !== cur) return
          pending.current = null
          dispatch({ type: 'reset' })
          cur.reject(AuthOperationError.from(e))
        }
        return
      }
      if (only === 'session') {
        const p = await verify({ method: 'session' }, cur.req, reqs.password_encryption_enabled, cur.controller.signal)
        finish(cur, p.proof_token)
        return
      }
      dispatch({ type: 'loaded', reqs })
    } catch (e) {
      if (pending.current === cur) dispatch({ type: 'error', error: AuthOperationError.from(e).message })
    }
  }, [])

  const requestProof = useCallback<RequestProof>((scope, context, opts) => {
    if (pending.current) return Promise.reject(new AuthOperationError('已有一个安全验证正在进行，请先完成或取消'))
    return new Promise<string>((resolve, reject) => {
      const cur: Pending = {
        req: { scope, context: context ? structuredClone(context) : undefined, title: opts?.title, description: opts?.description },
        controller: new AbortController(), resolve, reject, initialPassword: opts?.initialPassword, submitting: false,
      }
      pending.current = cur
      setDomains(null)
      void load(cur)
    })
  }, [load])

  const submit = useCallback(async (override?: VerificationInput) => {
    const cur = pending.current
    if (!cur || cur.submitting || state.phase !== 'ready') return
    const input = override ?? state.input
    if (!input || !state.reqs.methods.some((o) => o.method === input.method && o.available)) return
    cur.submitting = true
    if (override) dispatch({ type: 'input', input })
    dispatch({ type: 'submit' })
    try {
      const p = await verify(input, cur.req, state.reqs.password_encryption_enabled, cur.controller.signal,
        (d) => { if (pending.current === cur) setDomains(d) })
      finish(cur, p.proof_token)
    } catch (e) {
      if (pending.current !== cur) return
      const f = AuthOperationError.from(e)
      if (f.code === 'AUTH_CANCELLED') { cancel(); return }
      dispatch({ type: 'error', error: f.message })
    } finally {
      cur.submitting = false
    }
  }, [cancel, state])

  const retry = useCallback(() => { if (pending.current && state.phase === 'error') void load(pending.current) }, [load, state.phase])
  const setInput = useCallback((input: VerificationInput) => dispatch({ type: 'input', input }), [])
  const value = useMemo(() => ({ requestProof }), [requestProof])

  return (
    <Ctx.Provider value={value}>
      {children}
      <VerificationDialog state={state} domains={domains} onCancel={cancel} onRetry={retry} onInput={setInput} onVerify={submit} />
    </Ctx.Provider>
  )
}

/** Must be used under <SecureVerificationProvider> (mounted in main.tsx). */
export function useSecureVerification(): { requestProof: RequestProof } {
  const v = useContext(Ctx)
  if (!v) throw new Error('useSecureVerification 必须在 <SecureVerificationProvider> 内使用')
  return v
}

/* ---------------- dialog ---------------- */
const LABELS: Record<VerificationMethod, string> = { '2fa': '验证器动态码', passkey: 'Passkey', password: '账户密码', oauth: '已绑定账号', session: '当前登录会话' }

function VerificationDialog({ state, domains, onCancel, onRetry, onInput, onVerify }: {
  state: State; domains: PasskeyDomains | null; onCancel: () => void; onRetry: () => void
  onInput: (i: VerificationInput) => void; onVerify: (o?: VerificationInput) => void
}) {
  const id = useId()
  if (state.phase === 'idle') return null
  const ready = state.phase === 'ready' || state.phase === 'verifying' ? state : null
  const input = ready?.input ?? null
  const verifying = state.phase === 'verifying'
  const backup = state.req.scope !== '2fa.backup_codes.regenerate'
  let canVerify = state.phase === 'ready' && !!input && input.method !== 'oauth'
  if (input?.method === 'password') canVerify = canVerify && input.password.length > 0
  if (input?.method === '2fa') canVerify = canVerify && input.code.trim().length >= 6
  const error = 'error' in state ? state.error : undefined
  const formId = `${id}-form`
  const available = ready?.reqs.methods.filter((o) => o.available) ?? []
  const unavailable = ready?.reqs.methods.filter((o) => !o.available && o.reason) ?? []

  return (
    <Dialog open onClose={onCancel} title={<span className="row"><Icon name="shield" />{state.req.title ?? '安全验证'}</span>}
      footer={<>
        <button type="button" className="btn" onClick={onCancel}>取消</button>
        {state.phase === 'error' && <button type="button" className="btn btn-primary" onClick={onRetry}>重试</button>}
        {ready && input && input.method !== 'oauth' && <button type="submit" form={formId} className="btn btn-primary" disabled={!canVerify} aria-busy={verifying}>{verifying ? '验证中…' : '验证'}</button>}
      </>}>
      <div className="stack-sm">
        <p className="text-2 small">{state.req.description ?? '该操作较为敏感，请先确认身份。验证通过后获得一次性凭证，仅用于本次操作。'}</p>
        {ready?.reqs.demo && <div className="alert alert-info" role="note">演示验证，不连接真实后端：输入任意非空密码即可通过。</div>}
        {state.phase === 'loading' && <div role="status" aria-live="polite" className="text-3 small">正在获取可用的验证方式…</div>}
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        {ready && (
          <form id={formId} className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (canVerify) onVerify() }}>
            {!input ? (
              <div className="stack-sm small">
                <p>当前账户没有可用于此操作的验证方式。请先在「安全设置」中启用两步验证或 Passkey，或设置登录密码。</p>
              </div>
            ) : (<>
              {available.length > 1 && (
                <div className="seg" role="group" aria-label="验证方式">
                  {available.map((o) => (
                    <button key={o.method} type="button" style={{ minHeight: 36 }} aria-pressed={input.method === o.method} disabled={verifying}
                      onClick={() => { const n = emptyInput(o.method, ready.reqs); if (n) onInput(n) }}>{LABELS[o.method]}</button>
                  ))}
                </div>
              )}
              {input.method === 'password' && (
                <div className="field">
                  <label htmlFor={`${id}-pw`}>账户密码</label>
                  <input id={`${id}-pw`} className="input" type="password" autoComplete="current-password" autoFocus data-autofocus disabled={verifying}
                    value={input.password} onChange={(e) => onInput({ method: 'password', password: e.target.value })} />
                </div>
              )}
              {input.method === '2fa' && (
                <div className="field">
                  <label htmlFor={`${id}-otp`}>{backup ? '验证器动态码或备用码' : '验证器动态码'}</label>
                  <input id={`${id}-otp`} className="input" inputMode={backup ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={backup ? 9 : 6}
                    autoFocus data-autofocus disabled={verifying} value={input.code} onChange={(e) => onInput({ method: '2fa', code: e.target.value })} />
                  <div className="hint">{backup ? '输入 6 位动态码，或一个未使用过的备用码。' : '输入验证器 App 中的 6 位动态码。'}</div>
                </div>
              )}
              {input.method === 'passkey' && (
                <div className="stack-sm">
                  {domains && domains.rpIDs.length > 1 && (
                    <div className="field">
                      <label htmlFor={`${id}-rp`}>Passkey 所属域名</label>
                      <select id={`${id}-rp`} className="select" disabled={verifying} value={input.rpID ?? domains.rpID ?? ''}
                        onChange={(e) => onInput({ method: 'passkey', rpID: e.target.value || undefined })}>
                        {domains.rpIDs.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                      <div className="hint">如果设备上的 Passkey 注册在其他域名下，请选择后重新验证。</div>
                    </div>
                  )}
                  <p className="small text-2">点击「验证」后，浏览器会请求你用指纹、面容、PIN 或安全密钥确认。</p>
                </div>
              )}
              {input.method === 'oauth' && (
                <div className="stack-sm">
                  <p className="small text-2">使用已绑定到本账户的第三方账号确认身份，将在新窗口中打开授权页面。</p>
                  <div className="row-wrap">
                    {ready.reqs.oauth_providers.map((p) => (
                      <button key={p.slug} type="button" className="btn" disabled={verifying} style={{ minHeight: 36 }}
                        aria-busy={verifying && input.provider === p.slug}
                        onClick={() => onVerify({ method: 'oauth', provider: p.slug })}>
                        {verifying && input.provider === p.slug ? '等待授权…' : `通过 ${p.name} 验证`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>)}
            {unavailable.length > 0 && (
              <ul className="small text-3" style={{ margin: 0, paddingLeft: 18 }}>
                {unavailable.map((o) => <li key={o.method}>{LABELS[o.method]}：{o.reason}</li>)}
              </ul>
            )}
          </form>
        )}
      </div>
    </Dialog>
  )
}
