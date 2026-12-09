import { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { useTitle } from '../../hooks'
import { api } from '../../lib/api'
import { Brand, ThemeToggle } from '../../layouts/Layouts'
import { DemoNote, Field, Loading, useToast } from '../../components/ui'
import { isDemo } from '../../lib/mode'

/** 初始化向导：数据库(只读) → 管理员账号 → 使用模式 → 确认。已初始化则跳首页。 */
export default function Setup() {
  useTitle('初始化')
  const toast = useToast()
  const [info, setInfo] = useState<{ status: boolean; root_init: boolean; database_type: string } | null>(null)
  const [err, setErr] = useState('')
  const [step, setStep] = useState(0)
  const [f, setF] = useState({ username: 'root', password: '', confirm: '', mode: 'external' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('GET', '/api/setup').then((r) => (r.success ? setInfo(r.data) : setErr(r.message || '无法获取初始化状态'))).catch((e) => setErr(e.message)) }, [])
  // Demo mode deliberately shows the wizard even though the mock reports "initialised", so it can be reviewed.
  if (info?.status && !isDemo()) return <Navigate to="/" replace />

  // 对齐 rc.52：setup-wizard.tsx 要求用户名非空；controller/setup.go:66 用户名 ≤12（Go len 按字节）；
  // lib/password-policy.ts accountPasswordSchema 密码 8–128 个 Unicode 字符
  const validate = () => {
    const e: Record<string, string> = {}
    const name = f.username.trim()
    if (!name) e.username = '请输入管理员用户名'
    else if (new TextEncoder().encode(name).length > 12) e.username = '用户名不能超过 12 个字符（中文按 3 个计）'
    const pwLen = [...f.password].length
    if (pwLen < 8 || pwLen > 128) e.password = '密码长度需为 8–128 个字符'
    if (f.password !== f.confirm) e.confirm = '两次输入不一致'
    setErrors(e); return !Object.keys(e).length
  }
  const submit = async () => {
    setBusy(true)
    // 原版 features/setup/api.ts buildSetupPayload：root 已初始化时只发送使用模式，不带用户名/密码
    const mode = { SelfUseModeEnabled: f.mode === 'self', DemoSiteEnabled: f.mode === 'demo' }
    const r = await api('POST', '/api/setup', info?.root_init ? mode : { username: f.username.trim(), password: f.password, confirmPassword: f.confirm, ...mode })
    setBusy(false)
    if (r.success) { toast('初始化完成'); location.assign('/sign-in') } else toast(r.message || '初始化失败', 'err')
  }
  const steps = ['数据库', '管理员', '使用模式', '确认']
  return (
    <div className="auth-wrap">
      <header className="pub-header"><div className="inner"><Brand /><span className="spacer" /><ThemeToggle /></div></header>
      <main className="auth-main" id="main">
        <div className="auth-card" style={{ maxWidth: 560 }}>
          <h1>初始化系统</h1>
          <p className="lead">首次部署需创建超级管理员并选择使用模式。</p>
          {isDemo() && <div style={{ marginBottom: 16 }}><DemoNote>演示模式：可浏览全部步骤，但最后一步不会执行真实初始化。</DemoNote></div>}
          <div className="steps" aria-label="进度">{steps.map((s, i) => <div key={s} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}><b>{i + 1}</b>{s}</div>)}</div>
          {!info && !err ? <Loading /> : err ? <div className="alert alert-danger" role="alert">{err}</div> : (
            <div className="card card-pad stack">
              {step === 0 && <>
                <dl className="kv-list"><dt>数据库类型</dt><dd>{info!.database_type}</dd><dt>超级管理员</dt><dd>{info!.root_init ? '已存在' : '未创建'}</dd></dl>
                {info!.database_type === 'sqlite' && <div className="alert alert-warn">当前使用 SQLite。生产环境建议使用 MySQL / PostgreSQL，并确保数据目录已持久化。</div>}
                <p className="small muted">数据库由环境变量 SQL_DSN 决定，此处仅展示，不可修改。</p>
              </>}
              {step === 1 && (info!.root_init ? <div className="alert">超级管理员已存在，跳过此步。</div> : <>
                <Field label="用户名" htmlFor="su" error={errors.username} required><input id="su" className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} aria-invalid={!!errors.username} autoComplete="username" /></Field>
                <Field label="密码" htmlFor="sp" error={errors.password} required><input id="sp" type="password" className="input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} aria-invalid={!!errors.password} autoComplete="new-password" /></Field>
                <Field label="确认密码" htmlFor="sc" error={errors.confirm} required><input id="sc" type="password" className="input" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} aria-invalid={!!errors.confirm} autoComplete="new-password" /></Field>
              </>)}
              {step === 2 && <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack-sm">
                <legend className="label" style={{ marginBottom: 8 }}>使用模式</legend>
                {[['external', '对外运营', '开放注册、计费与充值'], ['self', '自用模式', '不计费，适合个人或团队内部'], ['demo', '演示站点', '只读演示，限制敏感操作']].map(([v, t, d]) => (
                  <label key={v} className="card card-pad check" style={{ alignItems: 'flex-start' }}><input type="radio" name="mode" checked={f.mode === v} onChange={() => setF({ ...f, mode: v })} /><span><b>{t}</b><br /><span className="small muted">{d}</span></span></label>
                ))}
              </fieldset>}
              {step === 3 && <dl className="kv-list"><dt>数据库</dt><dd>{info!.database_type}</dd><dt>管理员</dt><dd>{info!.root_init ? '沿用已有' : f.username}</dd><dt>模式</dt><dd>{{ external: '对外运营', self: '自用模式', demo: '演示站点' }[f.mode]}</dd></dl>}
              <div className="form-actions">
                {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>上一步</button>}
                {step < 3 ? <button className="btn btn-primary" onClick={() => { if (step === 1 && !info!.root_init && !validate()) return; setStep(step + 1) }}>下一步</button>
                  : <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '完成初始化'}</button>}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
