// Shared login-result handling (原站 hooks/use-auth-redirect.ts + secure-verification isLoginChallenge).
// Every primary login transport (password, passkey, OAuth, Telegram, WeChat) returns either an
// AuthBundle ({access_token, user, ...}) or a LoginChallenge ({require_verification, flow_token,
// expires_at, methods}). A challenge is handed to /otp in memory only: reloading /otp cannot resume it.
import { getMode } from '../../lib/mode'
import { applyLogin, safeRedirect } from '../../lib/session'

export interface LoginMethod { method: '2fa' | 'passkey'; available: boolean; reason?: string }
export interface LoginChallenge { require_verification: true; flow_token: string; expires_at: number; methods: LoginMethod[] }
export interface PendingLogin { challenge: LoginChallenge; redirectTo?: string; username?: string }

let pending: PendingLogin | null = null
export const takePendingLogin = (): PendingLogin | null => { const p = pending; pending = null; return p }
export const peekPendingLogin = () => pending

export function isLoginChallenge(v: unknown): v is LoginChallenge {
  const c = v as Partial<LoginChallenge> | null
  return !!c && typeof c === 'object' && c.require_verification === true && typeof c.flow_token === 'string' && !!c.flow_token
    && typeof c.expires_at === 'number' && Number.isFinite(c.expires_at) && Array.isArray(c.methods) && c.methods.length > 0
    && c.methods.every((m) => m && (m.method === '2fa' || m.method === 'passkey') && typeof m.available === 'boolean')
}
export function isAuthBundle(v: unknown): boolean {
  const d = v as any
  if (!d || typeof d !== 'object') return false
  if (typeof d.access_token === 'string' && d.access_token) return true
  return getMode() === 'demo' && !!d.user
}

/**
 * Returns the path to navigate to: the safe redirect after a completed login, or /otp when a
 * second factor is required. Throws on unexpected payloads or an expired challenge.
 */
export function handleLoginResult(data: unknown, redirectTo?: string | null, username?: string): string {
  if (isAuthBundle(data)) { applyLogin(data); return safeRedirect(redirectTo) }
  if (isLoginChallenge(data)) {
    if (data.expires_at * 1000 <= Date.now()) throw new Error('登录流程已过期，请重新登录')
    pending = { challenge: data, redirectTo: safeRedirect(redirectTo), username }
    return '/otp'
  }
  throw new Error('登录失败：服务器返回了无法识别的结果')
}
