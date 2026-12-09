import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useApi, useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { clearSession, logout, reloadUser, useSession } from '../../lib/session'
import { relTime } from '../../lib/format'
import { proofOptions } from '../../lib/secure-verification'
import { useSecureVerification } from '../../components/SecureVerification'
import { Dialog, ErrorState, Field, Loading, PageHead, Switch, useConfirm, useToast } from '../../components/ui'
import { TwoFACard } from './SecurityTwoFA'
import { PasskeyCard } from './SecurityPasskey'
import { AccountBindings } from './SecurityBindings'
import { AccessTokensCard } from './SecurityTokens'
import { parseSetting, updateUserSettings } from './userSettings'

const isCancel = (e: unknown) => (e as any)?.code === 'AUTH_CANCELLED'

export default function Security() {
  useTitle('安全与访问')
  const { user } = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const nav = useNavigate()
  const { requestProof } = useSecureVerification()
  const profile = useApi<Record<string, any>>('/api/user/self')
  const sessions = useApi<any[]>('/api/user/sessions')
  const [pwOpen, setPwOpen] = useState(false)
  const refresh = () => { profile.reload(); reloadUser() }

  const res = async (p: Promise<any>, ok: string, after?: () => void) => { const r = await p; r.success ? (toast(r.message || ok), after?.()) : toast(r.message || '操作失败', 'err') }
  const deleteAccount = async () => {
    if (!(await confirm({ title: '注销账号', body: '账号、令牌、余额将被永久删除，且无法恢复。', danger: true, confirmText: '永久注销', typeToConfirm: user!.username }))) return
    try {
      const proof = await requestProof('account.delete', undefined, { title: '注销账号' })
      const r = await api('DELETE', '/api/user/self', undefined, proofOptions(proof))
      // 账号已删除：服务端会话随之失效，无论 logout 结果如何都清本地会话
      if (r.success) { await logout(); clearSession(); nav('/sign-in', { replace: true }) } else toast(r.message || '注销失败', 'err')
    } catch (e) { if (!isCancel(e)) toast((e as Error).message || '注销失败', 'err') }
  }
  const p = profile.data
  const hasPassword = p?.has_password !== false
  return (
    <>
      <PageHead title="安全与访问" desc="密码、两步验证、Passkey、第三方绑定、访问令牌、登录会话与隐私" />
      {profile.loading ? <Loading rows={6} /> : profile.error || !p ? <ErrorState message={profile.error || '资料加载失败'} onRetry={profile.reload} /> :
      <div className="grid-2">
        <section className="card"><div className="card-head"><h2>{hasPassword ? '密码' : '设置密码'}</h2></div><div className="card-body stack-sm">
          <p className="small text-2">{hasPassword ? '定期更换密码，不要与其他网站共用。' : '当前账号通过第三方登录创建，尚未设置密码。'}</p>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setPwOpen(true)}>{hasPassword ? '修改密码' : '设置密码'}</button>
        </div></section>
        <TwoFACard />
        <PasskeyCard />
        <section className="card"><div className="card-head"><h2>账号绑定</h2></div><div className="card-body">
          <AccountBindings profile={p} onUpdate={refresh} />
        </div></section>
        <PrivacyCard setting={p.setting} onSaved={refresh} />
        <AccessTokensCard />
        <section className="card" style={{ gridColumn: '1 / -1' }}><div className="card-head"><h2>登录会话</h2><span className="spacer" /><button className="btn btn-sm" onClick={async () => { if (await confirm({ title: '退出其他设备', body: '除当前设备外的所有会话将失效。', danger: true, confirmText: '全部退出' })) res(api('POST', '/api/user/sessions/revoke-others', {}), '已退出其他设备', sessions.reload) }}>退出其他设备</button></div><div className="card-body">
          {sessions.loading ? <Loading rows={2} /> : sessions.error ? <ErrorState message={sessions.error} onRetry={sessions.reload} /> :
            <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{(sessions.data ?? []).map((s) => <li key={s.sid} className="row" style={{ flexWrap: 'wrap' }}><span>{s.user_agent}</span>{s.current && <span className="badge badge-ok">当前</span>}<span className="xs muted">{s.ip} · 活跃于 {relTime(s.last_seen_at)}</span><span className="spacer" />
              {!s.current && <button className="btn btn-sm btn-ghost" onClick={() => res(api('DELETE', `/api/user/sessions/${encodeURIComponent(s.sid)}`), '已退出', sessions.reload)}>退出</button>}</li>)}</ul>}
        </div></section>
        <section className="card" style={{ gridColumn: '1 / -1', borderColor: 'var(--danger)' }}><div className="card-head"><h2 className="danger-text">危险区域</h2></div><div className="card-body row" style={{ flexWrap: 'wrap' }}>
          <p className="small text-2" style={{ flex: 1, minWidth: 200 }}>永久注销账号，删除所有令牌与余额。需要安全验证。</p><button className="btn btn-danger" onClick={deleteAccount}>注销账号</button>
        </div></section>
      </div>}
      <PasswordDialog open={pwOpen} hasPassword={hasPassword} username={user!.username} onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); refresh() }} />
    </>
  )
}

