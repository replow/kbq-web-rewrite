import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { Turnstile, useTurnstile, withTurnstile } from '../../lib/turnstile'
import { Field, useToast } from '../../components/ui'
import { AuthShell } from './AuthShell'
import { hasOAuthProviders, LegalConsent, needsLegalConsent, OAuthButtons, TermsFooter } from './AuthParts'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const COUNTDOWN = 30 // 原站 EMAIL_VERIFICATION_COUNTDOWN

export default function SignUp() {
  useTitle('注册')
  const { status } = useSession()
  const toast = useToast()
  const nav = useNavigate()
  const ts = useTurnstile()
  const [f, setF] = useState({ username: '', email: '', code: '', password: '', confirm: '', aff: (() => { try { return new URLSearchParams(location.search).get('aff')?.trim() || localStorage.getItem('kbq.aff') || '' } catch { return '' } })(), agree: false })
  const [e, setE] = useState<Record<string, string>>({})
  const [cool, setCool] = useState(0)
  const [sending, setSending] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (cool <= 0) return; const t = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(t) }, [cool])
  const needEmail = !!status.email_verification
  const needAgree = needsLegalConsent(status)
  const set = (k: string, v: any) => setF({ ...f, [k]: v })

  if (status.register_enabled === false || status.password_register_enabled === false)
    return <AuthShell title="注册已关闭" lead="管理员暂未开放密码注册。">
      <div className="stack"><Link className="btn" to="/sign-in">返回登录</Link>
        {status.register_enabled !== false && status.oauth_register_enabled !== false && <OAuthButtons redirect="/dashboard/overview" blocked={() => null} />}</div>
    </AuthShell>

  const sendCode = async () => {
    if (!EMAIL_RE.test(f.email)) { setE({ ...e, email: '请输入有效邮箱' }); return }
    if (!ts.validate()) return
    setSending(true)
    const r = await api('GET', '/api/verification', { email: f.email, turnstile: ts.param || undefined }).catch((x) => ({ success: false, message: (x as Error).message }))
    setSending(false)
    ts.reset() // single-use token (原站 resets the widget after sending)
    if (r.success) { setCool(COUNTDOWN); toast('验证码已发送，请查收邮箱') } else toast(r.message || '发送失败', 'err')
  }
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const er: Record<string, string> = {}
    if (!/^[A-Za-z0-9_]{3,20}$/.test(f.username)) er.username = '3–20 位字母、数字或下划线'
    if (needEmail && !EMAIL_RE.test(f.email)) er.email = '请输入有效邮箱'
    if (needEmail && !f.code.trim()) er.code = '请输入邮箱验证码'
    if (f.password.length < 8 || f.password.length > 20) er.password = '密码 8–20 位'
    if (f.confirm !== f.password) er.confirm = '两次输入不一致'
    if (needAgree && !f.agree) er.agree = '请阅读并同意用户协议与隐私政策'
    setE(er); if (Object.keys(er).length) return
    if (!ts.validate()) return
    setBusy(true)
    const r = await api('POST', withTurnstile('/api/user/register', ts.param), {
      username: f.username, password: f.password, email: f.email || undefined,
      verification_code: f.code.trim() || undefined, aff_code: f.aff || undefined,
    }).catch((x) => ({ success: false, message: (x as Error).message }))
    setBusy(false)
    ts.reset()
    if (r.success) { toast('注册成功，请登录'); nav('/sign-in', { replace: true }) } else setE({ form: r.message || '注册失败' })
  }
  return (
    <AuthShell title="创建账号" lead="注册后即可创建 API 令牌。" foot={<>已有账号？<Link to="/sign-in">登录</Link></>}>
      <form className="stack" onSubmit={submit} noValidate>
        {e.form && <div className="alert alert-danger" role="alert">{e.form}</div>}
        <Field label="用户名" htmlFor="r-u" error={e.username} required><input id="r-u" className="input" autoComplete="username" value={f.username} onChange={(x) => set('username', x.target.value)} aria-invalid={!!e.username} /></Field>
        {needEmail && <>
          <Field label="邮箱" htmlFor="r-e" error={e.email} required>
            <div className="input-group"><input id="r-e" type="email" className="input" autoComplete="email" value={f.email} onChange={(x) => set('email', x.target.value)} aria-invalid={!!e.email} />
              <button type="button" className="btn" disabled={cool > 0 || sending} onClick={sendCode}>{sending ? '发送中…' : cool > 0 ? `${cool}s 后重发` : '发送验证码'}</button></div>
          </Field>
          <Field label="邮箱验证码" htmlFor="r-c" error={e.code} required><input id="r-c" className="input" inputMode="numeric" autoComplete="one-time-code" value={f.code} onChange={(x) => set('code', x.target.value)} aria-invalid={!!e.code} /></Field>
        </>}
        <Field label="密码" htmlFor="r-p" error={e.password} hint="8–20 位" required><input id="r-p" type="password" className="input" autoComplete="new-password" value={f.password} onChange={(x) => set('password', x.target.value)} aria-invalid={!!e.password} /></Field>
        <Field label="确认密码" htmlFor="r-c2" error={e.confirm} required><input id="r-c2" type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={(x) => set('confirm', x.target.value)} aria-invalid={!!e.confirm} /></Field>
        <Field label="邀请码（可选）" htmlFor="r-a"><input id="r-a" className="input" value={f.aff} onChange={(x) => set('aff', x.target.value)} /></Field>
        <Turnstile key={ts.nonce} ts={ts} />
        <LegalConsent checked={f.agree} onChange={(v) => { setF({ ...f, agree: v }); setE({ ...e, agree: '' }) }} error={e.agree || undefined} />
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? '提交中…' : '注册'}</button>
      </form>
      {status.oauth_register_enabled !== false && hasOAuthProviders(status) && <>
        <div className="or">或</div>
        <OAuthButtons redirect="/dashboard/overview" blocked={() => (needAgree && !f.agree ? '请先阅读并同意用户协议与隐私政策' : null)} disabled={busy} />
      </>}
      <TermsFooter variant="sign-up" />
    </AuthShell>
  )
}
