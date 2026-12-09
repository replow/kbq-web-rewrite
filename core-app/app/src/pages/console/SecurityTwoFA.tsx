// Two-factor authentication card (rc.52 features/security/components/two-fa-card.tsx,
// hooks/use-two-fa-setup.ts, dialogs/two-fa-setup|two-fa-backup|two-fa-disable).
//   setup : requestProof('2fa.setup') → POST /api/user/2fa/setup (X-Security-Proof)
//           → { secret, qr_code_data(otpauth://), backup_codes, flow_token, expires_at }
//   enable: POST /api/user/2fa/enable { code, flow_token } (singleUseAuthorization, no proof)
//   backup: requestProof('2fa.backup_codes.regenerate') → POST /api/user/2fa/backup_codes → { backup_codes }
//   disable: requestProof('2fa.disable') → POST /api/user/2fa/disable {}
// The otpauth QR code is rendered locally with qrcode-generator (no external service).
import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { useApi } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { proofOptions } from '../../lib/secure-verification'
import { useSecureVerification } from '../../components/SecureVerification'
import { CopyButton, Dialog, ErrorState, Loading, useToast } from '../../components/ui'

const isCancel = (e: unknown) => (e as any)?.code === 'AUTH_CANCELLED'
const errMsg = (e: unknown, fb = '操作失败') => (e as any)?.message || fb

