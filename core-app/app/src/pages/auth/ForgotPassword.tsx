import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { Turnstile, useTurnstile } from '../../lib/turnstile'
import { Field } from '../../components/ui'
import { AuthShell } from './AuthShell'

const COUNTDOWN = 30 // 原站 PASSWORD_RESET_COUNTDOWN

export default function ForgotPassword() {
  useTitle('找回密码')
  const ts = useTurnstile()
  const [email, setEmail] = useState('')
  const [err, setErr] = useState('')
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [cool, setCool] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (cool <= 0) return; const t = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(t) }, [cool])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setErr('请输入有效邮箱'); return }
    if (!ts.validate()) return
    setErr(''); setBusy(true)
    // GET /api/reset_password?email=&turnstile= (middleware.TurnstileCheck reads the query param)
    const r = await api('GET', '/api/reset_password', { email, turnstile: ts.param || undefined }).catch((x) => ({ success: false, message: (x as Error).message }))
    setBusy(false)
    ts.reset()
    // Only claim "sent" when the backend actually reports success.
    setResult(r.success ? { ok: true, msg: '若该邮箱已注册，重置链接已发送，请查收邮箱。' } : { ok: false, msg: r.message || '发送失败' })
    if (r.success) { setCool(COUNTDOWN); setEmail('') }
  }
  return (
    <AuthShell title="找回密码" lead="输入注册邮箱，我们会发送重置链接。" foot={<Link to="/sign-in">返回登录</Link>}>
      <form className="stack" onSubmit={submit} noValidate>
        <div aria-live="polite">{result && <div className={`alert ${result.ok ? 'alert-info' : 'alert-danger'}`} role="status">{result.msg}</div>}</div>
        <Field label="邮箱" htmlFor="fp-e" error={err}><input id="fp-e" type="email" className="input" autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!err} /></Field>
        <Turnstile key={ts.nonce} ts={ts} />
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || cool > 0}>{busy ? '发送中…' : cool > 0 ? `${cool}s 后可重发` : '发送重置链接'}</button>
      </form>
    </AuthShell>
  )
}