/** 隐私（rc.52 privacy-card.tsx）：setting.record_ip_log，经先读后合并的 PUT /api/user/setting 保存。 */
function PrivacyCard({ setting, onSaved }: { setting: unknown; onSaved: () => void }) {
  const toast = useToast()
  const initial = !!parseSetting(setting).record_ip_log
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const r = await updateUserSettings({ record_ip_log: on })
    setBusy(false)
    r.success ? (toast(isDemo() ? '已保存（演示）' : '设置已保存'), onSaved()) : toast(r.message || '保存失败', 'err')
  }
  return (
    <section className="card"><div className="card-head"><h2>隐私</h2></div><div className="card-body stack-sm">
      <Switch id="record-ip" checked={on} onChange={setOn} disabled={busy} label="记录 IP 地址" />
      <p className="xs muted">开启后，使用日志与错误日志会记录请求来源 IP。</p>
      <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={busy || on === initial} onClick={save}>{busy ? '保存中…' : '保存设置'}</button>
    </div></section>
  )
}

/** rc.52 change-password-dialog：scope account.password.change（有密码）/ account.password.set（无密码），PUT /api/user/self 带 proof。 */
function PasswordDialog({ open, hasPassword, username, onClose, onDone }: { open: boolean; hasPassword: boolean; username: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const { requestProof } = useSecureVerification()
  const [f, setF] = useState({ old: '', next: '', confirm: '' })
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const close = () => { setF({ old: '', next: '', confirm: '' }); setE({}); onClose() }
  const submit = async () => {
    const er: Record<string, string> = {}
    if (hasPassword && !f.old) er.old = '请输入当前密码'
    if (f.next.length < 8 || f.next.length > 20) er.next = '新密码 8–20 位'
    if (hasPassword && f.next && f.next === f.old) er.next = '新密码不能与当前密码相同'
    if (f.confirm !== f.next) er.confirm = '两次输入不一致'
    setE(er); if (Object.keys(er).length) return
    if (isDemo()) { setE({ form: '演示模式不修改密码。' }); return }
    setBusy(true)
    try {
      const proof = await requestProof(hasPassword ? 'account.password.change' : 'account.password.set', undefined, { title: hasPassword ? '修改密码' : '设置密码', initialPassword: hasPassword ? f.old : undefined })
      const r = await api('PUT', '/api/user/self', { password: f.next, ...(hasPassword ? { original_password: f.old } : {}) }, proofOptions(proof))
      if (r.success) { toast(hasPassword ? '密码已修改' : '密码已设置'); setF({ old: '', next: '', confirm: '' }); onDone() } else setE({ form: r.message || '修改失败' })
    } catch (x) { if (!isCancel(x)) setE({ form: (x as Error).message || '修改失败' }) } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onClose={close} title={hasPassword ? '修改密码' : '设置密码'} footer={<><button className="btn" onClick={close} disabled={busy}>取消</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? '提交中…' : '确认'}</button></>}>
      <form className="stack" onSubmit={(x) => { x.preventDefault(); void submit() }}>
        <p className="small text-2">账号：<b>{username}</b></p>
        <input type="text" autoComplete="username" value={username} readOnly hidden />
        {e.form && <div className="alert alert-danger" role="alert">{e.form}</div>}
        {hasPassword && <Field label="当前密码" htmlFor="po" error={e.old}><input id="po" type="password" className="input" autoComplete="current-password" value={f.old} onChange={(x) => setF({ ...f, old: x.target.value })} data-autofocus /></Field>}
        <Field label="新密码" htmlFor="pn" error={e.next}><input id="pn" type="password" className="input" autoComplete="new-password" value={f.next} onChange={(x) => setF({ ...f, next: x.target.value })} /></Field>
        <Field label="确认新密码" htmlFor="pc" error={e.confirm}><input id="pc" type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={(x) => setF({ ...f, confirm: x.target.value })} /></Field>
      </form>
    </Dialog>
  )
}
