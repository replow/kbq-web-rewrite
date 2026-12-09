// Passkey card (rc.52 features/security/components/passkey-card.tsx +
// features/auth/passkey/hooks/use-passkey-management.ts).
//   status  : GET /api/user/passkey → { enabled, last_used_at, backup_eligible, backup_state }
//   register: requestProof('passkey.register') → POST /api/user/passkey/register/begin (X-Security-Proof)
//             → navigator.credentials.create (lib/webauthn.ts) → POST /register/finish { flow_token, credential }
//   remove  : requestProof('passkey.delete') → DELETE /api/user/passkey (X-Security-Proof)
// Demo mode never calls a real authenticator.
import { useState } from 'react'
import { useApi } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { useSession } from '../../lib/session'
import { relTime } from '../../lib/format'
import { proofOptions } from '../../lib/secure-verification'
import { createPasskey, isWebAuthnSupported, WebAuthnError } from '../../lib/webauthn'
import { useSecureVerification } from '../../components/SecureVerification'
import { ErrorState, Loading, useConfirm, useToast } from '../../components/ui'

interface PasskeyStatus { enabled: boolean; last_used_at?: string | null; backup_eligible?: boolean; backup_state?: boolean }

export function PasskeyCard() {
  const { status } = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { requestProof } = useSecureVerification()
  const st = useApi<PasskeyStatus>('/api/user/passkey')
  const [busy, setBusy] = useState<'' | 'reg' | 'del'>('')
  const [err, setErr] = useState('')
  const supported = isWebAuthnSupported()
  const siteOn = status.passkey_login !== false

  const register = async () => {
    setErr('')
    if (isDemo()) { setErr('演示模式不调用真实认证器（指纹 / 面容 / 安全密钥），未注册 Passkey。'); return }
    if (!supported) { setErr('当前浏览器不支持 Passkey'); return }
    setBusy('reg')
    try {
      const proof = await requestProof('passkey.register', undefined, { title: '注册 Passkey' })
      const begin = await api('POST', '/api/user/passkey/register/begin', undefined, proofOptions(proof))
      if (!begin.success || !begin.data?.flow_token) { setErr(begin.message || '注册流程已过期，请重试'); return }
      const credential = await createPasskey(begin.data)
      const fin = await api('POST', '/api/user/passkey/register/finish', { flow_token: begin.data.flow_token, credential }, { singleUseAuthorization: true })
      if (fin.success) toast('Passkey 已注册'); else setErr(fin.message || '注册失败')
    } catch (e) {
      if ((e as any)?.code === 'AUTH_CANCELLED' || (e instanceof WebAuthnError && e.code === 'cancelled')) return
      setErr((e as Error)?.message || '注册失败')
    } finally { setBusy(''); st.reload() }
  }
  const remove = async () => {
    if (!(await confirm({ title: '移除 Passkey？', body: '移除后下次需要使用密码登录，可随时重新注册。', danger: true, confirmText: '移除' }))) return
    setErr(''); setBusy('del')
    try {
      const proof = await requestProof('passkey.delete', undefined, { title: '移除 Passkey' })
      const r = await api('DELETE', '/api/user/passkey', undefined, proofOptions(proof))
      r.success ? toast('Passkey 已移除') : setErr(r.message || '移除失败')
    } catch (e) { if ((e as any)?.code !== 'AUTH_CANCELLED') setErr((e as Error)?.message || '移除失败') } finally { setBusy(''); st.reload() }
  }
  const d = st.data
  const lastUsed = d?.last_used_at && !Number.isNaN(Date.parse(d.last_used_at)) ? relTime(Math.floor(Date.parse(d.last_used_at) / 1000)) : '尚未使用'
  const backup = d?.backup_eligible === undefined ? null : !d.backup_eligible ? '不可同步备份' : d.backup_state ? '已同步备份' : '未备份'
  return (
    <section className="card"><div className="card-head"><h2>Passkey</h2>{d && <span className={`badge ${d.enabled ? 'badge-ok' : ''}`}>{d.enabled ? '已启用' : '未启用'}</span>}{backup && <span className={`badge ${d?.backup_state ? 'badge-ok' : 'badge-warn'}`}>{backup}</span>}</div><div className="card-body stack-sm">
      {st.loading ? <Loading rows={2} /> : st.error ? <ErrorState message={st.error} onRetry={st.reload} /> : <>
        <p className="small text-2">{siteOn ? '使用设备指纹、面容、PIN 或安全密钥免密码登录。' : '管理员未开启 Passkey 登录。'}</p>
        {d!.enabled && <p className="xs muted">最近使用：{lastUsed}</p>}
        <div className="row-wrap">
          {!d!.enabled ? <button className="btn btn-primary" disabled={!siteOn || !!busy || (!supported && !isDemo())} onClick={register}>{busy === 'reg' ? '等待设备确认…' : '注册 Passkey'}</button>
            : <button className="btn btn-danger" disabled={!!busy} onClick={remove}>{busy === 'del' ? '移除中…' : '移除 Passkey'}</button>}
        </div>
        {!supported && !d!.enabled && <div className="alert" role="note">当前设备或浏览器不支持 Passkey。请使用支持生物识别或安全密钥的浏览器。</div>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </>}
    </div></section>
  )
}
