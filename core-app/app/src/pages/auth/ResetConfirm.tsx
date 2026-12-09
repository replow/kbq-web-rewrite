import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { CopyButton } from '../../components/ui'
import { AuthShell } from './AuthShell'

/** /reset 与 /user/reset：邮件链接携带 email+token，后端生成新密码并返回。 */
export default function ResetConfirm() {
  useTitle('重置密码')
  const [sp] = useSearchParams()
  const email = sp.get('email') ?? '', token = sp.get('token') ?? ''
  const [busy, setBusy] = useState(false)
  const [pwd, setPwd] = useState<string | null>(null)
  const [err, setErr] = useState('')
  if (!email || !token) return (
    <AuthShell title="链接无效" lead="重置链接缺少必要参数或已损坏。">
      <div className="alert alert-danger" role="alert">缺少 {[!email && 'email', !token && 'token'].filter(Boolean).join(' 与 ')} 参数。</div>
      <div style={{ marginTop: 16 }}><Link className="btn" to="/forgot-password">重新获取链接</Link></div>
    </AuthShell>
  )
  const confirm = async () => {
    setBusy(true); setErr('')
    const r = await api('POST', '/api/user/reset', { email, token })
    setBusy(false)
    if (r.success && typeof r.data === 'string') setPwd(r.data)
    else setErr(r.message || '重置失败，链接可能已过期')
  }
  return (
    <AuthShell title="重置密码" lead={<>为 <b>{email}</b> 生成新密码。</>} foot={<Link to="/sign-in">返回登录</Link>}>
      {pwd ? (
        <div className="stack">
          <div className="alert alert-info" role="status">密码已重置。请立即复制新密码并登录后修改。</div>
          <div className="input-group"><input className="input mono" readOnly value={pwd} aria-label="新密码" /><CopyButton text={pwd} small={false} /></div>
          <Link className="btn btn-primary btn-block" to="/sign-in">去登录</Link>
        </div>
      ) : (
        <div className="stack">
          {err && <div className="alert alert-danger" role="alert">{err}</div>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={confirm}>{busy ? '处理中…' : '确认重置'}</button>
        </div>
      )}
    </AuthShell>
  )
}
