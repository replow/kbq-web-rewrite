import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { safeRedirect, useSession } from '../../lib/session'
import { isDemo } from '../../lib/mode'
import { DEMO_ACCOUNTS } from '../../lib/demo'
import { clearPasswordEncryptionCache, encryptPassword } from '../../lib/password-encryption'
import { Turnstile, useTurnstile, withTurnstile } from '../../lib/turnstile'
import { Field, useToast } from '../../components/ui'
import { AuthShell } from './AuthShell'
import { handleLoginResult } from './auth-flow'
import { LegalConsent, needsLegalConsent, OAuthButtons, PasskeyLogin, TermsFooter } from './AuthParts'

const CONSENT_MSG = '请先阅读并同意用户协议与隐私政策'

export default function SignIn() {
  useTitle('登录')
  const { status } = useSession()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const redirect = safeRedirect(sp.get('redirect'))
  const ts = useTurnstile()
  const [u, setU] = useState(''), [p, setP] = useState('')
  const [agree, setAgree] = useState(false)
  const [errors, setErrors] = useState<{ u?: string; p?: string; form?: string; agree?: string }>({})
  const [busy, setBusy] = useState(false)
  const consent = needsLegalConsent(status)
  const blocked = () => (consent && !agree ? CONSENT_MSG : null)
  const passwordEnabled = status.password_login_enabled !== false
  const encrypt = status.password_login_encryption_enabled === true

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const er: typeof errors = {}
    if (!u.trim()) er.u = '请输入用户名或邮箱'
    if (!p) er.p = '请输入密码'
    if (consent && !agree) er.agree = CONSENT_MSG
    setErrors(er); if (Object.keys(er).length) return
    if (!ts.validate()) return
    const token = ts.param
    setBusy(true)
    try {
      // 原站 login(): password_encrypted + encryption_key_id when status.password_login_encryption_enabled.
      const pw = encrypt ? await encryptPassword(p) : { password: p }
      const r = await api('POST', withTurnstile('/api/user/login', token), { username: u.trim(), ...pw })
      if (!r.success) { if (encrypt) clearPasswordEncryptionCache(); setErrors({ form: r.message || '登录失败' }); return }
      setP('')
      const to = handleLoginResult(r.data, redirect, u.trim())
      if (to !== '/otp') toast('登录成功')
      nav(to, { replace: true })
    } catch (e2) { if (encrypt) clearPasswordEncryptionCache(); setErrors({ form: (e2 as Error).message }) } finally { setBusy(false); ts.reset() }
  }
  const hasAlt = !!(status.passkey_login || status.wechat_login || status.github_oauth || status.discord_oauth || status.oidc_enabled || status.linuxdo_oauth || status.telegram_oauth || (status.custom_oauth_providers?.length ?? 0) > 0)

  return (
    <AuthShell title="登录" lead="欢迎回来，登录以管理 API 令牌与用量。"
      foot={!status.self_use_mode_enabled && status.register_enabled !== false && <>还没有账号？<Link to={`/sign-up${sp.toString() ? `?${sp}` : ''}`}>注册</Link></>}>
      {isDemo() && (
        <div className="alert alert-warn" style={{ marginBottom: 16 }} role="note">
          <div className="stack-sm" style={{ width: '100%' }}>
            <div><strong>演示模式</strong>：不连接真实后端。选择一个身份快速填充（密码 demo1234）。root 需两步验证，验证码 000000。</div>
            <div className="row-wrap">{DEMO_ACCOUNTS.map((a) => <button key={a.username} type="button" className="btn btn-sm" onClick={() => { setU(a.username); setP('demo1234') }}>{a.label}</button>)}</div>
          </div>
        </div>
      )}
      {passwordEnabled ? (
        <form className="stack" onSubmit={submit} noValidate>
          {errors.form && <div className="alert alert-danger" role="alert">{errors.form}</div>}
          <Field label="用户名或邮箱" htmlFor="u" error={errors.u}><input id="u" className="input" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} aria-invalid={!!errors.u} /></Field>
          <Field label={<span className="row" style={{ justifyContent: 'space-between', width: '100%' }}>密码<Link to="/forgot-password" className="small" style={{ fontWeight: 400 }}>忘记密码？</Link></span>} htmlFor="p" error={errors.p}>
            <input id="p" type="password" className="input" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} aria-invalid={!!errors.p} />
          </Field>
          {encrypt && <p className="xs muted">密码将在浏览器内使用服务器公钥加密后提交。</p>}
          <Turnstile key={ts.nonce} ts={ts} />
          <LegalConsent checked={agree} onChange={(v) => { setAgree(v); setErrors({ ...errors, agree: undefined }) }} error={errors.agree} />
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
        </form>
      ) : <>
        <div className="alert">管理员已关闭密码登录，请使用下方其他方式。</div>
        <div style={{ marginTop: 12 }}><LegalConsent checked={agree} onChange={setAgree} /></div>
      </>}
      {hasAlt && <>
        <div className="or">或</div>
        <div className="stack-sm">
          {status.passkey_login && <PasskeyLogin redirect={redirect} blocked={blocked} />}
          <OAuthButtons redirect={redirect} blocked={blocked} disabled={busy} />
        </div>
      </>}
      <TermsFooter variant="sign-in" />
    </AuthShell>
  )
}
