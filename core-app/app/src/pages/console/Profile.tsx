import { useState } from 'react'
import { useApi, useTitle, useUnsavedGuard } from '../../hooks'
import { api } from '../../lib/api'
import { isDemo } from '../../lib/mode'
import { reloadUser, useSession } from '../../lib/session'
import { roleLabel } from '../../lib/roles'
import { dt, fmtQuota } from '../../lib/format'
import { Turnstile, useTurnstile, withTurnstile } from '../../lib/turnstile'
import { Dialog, Field, PageHead, Switch, useToast } from '../../components/ui'
import { NAV } from '../../routes/nav'
import { parseSetting, updateUserSettings } from './userSettings'

/** rc.52 profile-header 使用 AvatarFallback（首字母头像，无上传）。 */
function initials(name: string) {
  const s = name.trim()
  if (!s) return '?'
  const cjk = s.match(/[\u4e00-\u9fff]/)
  if (cjk) return cjk[0]
  const parts = s.split(/[\s._-]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : s.slice(0, 2)).toUpperCase()
}

export default function Profile() {
  useTitle('个人资料')
  const { user, status } = useSession()
  const toast = useToast()
  const setting = parseSetting(user?.setting)
  const [name, setName] = useState(user?.display_name ?? '')
  const [nameErr, setNameErr] = useState('')
  const [notify, setNotify] = useState({ notify_type: setting.notify_type ?? 'email', quota_warning_threshold: setting.quota_warning_threshold ?? 500000, webhook_url: setting.webhook_url ?? '', accept_unset_model_ratio_model: !!setting.accept_unset_model_ratio_model })
  const [lang, setLang] = useState(localStorage.getItem('kbq.lang') || 'zh-CN')
  const [hidden, setHidden] = useState<string[]>(setting.sidebar_hidden ?? [])
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)

  const saveName = async () => {
    if (!name.trim() || name.length > 20) { setNameErr('显示名 1–20 字'); return }
    setNameErr('')
    const r = await api('PUT', '/api/user/self', { display_name: name.trim() })
    r.success ? (toast(r.message || '已保存'), reloadUser(), setDirty(false)) : toast(r.message || '保存失败', 'err')
  }
  const saveSettings = async () => {
    if (notify.notify_type === 'webhook' && !/^https:\/\//.test(notify.webhook_url)) { toast('Webhook 地址需以 https:// 开头', 'err'); return }
    const r = await updateUserSettings({ ...notify, sidebar_hidden: hidden })
    r.success ? (toast(r.message || '已保存'), reloadUser(), setDirty(false)) : toast(r.message || '保存失败', 'err')
  }
  const display = user!.display_name || user!.username
  return (
    <>
      <PageHead title="个人资料" />
      <section className="card" style={{ marginBottom: 16 }}><div className="card-body row" style={{ flexWrap: 'wrap', gap: 16 }}>
        <span className="avatar" aria-hidden style={{ width: 56, height: 56, fontSize: 20, borderRadius: 'var(--r-lg)' }}>{initials(user!.username || display)}</span>
        <div className="stack-sm" style={{ minWidth: 0, flex: 1 }}>
          <div className="row-wrap"><h2 style={{ margin: 0, fontSize: 'var(--fs-lg)' }} className="ellipsis">{display}</h2><span className="badge">{roleLabel(user!.role)}</span></div>
          <div className="row-wrap xs muted"><span>@{user!.username}</span>{user!.email && <span>{user!.email}</span>}{user!.group && <span>分组 {user!.group}</span>}<span>ID {user!.id}</span></div>
        </div>
        <dl className="kv-list" style={{ minWidth: 180 }}><dt>余额</dt><dd>{fmtQuota(user!.quota)}</dd><dt>已用</dt><dd>{fmtQuota(user!.used_quota)}</dd><dt>请求数</dt><dd>{user!.request_count ?? 0}</dd></dl>
      </div></section>
      <div className="grid-2">
        <section className="card"><div className="card-head"><h2>基本信息</h2></div><div className="card-body stack">
          <dl className="kv-list"><dt>用户名</dt><dd>{user!.username}</dd><dt>角色</dt><dd>{roleLabel(user!.role)}</dd><dt>分组</dt><dd>{user!.group}</dd><dt>邮箱</dt><dd>{user!.email || '未绑定'}（在「安全与访问」中修改）</dd></dl>
          <Field label="显示名" htmlFor="dn" error={nameErr}><div className="input-group"><input id="dn" className="input" value={name} onChange={(e) => { setName(e.target.value); setDirty(true) }} aria-invalid={!!nameErr} /><button className="btn" onClick={saveName}>保存</button></div></Field>
        </div></section>
        {status.checkin_enabled === true ? <CheckinCard /> : <section className="card"><div className="card-head"><h2>每日签到</h2></div><div className="card-body"><p className="small muted">签到功能未开启。</p></div></section>}
        <section className="card"><div className="card-head"><h2>通知</h2></div><div className="card-body stack">
          <Field label="通知方式" htmlFor="nt"><select id="nt" className="select" value={notify.notify_type} onChange={(e) => { setNotify({ ...notify, notify_type: e.target.value }); setDirty(true) }}><option value="email">邮件</option><option value="webhook">Webhook</option><option value="bark">Bark</option></select></Field>
          {notify.notify_type === 'webhook' && <Field label="Webhook 地址" htmlFor="wh"><input id="wh" className="input" type="url" value={notify.webhook_url} onChange={(e) => { setNotify({ ...notify, webhook_url: e.target.value }); setDirty(true) }} /></Field>}
          <Field label="余额预警阈值（quota）" htmlFor="qt" hint={`≈ ${fmtQuota(notify.quota_warning_threshold)}`}><input id="qt" className="input" type="number" min={0} value={notify.quota_warning_threshold} onChange={(e) => { setNotify({ ...notify, quota_warning_threshold: Number(e.target.value) }); setDirty(true) }} /></Field>
          <Switch checked={notify.accept_unset_model_ratio_model} onChange={(v) => { setNotify({ ...notify, accept_unset_model_ratio_model: v }); setDirty(true) }} label="允许调用未设置价格的模型" />
          <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={saveSettings}>保存通知设置</button>
        </div></section>
        <section className="card"><div className="card-head"><h2>偏好</h2></div><div className="card-body stack">
          <Field label="界面语言" htmlFor="lg" hint="本版本界面仅提供简体中文；该选项保存在本地。"><select id="lg" className="select" value={lang} onChange={(e) => { setLang(e.target.value); localStorage.setItem('kbq.lang', e.target.value) }}><option value="zh-CN">简体中文</option><option value="en" disabled>English（未翻译）</option></select></Field>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="label" style={{ marginBottom: 8 }}>侧栏显示的模块</legend>
            <div className="stack-sm">{NAV.filter((g) => g.id !== 'admin').flatMap((g) => g.items).map((i) => <label key={i.to} className="check"><input type="checkbox" checked={!hidden.includes(i.to)} onChange={(e) => { setHidden(e.target.checked ? hidden.filter((x) => x !== i.to) : [...hidden, i.to]); setDirty(true) }} />{i.title}</label>)}</div>
          </fieldset>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={saveSettings}>保存偏好</button>
          <p className="xs muted">注册于 {dt((user as any).created_at)}</p>
        </div></section>
      </div>
    </>
  )
}

