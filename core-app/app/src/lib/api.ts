// API adapter. Same call surface for both modes:
//   api('GET', '/api/token/', { p: 1 })  ->  { success, message, data }
//   api('DELETE', '/api/user/1/', undefined, { headers: { 'X-Security-Proof': proof }, singleUseAuthorization: true })
// demo: routed to the in-browser mock in ./demo (no network at all).
// api : same-origin fetch to new-api; Bearer access token held in memory only,
//       refreshed via POST /api/user/auth/refresh (httpOnly cookie, credentials).
//       Refresh is single-flight (concurrent 401s share one promise) and, where the
//       browser supports it, serialised across tabs with navigator.locks.
// singleUseAuthorization (rc.52 web/src/lib/http-client.ts + auth-session.ts):
//   requests carrying a one-time X-Security-Proof are never replayed after a 401;
//   instead the access token is refreshed *before* sending when it is missing or
//   expires within 60s.
// NOTE: api mode is written from the rc.52 contract but NOT verified against a
// live backend — see docs/API-STATUS.md.
import { getMode } from './mode'
import { demoHandle } from './demo'

export interface ApiResp<T = any> { success: boolean; message?: string; code?: string; data?: T }
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
export interface ApiOptions {
  /** Extra request headers (e.g. X-Security-Proof). Authorization cannot be overridden. */
  headers?: Record<string, string>
  /** One-time credential: refresh before sending, never replay after a 401. */
  singleUseAuthorization?: boolean
  signal?: AbortSignal
  /** DELETE only: send the payload as a JSON body instead of a query string (rc.52 endpoints such as Ollama delete). */
  deleteBody?: boolean
  /** Do not refresh-and-retry on 401 (rc.52 logout uses skipAuthRefresh). */
  skipAuthRefresh?: boolean
}

let accessToken: string | null = null
let accessExpiresAt: number | null = null
let sessionSid: string | null = null
/** expiresAt: unix seconds (access_expires_at). Unknown expiry is treated as "refresh before single-use requests". */
export const setAccessToken = (t: string | null, expiresAt?: number | null) => {
  accessToken = t
  accessExpiresAt = t && typeof expiresAt === 'number' && Number.isFinite(expiresAt) ? expiresAt : null
  if (!t) sessionSid = null
}
/** Accept an AuthBundle ({ access_token, access_expires_at, session: { sid } }) from login / refresh / rotation. */
export function acceptAuthBundle(d: any): boolean {
  if (!d || typeof d.access_token !== 'string' || !d.access_token) return false
  setAccessToken(d.access_token, d.access_expires_at)
  if (typeof d.session?.sid === 'string') sessionSid = d.session.sid
  return true
}
/** For streaming callers (Playground SSE) that must use fetch directly. Never persist this value. */
export const getAccessToken = () => accessToken
/** Current auth session id (AuthBundle.session.sid), sent as X-Auth-Session by refresh / logout. Never persist. */
export const getSessionSid = () => sessionSid

function qs(params?: Record<string, unknown>) {
  if (!params) return ''
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => u.append(k, String(x)))
    else u.set(k, String(v))
  }
  const s = u.toString()
  return s ? `?${s}` : ''
}

export class ApiError extends Error {
  status: number
  code?: string
  constructor(msg: string, status = 0, code?: string) { super(msg); this.status = status; this.code = code }
}

const hasHeader = (h: Record<string, string> | undefined, name: string) =>
  !!h && Object.keys(h).some((k) => k.toLowerCase() === name.toLowerCase())

const nowSec = () => Math.floor(Date.now() / 1000)

/** Make sure a usable access token exists before spending a one-time proof. */
async function ensureFreshToken() {
  if (accessToken && accessExpiresAt && accessExpiresAt > nowSec() + 60) return
  await refreshSession()
  if (!accessToken) throw new ApiError('登录已过期，请重新登录后再操作', 401)
  if (accessExpiresAt && accessExpiresAt <= nowSec()) throw new ApiError('登录已过期，请重新登录后再操作', 401)
}

