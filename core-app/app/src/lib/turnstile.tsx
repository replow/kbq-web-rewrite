// Cloudflare Turnstile (原站 components/turnstile.tsx + features/auth/hooks/use-turnstile.ts).
// Enabled only when status.turnstile_check && status.turnstile_site_key.
// The token is sent as the `turnstile` query parameter (原站 login/register/
// reset_password/verification/checkin all use `?turnstile=<token>`).
// Demo mode never loads the external script: the widget renders an honest
// "演示模式跳过人机验证" note and the hook reports itself as satisfied.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from './session'
import { isDemo } from './mode'

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string | undefined
      reset?: (id?: string) => void
      remove?: (id?: string) => void
    }
  }
}

const SCRIPT_ID = 'cf-turnstile'
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (loading) return loading
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.id = SCRIPT_ID; s.src = SCRIPT_SRC; s.async = true; s.defer = true
    s.onload = () => resolve()
    s.onerror = () => { loading = null; s.remove(); reject(new Error('人机验证脚本加载失败')) }
    document.head.appendChild(s)
  })
  return loading
}

export interface TurnstileState {
  /** true when the site requires Turnstile (status.turnstile_check && site key) and we are not in demo mode. */
  enabled: boolean
  siteKey: string
  token: string
  setToken: (t: string) => void
  /** Returns false (and sets `hint`) while a required token is missing. */
  validate: () => boolean
  /** Call after a failed submit: Turnstile tokens are single use. */
  reset: () => void
  /** Increments on reset so <Turnstile> re-renders a fresh challenge. */
  nonce: number
  hint: string
  /** `?turnstile=` value to append (empty string when disabled — same as 原站). */
  param: string
}

export function useTurnstile(): TurnstileState {
  const { status } = useSession()
  const siteKey = String(status?.turnstile_site_key || '')
  const required = !!(status?.turnstile_check && siteKey)
  const enabled = required && !isDemo()
  const [token, setTokenRaw] = useState('')
  const [hint, setHint] = useState('')
  const [nonce, setNonce] = useState(0)
  const setToken = useCallback((t: string) => { setTokenRaw(t); if (t) setHint('') }, [])
  const validate = () => {
    if (enabled && !token) { setHint('请稍候，人机验证正在初始化…'); return false }
    return true
  }
  const reset = useCallback(() => { if (enabled) { setTokenRaw(''); setNonce((n) => n + 1) } }, [enabled])
  return { enabled, siteKey, token, setToken, validate, reset, nonce, hint, param: enabled ? token : '' }
}

/** Appends `turnstile=<token>` to a path (keeps existing query). */
export function withTurnstile(path: string, token: string) {
  return `${path}${path.includes('?') ? '&' : '?'}turnstile=${encodeURIComponent(token)}`
}

/**
 * Widget. Pass the hook state: `<Turnstile ts={ts} />`.
 * Renders nothing when the site does not require Turnstile; in demo mode it
 * renders a note instead of contacting Cloudflare.
 */
export function Turnstile({ ts }: { ts: TurnstileState }) {
  const { status } = useSession()
  const ref = useRef<HTMLDivElement | null>(null)
  const [err, setErr] = useState('')
  const required = !!(status?.turnstile_check && status?.turnstile_site_key)
  const { enabled, siteKey, setToken, nonce } = ts

  useEffect(() => {
    if (!enabled || !ref.current) return
    let cancelled = false
    let widgetId: string | undefined
    const el = ref.current
    el.innerHTML = ''
    setErr('')
    loadScript().then(() => {
      if (cancelled || !window.turnstile) return
      try {
        widgetId = window.turnstile.render(el, {
          sitekey: siteKey,
          callback: (t: string) => setToken(t),
          'error-callback': () => { setToken(''); setErr('人机验证失败，请刷新重试') },
          'expired-callback': () => setToken(''),
        }) ?? undefined
      } catch { setErr('人机验证初始化失败') }
    }, (e: Error) => { if (!cancelled) setErr(e.message) })
    return () => { cancelled = true; try { if (widgetId) window.turnstile?.remove?.(widgetId) } catch { /* ignore */ } }
  }, [enabled, siteKey, setToken, nonce])

  if (!required) return null
  if (isDemo()) return <div className="small muted" role="note">演示模式跳过人机验证（Cloudflare Turnstile 未加载）。</div>
  return (
    <div className="stack-sm">
      <div ref={ref} aria-label="人机验证" />
      {(err || ts.hint) && <div className="err" role="alert">{err || ts.hint}</div>}
    </div>
  )
}
