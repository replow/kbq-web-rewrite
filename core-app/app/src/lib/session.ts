// Session store. demo: identity from the mock backend (sessionStorage).
// api: access token in memory only (never persisted); the httpOnly refresh
// cookie is used to restore a session on reload via /api/user/auth/refresh.
import { useSyncExternalStore } from 'react'
import { acceptAuthBundle, api, getAccessToken, getSessionSid, refreshSession, setAccessToken, type ApiResp } from './api'
import { getMode } from './mode'
import { demoCurrentUser, DEMO_STATUS } from './demo'

export interface User {
  id: number; username: string; display_name?: string; role: number; status: number; group?: string
  email?: string; quota: number; used_quota: number; request_count?: number; aff_code?: string; setting?: string
}
export interface Status { [k: string]: any }

interface State { ready: boolean; user: User | null; status: Status }
let state: State = { ready: false, user: null, status: {} }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }

export const useSession = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)
export const getSession = () => state

export async function bootstrap() {
  if (getMode() === 'demo') {
    set({ ready: true, user: demoCurrentUser(), status: DEMO_STATUS })
    return
  }
  let status: Status = {}
  try { const r = await api('GET', '/api/status'); if (r.success) status = r.data ?? {} } catch { /* offline */ }
  let user: User | null = null
  const ref = await refreshSession()
  if (ref?.user) user = ref.user
  set({ ready: true, user, status })
}

export async function reloadUser() {
  const r = await api<User>('GET', '/api/user/self')
  if (r.success && r.data) set({ user: r.data })
  return r
}

export function applyLogin(data: any) {
  if (data?.access_token) acceptAuthBundle(data) // keeps access_expires_at / session.sid for single-use requests
  const user = data?.user ?? (getMode() === 'demo' ? demoCurrentUser() : null)
  set({ user })
}

/**
 * rc.52 features/auth/api.ts executeLogout: POST /api/user/auth/logout with X-Auth-Session (no 401 refresh).
 * 409 AUTH_SESSION_MISMATCH → refresh once; authenticated → retry once with the new sid; anonymous → treated as signed out.
 * Returns the envelope; HTTP 200 + success:false is a failure. Does not touch local state.
 */
export async function requestLogout(): Promise<ApiResp> {
  const send = () => {
    const sid = getSessionSid()
    return api('POST', '/api/user/auth/logout', undefined, { headers: sid ? { 'X-Auth-Session': sid } : undefined, skipAuthRefresh: true })
  }
  const r = await send()
  if (r.success || r.code !== 'AUTH_SESSION_MISMATCH') return r
  const ref = await refreshSession()
  if (ref) return send()
  if (!getAccessToken()) return { success: true, message: '' }
  return r
}

/** Clear the in-memory session (access token, sid, user). */
export function clearSession() {
  setAccessToken(null)
  set({ user: null })
}

/** Sign out. Like rc.52 SignOutDialog, local state is cleared only when the server confirms; failures are returned to the caller. */
export async function logout(): Promise<ApiResp> {
  let r: ApiResp
  try { r = await requestLogout() } catch (e) { return { success: false, message: (e as Error).message || '退出登录失败' } }
  if (r.success) clearSession()
  return r
}

/** Reject open redirects: only same-origin absolute paths are allowed. */
export function safeRedirect(target: string | null | undefined, fallback = '/dashboard/overview') {
  if (!target) return fallback
  try {
    const u = new URL(target, location.origin)
    if (u.origin !== location.origin) return fallback
    if (/^\/(sign-in|sign-up|otp|register)/.test(u.pathname)) return fallback
    return u.pathname + u.search + u.hash
  } catch { return fallback }
}