async function realFetch(method: Method, path: string, body?: unknown, opts?: ApiOptions, retry = true): Promise<ApiResp> {
  const singleUse = !!opts?.singleUseAuthorization || hasHeader(opts?.headers, 'X-Security-Proof')
  if (singleUse) await ensureFreshToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  for (const [k, v] of Object.entries(opts?.headers ?? {})) if (k.toLowerCase() !== 'authorization') headers[k] = v
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  const res = await fetch(path, {
    method, headers, credentials: 'include', signal: opts?.signal,
    body: method === 'GET' || (method === 'DELETE' && !opts?.deleteBody) ? undefined : JSON.stringify(body ?? {}),
  })
  if (res.status === 401 && retry && !singleUse && !opts?.skipAuthRefresh && !path.includes('/auth/refresh') && !path.includes('/login')) {
    const ok = await refreshSession()
    if (ok) return realFetch(method, path, body, opts, false)
  }
  let json: ApiResp
  try { json = await res.json() } catch { throw new ApiError(`HTTP ${res.status}`, res.status) }
  if (!res.ok && json.success === undefined) throw new ApiError(json.message || `HTTP ${res.status}`, res.status, json.code)
  return json
}

/* ---------- refresh: single-flight + cross-tab lock ---------- */
const RACE_DELAYS = [150, 400]
let refreshing: Promise<any | null> | null = null

async function refreshOnce(attempt = 0): Promise<any | null> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  if (sessionSid) headers['X-Auth-Session'] = sessionSid
  let res: Response
  try { res = await fetch('/api/user/auth/refresh', { method: 'POST', headers, credentials: 'include', body: '{}' }) } catch { return null }
  let json: any = null
  try { json = await res.json() } catch { /* non-JSON */ }
  if (json?.success === true && acceptAuthBundle(json.data)) return json.data
  if (res.status === 409 && json?.code === 'AUTH_REFRESH_RACE' && attempt < RACE_DELAYS.length) {
    await new Promise((r) => setTimeout(r, RACE_DELAYS[attempt]))
    return refreshOnce(attempt + 1)
  }
  if (res.status === 409 && json?.code === 'AUTH_SESSION_MISMATCH' && sessionSid) {
    sessionSid = null
    return refreshOnce(attempt)
  }
  // 5xx / 429 / network: keep the current token (may still be valid); 401 and others: signed out.
  if (res.status === 401 || (res.status > 0 && res.status < 500 && res.status !== 429)) setAccessToken(null)
  return null
}

export function refreshSession(): Promise<any | null> {
  if (!refreshing) {
    const run = () => refreshOnce()
    const locks = typeof navigator !== 'undefined' ? (navigator as any).locks : undefined
    const p: Promise<any | null> = locks?.request
      ? Promise.resolve(locks.request('kbq:auth-refresh', { mode: 'exclusive' }, run)).catch(() => null)
      : run()
    refreshing = p.finally(() => { refreshing = null })
  }
  return refreshing
}

export async function api<T = any>(method: Method, path: string, payload?: Record<string, unknown> | unknown, opts?: ApiOptions): Promise<ApiResp<T>> {
  if (getMode() === 'demo') {
    // tiny artificial latency so loading states are observable
    await new Promise((r) => setTimeout(r, 120))
    if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    return demoHandle(method, path, payload, opts?.headers) as ApiResp<T>
  }
  if (method === 'GET' || (method === 'DELETE' && !opts?.deleteBody)) return realFetch(method, path + qs(payload as Record<string, unknown>), undefined, opts) as Promise<ApiResp<T>>
  return realFetch(method, path, payload, opts) as Promise<ApiResp<T>>
}

/** Unwrap or throw: used by pages so errors surface in a single place. */
export async function call<T = any>(method: Method, path: string, payload?: unknown, opts?: ApiOptions): Promise<T> {
  const r = await api<T>(method, path, payload as any, opts)
  if (!r.success) throw new ApiError(r.message || '请求失败', 0, r.code)
  return r.data as T
}
