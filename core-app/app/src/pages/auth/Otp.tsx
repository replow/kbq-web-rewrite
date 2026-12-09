import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { useSession } from '../../lib/session'
import { getPasskeyAssertion, isWebAuthnSupported, WebAuthnError } from '../../lib/webauthn'
import { Field, useToast } from '../../components/ui'
import { AuthShell } from './AuthShell'
import { handleLoginResult, peekPendingLogin, takePendingLogin, type PendingLogin } from './auth-flow'

const BACKUP_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/i
const isLockMessage = (m: string) => /locked|锁定/i.test(m)

/**
 * /otp — second factor for a pending login challenge (原站 features/auth/otp + secure-verification
 * verifyLogin): POST /api/user/login/verify {flow_token, method:'2fa', code} or the Passkey pair
 * /api/user/login/passkey/begin|finish. The challenge lives in memory only; without one we go back
 * to /sign-in like the original. TOTP codes cannot be "resent": when the flow expires the user signs
 * in again, and a server lockout ("the account is locked, retry after …") disables the form.
 */
export default function Otp() {
  useTitle('两步验证')
  const nav = useNavigate()
  const toast = useToast()
  const { user } = useSession()
  // Peek (StrictMode-safe initializer), then consume once mounted: a reload cannot resume it.
  const [pending] = useState<PendingLogin | null>(() => peekPendingLogin())
  useEffect(() => { takePendingLogin() }, [])
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [backup, setBackup] = useState(false)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [locked, setLocked] = useState('')
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState(() => pending ? Math.max(0, Math.floor(pending.challenge.expires_at - Date.now() / 1000)) : 0)
  const refs = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => {
    if (!pending) return
    const t = setInterval(() => setLeft(Math.max(0, Math.floor(pending.challenge.expires_at - Date.now() / 1000))), 1000)
    return () => clearInterval(t)
  }, [pending])
  useEffect(() => { refs.current[0]?.focus() }, [])

  if (user) return <Navigate to="/dashboard/overview" replace />
  if (!pending) return <Navigate to="/sign-in" replace />
  const { challenge } = pending
  const m2fa = challenge.methods.find((m) => m.method === '2fa')
  const mpk = challenge.methods.find((m) => m.method === 'passkey')
  const expired = left <= 0
  const disabled = busy || expired || !!locked

  const done = (data: unknown) => {
    try { const to = handleLoginResult(data, pending.redirectTo); toast('登录成功'); nav(to, { replace: true }) } catch (e) { setErr((e as Error).message) }
  }
  const fail = (msg: string) => { if (isLockMessage(msg)) setLocked(msg); else setErr(msg) }

  const setDigit = (i: number, v: string) => {
    const clean = v.replace(/\D/g, '')
    if (clean.length > 1) { const n = clean.slice(0, 6).split(''); setDigits([...n, ...Array(6 - n.length).fill('')]); refs.current[Math.min(5, n.length)]?.focus(); return }
    const n = [...digits]; n[i] = clean; setDigits(n)
    if (clean && i < 5) refs.current[i + 1]?.focus()
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const value = backup ? code.trim().toUpperCase() : digits.join('')
    if (!backup && !/^\d{6}$/.test(value)) { setErr('请输入 6 位验证码'); return }
    if (backup && !BACKUP_RE.test(value)) { setErr('备用码格式为 XXXX-XXXX'); return }
    setBusy(true); setErr('')
    const r = await api('POST', '/api/user/login/verify', { flow_token: challenge.flow_token, method: '2fa', code: value }).catch((x) => ({ success: false, message: (x as Error).message }))
    setBusy(false)
    if (!r.success) { fail(r.message || '验证失败'); setDigits(['', '', '', '', '', '']); refs.current[0]?.focus(); return }
    done((r as any).data)
  }
  const passkey = async () => {
    if (isDemo()) { setErr('演示模式：不调用真实 Passkey，请使用验证码 000000。'); return }
    if (!isWebAuthnSupported()) { setErr('当前设备不支持 Passkey'); return }
    setBusy(true); setErr('')
    try {
      const b = await api<any>('POST', '/api/user/login/passkey/begin', { flow_token: challenge.flow_token })
      if (!b.success || !b.data?.flow_token) throw new Error(b.message || '无法开始 Passkey 验证')
      const credential = await getPasskeyAssertion(b.data)
      const f = await api<any>('POST', '/api/user/login/passkey/finish', { flow_token: challenge.flow_token, passkey_flow_token: b.data.flow_token, credential })
      if (!f.success) throw new Error(f.message || 'Passkey 验证失败')
      done(f.data)
    } catch (e) {
      fail(e instanceof WebAuthnError && e.code === 'cancelled' ? 'Passkey 验证已取消或超时' : (e as Error).message)
    } finally { setBusy(false) }
  }
  const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0')

  return (
    <AuthShell title="两步验证" lead={pending.username ? <>账号 <b>{pending.username}</b> 已启用两步验证。</> : '请完成两步验证以继续登录。'} foot={<Link to="/sign-in">返回登录</Link>}>
      <div aria-live="polite" className="stack-sm" style={{ marginBottom: 16 }}>
        {locked ? <div className="alert alert-danger" role="alert"><div><strong>账户已临时锁定</strong><div className="small">{locked}</div><div className="small">连续输错验证码会触发锁定，请到提示时间后重新登录再试。</div></div></div>
          : expired ? <div className="alert alert-warn" role="alert">本次登录验证已过期。验证码无法重发，请重新登录获取新的验证流程。</div>
          : <p className="small muted">验证有效期剩余 <span className="num">{mm}:{ss}</span></p>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </div>
      {(expired || locked) ? <Link className="btn btn-primary btn-block" to="/sign-in" replace>重新登录</Link> : <>
        {m2fa && (m2fa.available ? (
          <form className="stack" onSubmit={submit} noValidate>
            {!backup ? (
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="label" style={{ marginBottom: 8 }}>验证器中的 6 位验证码</legend>
                <div className="otp-boxes">{digits.map((d, i) => (
                  <input key={i} ref={(el) => { refs.current[i] = el }} className="input" inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6} value={d} aria-label={`第 ${i + 1} 位`} disabled={disabled}
                    onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus() }} />
                ))}</div>
              </fieldset>
            ) : <Field label="备用码" htmlFor="bk" hint="每个备用码只能使用一次"><input id="bk" className="input mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" autoComplete="off" disabled={disabled} /></Field>}
            <button className="btn btn-primary btn-lg btn-block" disabled={disabled}>{busy ? '验证中…' : '验证'}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setBackup(!backup); setErr('') }}>{backup ? '使用验证器验证码' : '改用备用码'}</button>
          </form>
        ) : <div className="alert small">验证码方式不可用{m2fa.reason ? `：${m2fa.reason}` : ''}</div>)}
        {mpk && <div style={{ marginTop: 12 }}>
          {mpk.available ? <button type="button" className="btn btn-block" disabled={disabled} onClick={passkey}>使用 Passkey 验证</button>
            : <p className="xs muted">Passkey 不可用{mpk.reason ? `：${mpk.reason}` : ''}</p>}
        </div>}
      </>}
    </AuthShell>
  )
}