/** Builds the SVG from the module matrix ourselves, so no markup from the backend is ever injected. */
export function QrCode({ value, size = 192, label }: { value: string; size?: number; label: string }) {
  const cells = useMemo(() => {
    try { const q = qrcode(0, 'M'); q.addData(value); q.make(); const n = q.getModuleCount(); const d: string[] = []
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d.push(`M${c + 4} ${r + 4}h1v1h-1z`)
      return { n: n + 8, d: d.join('') } } catch { return null }
  }, [value])
  if (!cells) return <div className="alert alert-danger">二维码生成失败，请改用手动输入密钥。</div>
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${cells.n} ${cells.n}`} shapeRendering="crispEdges" style={{ background: '#fff', borderRadius: 'var(--r-md)', border: '1px solid var(--border)' }}>
      <path d={cells.d} fill="#000" />
    </svg>
  )
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function BackupCodes({ codes }: { codes: string[] }) {
  const text = codes.join('\n')
  return (
    <div className="stack-sm">
      <ul aria-label="备用码" style={{ listStyle: 'none', margin: 0, padding: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8, border: '1px solid var(--border)', borderRadius: 'var(--r-md)' }}>
        {codes.map((c) => <li key={c} className="mono small" style={{ background: 'var(--bg-muted)', borderRadius: 6, padding: '6px 8px', textAlign: 'center' }}>{c}</li>)}
      </ul>
      <div className="row-wrap"><CopyButton text={text} label="复制全部" small={false} /><button type="button" className="btn" onClick={() => downloadText('kbq-backup-codes.txt', `空悲切 / KBQ API 两步验证备用码\n每个备用码只能使用一次。\n\n${text}\n`)}>下载 .txt</button></div>
    </div>
  )
}

interface SetupData { secret: string; qr_code_data: string; backup_codes: string[]; flow_token: string; expires_at: number }

export function TwoFACard() {
  const toast = useToast()
  const { requestProof } = useSecureVerification()
  const st = useApi<{ enabled: boolean; backup_codes_remaining: number; locked?: boolean }>('/api/user/2fa/status')
  const [setup, setSetup] = useState<SetupData | null>(null)
  const [backupOpen, setBackupOpen] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const startSetup = async () => {
    if (busy) return
    setBusy(true)
    try {
      const proof = await requestProof('2fa.setup', undefined, { title: '启用两步验证', description: '启用前请先确认身份。' })
      const r = await api<SetupData>('POST', '/api/user/2fa/setup', undefined, proofOptions(proof))
      if (r.success && r.data?.secret && r.data.flow_token) setSetup(r.data)
      else { toast(r.message || '无法开始设置', 'err'); st.reload() }
    } catch (e) { if (!isCancel(e)) toast(errMsg(e), 'err') } finally { setBusy(false) }
  }
  const d = st.data
  return (
    <section className="card"><div className="card-head"><h2>两步验证</h2>{d && <span className={`badge ${d.enabled ? 'badge-ok' : ''}`}>{d.enabled ? '已启用' : '未启用'}</span>}</div><div className="card-body stack-sm">
      {st.loading ? <Loading rows={2} /> : st.error ? <ErrorState message={st.error} onRetry={st.reload} /> : d!.enabled ? <>
        <p className="small text-2">登录与敏感操作需要验证器动态码。剩余备用码 <b>{d!.backup_codes_remaining}</b> 个{d!.backup_codes_remaining <= 2 ? '，建议重新生成。' : '。'}</p>
        {d!.locked && <div className="alert alert-warn">多次输入错误，两步验证暂时锁定。</div>}
        <div className="row-wrap"><button className="btn" onClick={() => setBackupOpen(true)}>重新生成备用码</button><button className="btn btn-danger" onClick={() => setDisableOpen(true)}>关闭两步验证</button></div>
      </> : <>
        <p className="small text-2">使用身份验证器 App（如 1Password、Google Authenticator、Microsoft Authenticator）生成 6 位动态码。</p>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={startSetup}>{busy ? '准备中…' : '启用两步验证'}</button>
      </>}
    </div>
      <SetupDialog data={setup} onClose={() => setSetup(null)} onRestart={() => { setSetup(null); void startSetup() }} onEnabled={() => { setSetup(null); toast('两步验证已启用'); st.reload() }} />
      <BackupDialog open={backupOpen} onClose={() => { setBackupOpen(false); st.reload() }} />
      <DisableDialog open={disableOpen} onClose={() => setDisableOpen(false)} onDone={() => { setDisableOpen(false); toast('两步验证已关闭'); st.reload() }} />
    </section>
  )
}

const STEPS = ['扫描二维码', '保存备用码', '验证动态码']
function SetupDialog({ data, onClose, onEnabled, onRestart }: { data: SetupData | null; onClose: () => void; onEnabled: () => void; onRestart: () => void }) {
  const [step, setStep] = useState(0)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setStep(0); setCode(''); setErr('') }, [data?.flow_token])
  if (!data) return null
  const enable = async () => {
    const c = code.trim()
    if (!/^\d{6}$/.test(c)) { setErr('请输入 6 位数字动态码'); return }
    if (data.expires_at * 1000 <= Date.now()) { setErr('本次设置已过期，请重新开始并保存新的备用码。'); return }
    setBusy(true); setErr('')
    try {
      const r: any = await api('POST', '/api/user/2fa/enable', { code: c, flow_token: data.flow_token }, { singleUseAuthorization: true })
      if (r.success) onEnabled()
      else if (r.code === 'TWOFA_SETUP_INVALID') setErr('本次设置已失效，请重新开始。')
      else setErr(r.message || '动态码不正确')
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const expired = err.includes('过期') || err.includes('失效')
  return (
    <Dialog open onClose={onClose} title={`设置两步验证 · 第 ${step + 1}/3 步：${STEPS[step]}`}
      footer={<>
        {step > 0 && <button className="btn" disabled={busy} onClick={() => setStep(step - 1)}>上一步</button>}
        <span className="spacer" />
        <button className="btn" onClick={onClose} disabled={busy}>取消</button>
        {step < 2 ? <button className="btn btn-primary" onClick={() => setStep(step + 1)}>下一步</button>
          : expired ? <button className="btn btn-primary" onClick={onRestart}>重新开始</button>
            : <button className="btn btn-primary" disabled={busy || !code} onClick={enable}>{busy ? '启用中…' : '启用两步验证'}</button>}
      </>}>
      <div className="stack">
        <div className="steps" role="list" aria-label="设置步骤" style={{ marginBottom: 0 }}>{STEPS.map((s, i) => <div key={s} role="listitem" aria-current={i === step ? 'step' : undefined} className={i <= step ? 'on' : ''}><b>{i + 1}</b>{s}</div>)}</div>
        {isDemo() && <div className="alert" role="note">演示模式：以下密钥为本地生成的演示数据，不要添加到真实验证器；最后一步不会真正启用。</div>}
        {step === 0 && <div className="stack-sm" style={{ alignItems: 'center' }}>
          <p className="small text-2" style={{ alignSelf: 'stretch' }}>用验证器 App 扫描二维码。</p>
          <QrCode value={data.qr_code_data} label="两步验证二维码" />
          <div className="field" style={{ alignSelf: 'stretch' }}><label htmlFor="tfa-secret">无法扫码时，手动输入密钥</label>
            <div className="input-group"><input id="tfa-secret" className="input mono" readOnly value={data.secret} /><CopyButton text={data.secret} small={false} /></div></div>
        </div>}
        {step === 1 && <div className="stack-sm">
          <div className="alert alert-warn">请把备用码保存在安全的地方。手机丢失时可用备用码登录，每个只能使用一次。</div>
          <BackupCodes codes={data.backup_codes} />
        </div>}
        {step === 2 && <div className="field"><label htmlFor="tfa-code">验证器中的 6 位动态码</label>
          <input id="tfa-code" className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && enable()} aria-invalid={!!err} data-autofocus disabled={busy} />
          <div className="hint">设置有效期至 {new Date(data.expires_at * 1000).toLocaleTimeString()}</div></div>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </div>
    </Dialog>
  )
}

function BackupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { requestProof } = useSecureVerification()
  const [codes, setCodes] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!open) { setCodes([]); setErr(''); setNote('') } }, [open])
  if (!open) return null
  const regen = async () => {
    setBusy(true); setErr('')
    try {
      const proof = await requestProof('2fa.backup_codes.regenerate', undefined, { title: '重新生成备用码' })
      const r = await api<{ backup_codes: string[] }>('POST', '/api/user/2fa/backup_codes', {}, proofOptions(proof))
      if (r.success && r.data?.backup_codes?.length) { setCodes(r.data.backup_codes); setNote(r.message && r.message.includes('演示') ? r.message : '') }
      else setErr(r.message || '生成失败')
    } catch (e) { if (!isCancel(e)) setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="重新生成备用码"
      footer={codes.length ? <button className="btn btn-primary" onClick={onClose}>我已保存</button> : <><button className="btn" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-primary" onClick={regen} disabled={busy}>{busy ? '生成中…' : '生成新备用码'}</button></>}>
      <div className="stack">
        {codes.length ? <>
          <div className="alert alert-warn">新的备用码只显示这一次，旧备用码已全部失效。</div>
          {note && <div className="alert" role="note">{note}</div>}
          <BackupCodes codes={codes} />
        </> : <p className="small text-2">生成新的备用码后，现有备用码将全部失效。</p>}
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </div>
    </Dialog>
  )
}

function DisableDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { requestProof } = useSecureVerification()
  const [ack, setAck] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!open) { setAck(false); setErr('') } }, [open])
  if (!open) return null
  const go = async () => {
    if (!ack) return
    setBusy(true); setErr('')
    try {
      const proof = await requestProof('2fa.disable', undefined, { title: '关闭两步验证' })
      const r = await api('POST', '/api/user/2fa/disable', {}, proofOptions(proof))
      r.success ? onDone() : setErr(r.message || '关闭失败')
    } catch (e) { if (!isCancel(e)) setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="关闭两步验证"
      footer={<><button className="btn" onClick={onClose} disabled={busy}>取消</button><button className="btn btn-danger" onClick={go} disabled={!ack || busy}>{busy ? '处理中…' : '关闭两步验证'}</button></>}>
      <div className="stack">
        <div className="alert alert-danger">关闭后账户只受密码保护，安全性会降低。</div>
        <label className="check"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />我了解关闭后将移除验证器绑定和全部备用码。</label>
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
      </div>
    </Dialog>
  )
}