interface CheckinData { enabled: boolean; stats?: { checked_in_today: boolean; total_checkins: number; total_quota: number; checkin_count: number; records: { checkin_date: string; quota_awarded: number }[] } }

/** rc.52 checkin-calendar-card：GET /api/user/checkin?month=YYYY-MM；POST /api/user/checkin[?turnstile=]. */
function CheckinCard() {
  const toast = useToast()
  const ts = useTurnstile()
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const month = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}`
  const c = useApi<CheckinData>('/api/user/checkin', { month })
  const [tsOpen, setTsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const awarded = new Map((c.data?.stats?.records ?? []).map((r) => [r.checkin_date, r.quota_awarded]))
  const monthQuota = [...awarded.values()].reduce((a, b) => a + (b || 0), 0)
  const checkedToday = c.data?.stats?.checked_in_today === true
  const first = new Date(ym.y, ym.m, 1).getDay(), days = new Date(ym.y, ym.m + 1, 0).getDate()
  const iso = (d: number) => `${month}-${String(d).padStart(2, '0')}`
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth()
  const shift = (n: number) => { const d = new Date(ym.y, ym.m + n, 1); setYm({ y: d.getFullYear(), m: d.getMonth() }) }

  const submit = async () => {
    if (!ts.validate()) return
    setBusy(true)
    const r = await api<{ quota_awarded: number }>('POST', ts.param ? withTurnstile('/api/user/checkin', ts.param) : '/api/user/checkin', {})
    setBusy(false)
    if (r.success) { toast(`${isDemo() ? '签到成功（演示）' : '签到成功'}，获得 ${fmtQuota(r.data?.quota_awarded ?? 0)}`); setTsOpen(false); c.reload(); reloadUser() }
    else { ts.reset(); toast(r.message || '签到失败', 'err') }
  }
  const start = () => { if (ts.enabled) setTsOpen(true); else void submit() }
  return (
    <section className="card"><div className="card-head"><h2>每日签到</h2><span className="spacer" />{c.data?.enabled && <button className="btn btn-sm btn-primary" disabled={checkedToday || busy} onClick={start}>{checkedToday ? '今日已签到' : busy ? '签到中…' : '签到'}</button>}</div><div className="card-body stack-sm">
      {c.error ? <p className="small muted">{c.error}</p> : !c.data ? <p className="small muted">加载中…</p> : !c.data.enabled ? <p className="small muted">签到功能未开启。</p> : <>
        <dl className="kv-list"><dt>累计签到</dt><dd>{c.data.stats?.total_checkins ?? 0} 天</dd><dt>累计获得</dt><dd>{fmtQuota(c.data.stats?.total_quota ?? 0)}</dd><dt>本月</dt><dd>{c.data.stats?.checkin_count ?? awarded.size} 天 · {fmtQuota(monthQuota)}</dd></dl>
        <div className="row"><button className="btn btn-sm btn-ghost" onClick={() => shift(-1)} aria-label="上个月">‹</button><span className="small" aria-live="polite">{ym.y} 年 {ym.m + 1} 月</span><button className="btn btn-sm btn-ghost" disabled={isCurrent} onClick={() => shift(1)} aria-label="下个月">›</button></div>
        <div className="calendar" role="grid" aria-label={`${ym.y} 年 ${ym.m + 1} 月签到`}>
          {['日', '一', '二', '三', '四', '五', '六'].map((d) => <div key={d} className="head" role="columnheader">{d}</div>)}
          {Array.from({ length: first }, (_, i) => <div key={`e${i}`} style={{ background: 'none' }} />)}
          {Array.from({ length: days }, (_, i) => { const q = awarded.get(iso(i + 1)); return <div key={i} role="gridcell" title={q ? `获得 ${fmtQuota(q)}` : undefined} className={`${q !== undefined ? 'on' : ''} ${isCurrent && i + 1 === now.getDate() ? 'today' : ''}`} aria-label={`${i + 1} 日${q !== undefined ? ` 已签到，获得 ${fmtQuota(q)}` : ''}`}>{i + 1}</div> })}
        </div>
      </>}
    </div>
      <Dialog open={tsOpen} onClose={() => setTsOpen(false)} title="人机验证" footer={<><button className="btn" onClick={() => setTsOpen(false)}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '签到中…' : '完成验证并签到'}</button></>}>
        <div className="stack-sm"><p className="small text-2">站点要求完成人机验证后才能签到。</p><Turnstile ts={ts} /></div>
      </Dialog>
    </section>
  )
}
