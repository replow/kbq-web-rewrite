/**
 * /users — 用户管理（role≥10）。
 * 业务规则对齐 rc.52 web/src/features/users + controller/user.go：
 * - 管理员只能操作角色低于自己的用户；超级管理员可操作所有人，但不能禁用/删除/降级超级管理员，也不能重置其 2FA/Passkey。
 * - 只有超级管理员可以把用户提升为管理员；新建用户时管理员只能建普通用户。
 * - 密码 8–128 位（新建必填，编辑留空=不修改）；用户名/显示名最长 20 字；分组/备注/额度只在编辑时修改，额度通过「调整额度」原子操作。
 * - 超级管理员编辑/新建管理员时可设置 admin_permissions（目录来自 GET /api/authz/catalog）；矩阵未改动时不提交，避免无谓的安全验证。
 * - 敏感操作由 api 层调用 Core 安全验证（X-Security-Proof，一次性）；用户取消验证时静默结束。
 * - 批量启用/禁用/删除：原版没有批量接口（其批量工具栏为空），这里逐个调用 POST /api/user/manage / DELETE /api/user/:id/，
 *   每个用户各需一次安全验证（proof 一次性、绑定 user_id），取消即停止后续。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryState, useTitle } from '../../../hooks'
import { dt, fmtQuota, QUOTA_PER_UNIT } from '../../../lib/format'
import { roleLabel } from '../../../lib/roles'
import { DataTable, DemoNote, Dialog, Drawer, Empty, ErrorState, Field, Loading, PageHead, Pager, RowMenu, Seg, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { QuotaAdjustMode, UserAction } from '../api'
import { BINDING_FIELDS, ROLE_ADMIN, ROLE_SUPER_ADMIN, ROLE_USER, type AdminPermissionMatrix, type AdminUser, type Paged, type PermissionCatalog } from '../types'
import { BindingDialog, DEMO_TAG, errText, isCancel, UserSubsDrawer } from './users-dialogs'
import { normalizePerms, PermissionMatrix, samePerms } from './users-perms'
import '../admin-people.css'

const STATUS: Record<number, [string, string]> = { 1: ['正常', 'badge-ok'], 2: ['已封禁', 'badge-danger'], [-1]: ['已删除', 'badge-outline'] }
const ACTION_OK: Record<UserAction, string> = {
  enable: '已解封', disable: '已封禁', promote: '已提升为管理员', demote: '已降级为普通用户', delete: '已删除',
  reset_2fa: '已重置两步验证', reset_passkey: '已重置 Passkey',
}
/** 已绑定的内置第三方账号（邮箱不计入第三方） */
const boundList = (u: AdminUser) => BINDING_FIELDS.filter((b) => b.type !== 'email' && !!u[b.field])

/** 页面内操作权限：与后端 ManageUser/UpdateUser 的校验一致，按钮层面提前禁用并说明原因。 */
function perms(me: number, u: AdminUser) {
  const higher = me !== ROLE_SUPER_ADMIN && u.role >= me
  const isRoot = u.role === ROLE_SUPER_ADMIN
  return {
    edit: !higher, why: higher ? '不能操作角色不低于自己的用户' : '',
    toggle: !higher && !isRoot,
    promote: !higher && u.role < ROLE_ADMIN && me === ROLE_SUPER_ADMIN,
    demote: !higher && u.role >= ROLE_ADMIN && !isRoot,
    dangerous: !higher && !isRoot,
  }
}

function useLoad<T>(fn: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const f = useRef(fn); f.current = fn
  const reload = useCallback(async () => {
    const id = ++seq.current
    setLoading(true); setError(null)
    try { const d = await f.current(); if (id === seq.current) setData(d) }
    catch (e) { if (id === seq.current) setError(errText(e)) }
    finally { if (id === seq.current) setLoading(false) }
  }, [])
  useEffect(() => { reload() }, [reload, key])
  return { data, loading, error, reload }
}

/** 稳定引用的回调：Core Dialog/Drawer 的焦点陷阱以 onClose 为依赖，引用变化会把焦点抢回首个输入框。 */
function useEvent<A extends unknown[]>(fn: (...a: A) => void) {
  const r = useRef(fn); r.current = fn
  return useCallback((...a: A) => r.current(...a), [])
}

type BulkAction = 'enable' | 'disable' | 'delete'
const BULK_LABEL: Record<BulkAction, string> = { enable: '解封', disable: '封禁', delete: '删除' }

export default function Users() {
  useTitle('用户管理')
  const { api, mode, role: me } = useAdmin()
  const demo = mode === 'demo'
  const q = useQueryState()
  const toast = useToast()
  const confirm = useConfirm()
  const page = Number(q.get('p', '1')) || 1, size = Number(q.get('size', '10')) || 10
  const kw = q.get('q'), fRole = q.get('role'), fGroup = q.get('group'), fStatus = q.get('status')
  const list = useLoad<Paged<AdminUser>>(() => api.listUsers({ page, pageSize: size, keyword: kw || undefined, role: fRole || undefined, group: fGroup || undefined, status: fStatus || undefined }), JSON.stringify([mode, page, size, kw, fRole, fGroup, fStatus]))
  const groups = useLoad<string[]>(() => api.groups(), mode)
  const [edit, setEdit] = useState<AdminUser | 'new' | null>(null)
  const [quotaFor, setQuotaFor] = useState<AdminUser | null>(null)
  const [bindFor, setBindFor] = useState<AdminUser | null>(null)
  const [subsFor, setSubsFor] = useState<AdminUser | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [bulk, setBulk] = useState<{ action: BulkAction; done: number; total: number } | null>(null)
  const rows = list.data?.items ?? []
  const filtered = !!(kw || fRole || fGroup || fStatus)
  const closeBind = useEvent(() => setBindFor(null))
  const closeQuota = useEvent(() => setQuotaFor(null))
  const closeSubs = useEvent(() => setSubsFor(null))
  useEffect(() => { setSel(new Set()) }, [page, size, kw, fRole, fGroup, fStatus, mode])

  /** 统一执行写操作：成功 toast（演示标注）；取消安全验证时静默；失败 toast。 */
  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn()
      toast(demo ? okMsg + DEMO_TAG : okMsg)
      list.reload()
      return true
    } catch (e) {
      if (!isCancel(e)) toast(errText(e), 'err')
      return false
    }
  }

  const manage = async (u: AdminUser, action: UserAction) => {
    const name = u.display_name || u.username
    if (action === 'delete') {
      const ok = await confirm({ title: '删除用户', danger: true, confirmText: '永久删除', typeToConfirm: u.username,
        body: <>将删除用户 <b>{u.username}</b>，其令牌与余额将一并失效。此操作不可撤销。</> })
      if (ok) await run(() => api.manageUser(u.id, 'delete'), ACTION_OK.delete)
      return
    }
    const texts: Record<Exclude<UserAction, 'delete'>, { title: string; body: string; confirmText: string; danger?: boolean }> = {
      disable: { title: '封禁用户', body: `封禁后「${name}」将无法登录，其令牌调用也会被拒绝。可随时解封。`, confirmText: '封禁', danger: true },
      enable: { title: '解封用户', body: `恢复「${name}」的登录与调用权限。`, confirmText: '解封' },
      promote: { title: '提升为管理员', body: `「${name}」将获得管理员权限，可管理渠道、用户与兑换码。`, confirmText: '提升' },
      demote: { title: '降级为普通用户', body: `「${name}」将失去全部管理权限。`, confirmText: '降级', danger: true },
      reset_2fa: { title: '重置两步验证', body: `重置「${name}」的两步验证（2FA）。对方需重新设置后才能继续使用 2FA。`, confirmText: '重置 2FA', danger: true },
      reset_passkey: { title: '重置 Passkey', body: `重置「${name}」的 Passkey。对方需重新注册 Passkey 才能使用免密登录。`, confirmText: '重置 Passkey', danger: true },
    }
    if (await confirm(texts[action])) await run(() => api.manageUser(u.id, action), ACTION_OK[action])
  }

  /** 批量：只处理当前页中可操作且状态需要变化的用户；逐个提交，取消验证即停止 */
  const runBulk = async (action: BulkAction) => {
    const picked = rows.filter((u) => sel.has(u.id))
    const ok = picked.filter((u) => {
      const p = perms(me, u)
      if (u.status === -1) return false
      if (action === 'delete') return p.dangerous
      return p.toggle && (action === 'enable' ? u.status === 2 : u.status === 1)
    })
    const skipped = picked.length - ok.length
    if (!ok.length) { toast(`所选用户都不需要或不能${BULK_LABEL[action]}（超级管理员、角色不低于你的用户、已删除或状态已一致的用户会被跳过）`, 'err'); return }
    const confirmed = await confirm({
      title: `批量${BULK_LABEL[action]} ${ok.length} 个用户`, danger: action !== 'enable', confirmText: BULK_LABEL[action],
      typeToConfirm: action === 'delete' && ok.length >= 3 ? '确认删除' : undefined,
      body: <div className="stack-sm">
        <span>{ok.slice(0, 8).map((u) => u.username).join('、')}{ok.length > 8 ? ` 等 ${ok.length} 个` : ''}</span>
        {skipped > 0 && <span className="small muted">另有 {skipped} 个所选用户不满足条件，将被跳过。</span>}
        {action === 'delete' && <span className="small">删除不可撤销。</span>}
        {!demo && <span className="small">原版没有批量接口，将逐个提交；每个用户都需要单独完成一次身份验证，取消任意一次即停止后续操作。</span>}
      </div>,
    })
    if (!confirmed) return
    setBulk({ action, done: 0, total: ok.length })
    let done = 0, failed = 0, stopped = false
    const firstErr: string[] = []
    for (const u of ok) {
      try { await api.manageUser(u.id, action); done++ }
      catch (e) { if (isCancel(e)) { stopped = true; break } failed++; if (firstErr.length < 2) firstErr.push(`${u.username}：${errText(e)}`) }
      setBulk({ action, done: done + failed, total: ok.length })
    }
    setBulk(null); setSel(new Set()); list.reload()
    const msg = `批量${BULK_LABEL[action]}：成功 ${done} 个${failed ? `，失败 ${failed} 个（${firstErr.join('；')}）` : ''}${stopped ? '，已取消剩余操作' : ''}${skipped ? `，跳过 ${skipped} 个` : ''}`
    toast(demo && done ? msg + DEMO_TAG : msg, failed && !done ? 'err' : undefined)
  }

  return (
    <>
      <PageHead title="用户管理" desc="管理账号、角色、分组、额度与订阅。敏感操作在真实模式下需要身份验证。"
        actions={<button className="btn btn-primary" onClick={() => setEdit('new')}><Icon name="plus" />新建用户</button>} />
      <div className="stack">
        {demo && <DemoNote>演示模式：以下为示例用户，所有修改只保存在本机浏览器的演示数据中，不会发送到任何服务器。</DemoNote>}
        {!demo && <div className="alert alert-info" role="note">新建管理员、修改密码或管理员权限、封禁/解封、提升/降级、删除、重置 2FA/Passkey、解绑第三方账号需要一次性身份验证，执行时会弹出验证对话框；新建普通用户、编辑资料、调整额度与订阅操作不需要。</div>}
        <div className="card">
          <div className="toolbar" role="search">
            <input className="input" type="search" placeholder="用户名 / 显示名 / 邮箱 / ID" aria-label="搜索用户" defaultValue={kw}
              onKeyDown={(e) => e.key === 'Enter' && q.set({ q: (e.target as HTMLInputElement).value.trim() })}
              onBlur={(e) => e.target.value.trim() !== kw && q.set({ q: e.target.value.trim() })} />
            <select className="select" aria-label="角色筛选" value={fRole} onChange={(e) => q.set({ role: e.target.value })}>
              <option value="">全部角色</option><option value={ROLE_USER}>普通用户</option><option value={ROLE_ADMIN}>管理员</option><option value={ROLE_SUPER_ADMIN}>超级管理员</option>
            </select>
            <select className="select" aria-label="分组筛选" value={fGroup} onChange={(e) => q.set({ group: e.target.value })}>
              <option value="">全部分组</option>{(groups.data ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select className="select" aria-label="状态筛选" value={fStatus} onChange={(e) => q.set({ status: e.target.value })}>
              <option value="">全部状态</option><option value="1">正常</option><option value="2">已封禁</option><option value="-1">已删除</option>
            </select>
            {filtered && <button className="btn btn-sm btn-ghost" onClick={() => q.set({ q: '', role: '', group: '', status: '' })}>清除筛选</button>}
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost btn-icon" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
          </div>
          {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">
            <span aria-live="polite">{bulk ? `正在${BULK_LABEL[bulk.action]} ${bulk.done}/${bulk.total}…` : `已选 ${sel.size} 个用户`}</span><span className="spacer" />
            <button className="btn btn-sm" disabled={!!bulk} onClick={() => runBulk('enable')}>解封</button>
            <button className="btn btn-sm" disabled={!!bulk} onClick={() => runBulk('disable')}>封禁</button>
            <button className="btn btn-sm btn-danger" disabled={!!bulk} onClick={() => runBulk('delete')}>删除</button>
            <button className="btn btn-sm btn-ghost" disabled={!!bulk} onClick={() => setSel(new Set())}>取消选择</button>
          </div>}
          <DataTable label="用户列表" rows={rows} loading={list.loading} error={list.error} onRetry={list.reload} selectable selected={sel} onSelect={setSel}
            empty={<Empty title={filtered ? '没有匹配的用户' : '还没有用户'}>{filtered ? <p>调整或清除筛选条件后重试。</p> : <button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}>新建用户</button>}</Empty>}
            cols={[
              { key: 'id', title: 'ID', mobile: false, render: (u) => <span className="num muted">{u.id}</span> },
              { key: 'user', title: '用户', mobile: 'title', render: (u) => <div><div className="kbq-a-name">{u.display_name || u.username}</div><div className="kbq-a-sub mono">{u.username}{u.email ? ` · ${u.email}` : ''}</div></div> },
              { key: 'role', title: '角色', render: (u) => <span className={`badge ${u.role >= ROLE_ADMIN ? 'badge-info' : 'badge-outline'}`}>{roleLabel(u.role)}</span> },
              { key: 'status', title: '状态', render: (u) => { const [l, c] = STATUS[u.status] ?? ['未知', '']; return <span className={`badge ${c}`}>{l}</span> } },
              { key: 'group', title: '分组', render: (u) => u.group || 'default' },
              { key: 'quota', title: '剩余 / 已用', render: (u) => <span className="num">{fmtQuota(u.quota)} / {fmtQuota(u.used_quota)}</span> },
              { key: 'req', title: '请求数', mobile: false, render: (u) => <span className="num">{(u.request_count ?? 0).toLocaleString()}</span> },
              { key: 'sec', title: '安全', mobile: false, render: (u) => [u.has_2fa && '2FA', u.passkey_count > 0 && `Passkey×${u.passkey_count}`, boundList(u).length > 0 && boundList(u).map((b) => b.label).join('/')].filter(Boolean).join(' · ') || '—' },
              { key: 'inv', title: '邀请人', mobile: false, render: (u) => (u.inviter_id ? <span className="num">#{u.inviter_id}</span> : '—') },
              { key: 'time', title: '注册 / 最近登录', mobile: false, render: (u) => <div className="small"><div>{dt(u.created_time)}</div><div className="muted">{dt(u.last_login_time)}</div></div> },
            ]}
            actions={(u) => {
              // 原版：已删除用户不提供任何操作
              if (u.status === -1) return <span className="small muted">已删除</span>
              const p = perms(me, u)
              return <>
                <button className="btn btn-ghost btn-sm" disabled={!p.edit} title={p.why || undefined} onClick={() => setEdit(u)}>编辑</button>
                <RowMenu label={`${u.username} 更多操作`} items={[
                  { label: '调整额度', onClick: () => setQuotaFor(u), disabled: !p.edit },
                  u.status === 2 ? { label: '解封', onClick: () => manage(u, 'enable'), disabled: !p.toggle } : { label: '封禁', onClick: () => manage(u, 'disable'), disabled: !p.toggle },
                  u.role >= ROLE_ADMIN
                    ? { label: '降级为普通用户', onClick: () => manage(u, 'demote'), disabled: !p.demote }
                    : { label: me === ROLE_SUPER_ADMIN ? '提升为管理员' : '提升为管理员（仅超管）', onClick: () => manage(u, 'promote'), disabled: !p.promote },
                  { label: '账号绑定…', onClick: () => setBindFor(u) },
                  { label: '订阅管理…', onClick: () => setSubsFor(u) },
                  'sep',
                  { label: '重置 Passkey', onClick: () => manage(u, 'reset_passkey'), disabled: !p.dangerous },
                  { label: '重置两步验证', onClick: () => manage(u, 'reset_2fa'), disabled: !p.dangerous },
                  'sep',
                  { label: '删除', danger: true, onClick: () => manage(u, 'delete'), disabled: !p.dangerous },
                ]} />
              </>
            }} />
          <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(n) => q.set({ p: n }, false)} onSize={(s) => q.set({ size: s })} />
        </div>
        <p className="small muted">管理员只能管理角色低于自己的用户；只有超级管理员能提升管理员和设置管理员权限；超级管理员不可被封禁、降级、删除或重置安全设置。批量操作只作用于当前页选中的用户。</p>
      </div>
      {edit && <UserDrawer user={edit === 'new' ? null : edit} me={me} groups={groups.data ?? []} demo={demo}
        onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); list.reload() }}
        onAdjustQuota={(u) => { setEdit(null); setQuotaFor(u) }} />}
      {quotaFor && <QuotaDialog user={quotaFor} onClose={closeQuota}
        onSubmit={async (m, v) => { const ok = await run(() => api.adjustQuota(quotaFor.id, m, v), '额度已调整'); if (ok) setQuotaFor(null) }} />}
      {bindFor && <BindingDialog user={bindFor} canUnbind={perms(me, bindFor).dangerous} onClose={closeBind} onChanged={list.reload} />}
      {subsFor && <UserSubsDrawer user={subsFor} onClose={closeSubs} />}
    </>
  )
}

/* ---------------- 新建 / 编辑 ---------------- */
function UserDrawer({ user, me, groups, demo, onClose, onSaved, onAdjustQuota }: {
  user: AdminUser | null; me: number; groups: string[]; demo: boolean
  onClose: () => void; onSaved: () => void; onAdjustQuota: (u: AdminUser) => void
}) {
  const { api } = useAdmin()
  const toast = useToast()
  const isNew = !user
  const [f, setF] = useState({ username: user?.username ?? '', display_name: user?.display_name ?? '', password: '', role: user?.role ?? ROLE_USER, group: user?.group || 'default', remark: user?.remark ?? '' })
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const set = (k: keyof typeof f, v: string | number) => { setF((x) => ({ ...x, [k]: v })); setDirty(true) }
  const close = useEvent(() => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() })
  const groupOpts = Array.from(new Set(['default', ...groups, f.group].filter(Boolean)))
  const toQuota = () => { if (dirty && !window.confirm('有未保存的修改，打开额度调整将放弃这些修改，继续？')) return; onAdjustQuota(user!) }

  /* 管理员权限矩阵：只有超管可编辑，且目标为管理员（原版 canEditAdminPermissions && targetIsAdmin） */
  const targetAdmin = (isNew ? f.role : user!.role) >= ROLE_ADMIN && (isNew ? f.role : user!.role) < ROLE_SUPER_ADMIN
  const wantPerms = me === ROLE_SUPER_ADMIN && targetAdmin
  const [cat, setCat] = useState<PermissionCatalog | null>(null)
  const [catErr, setCatErr] = useState('')
  const loaded = useRef<AdminPermissionMatrix | undefined>(undefined)
  const [perm, setPerm] = useState<AdminPermissionMatrix | null>(null)
  const [permLoading, setPermLoading] = useState(false)
  const loadPerms = useCallback(async () => {
    setCatErr(''); setPermLoading(true)
    try {
      const [c, fresh] = await Promise.all([api.permissionCatalog(), isNew ? Promise.resolve(null) : api.getUser(user!.id)])
      loaded.current = fresh?.admin_permissions
      setCat(c); setPerm(normalizePerms(fresh?.admin_permissions, c))
    } catch (x) { setCatErr(errText(x)) } finally { setPermLoading(false) }
  }, [api, isNew, user])
  useEffect(() => { if (wantPerms && !cat && !permLoading && !catErr) void loadPerms() }, [wantPerms, cat, permLoading, catErr, loadPerms])

  const submit = async () => {
    const er: Record<string, string> = {}
    const un = f.username.trim()
    if (isNew) {
      if (!un) er.username = '请输入用户名'
      else if (un.length > 20) er.username = '用户名最长 20 个字符'
    }
    if (f.display_name.length > 20) er.display_name = '显示名最长 20 个字符'
    if (isNew || f.password) { if (f.password.length < 8 || f.password.length > 128) er.password = '密码长度需为 8–128 个字符' }
    if (isNew && f.role >= me && me !== ROLE_SUPER_ADMIN) er.role = '不能创建角色不低于自己的用户'
    if (f.remark.length > 255) er.remark = '备注最长 255 个字符'
    setE(er); if (Object.keys(er).length) return
    // 新建管理员：提交完整矩阵；编辑：仅在与加载值不同时提交（原版行为）
    let admin_permissions: AdminPermissionMatrix | undefined
    if (wantPerms && cat && perm) {
      admin_permissions = isNew || !samePerms(perm, normalizePerms(loaded.current, cat)) ? perm : undefined
    }
    setBusy(true)
    try {
      await api.saveUser({
        id: user?.id, username: isNew ? un : user!.username, display_name: f.display_name.trim() || (isNew ? un : user!.username),
        password: f.password, role: isNew ? f.role : user!.role, group: isNew ? '' : f.group, remark: isNew ? '' : f.remark.trim(),
        admin_permissions,
      })
      toast((isNew ? '用户已创建' : '用户已更新') + (demo ? DEMO_TAG : ''))
      setDirty(false); onSaved()
    } catch (x) {
      if (!isCancel(x)) toast(errText(x), 'err')
    } finally { setBusy(false) }
  }

  const permChanged = !!(cat && perm && !isNew && !samePerms(perm, normalizePerms(loaded.current, cat)))
  return (
    <Drawer open onClose={close} title={isNew ? '新建用户' : `编辑用户 · ${user!.username}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>}>
      <form className="stack" onSubmit={(x) => { x.preventDefault(); submit() }} noValidate>
        <Field label="用户名" htmlFor="u-name" required={isNew} error={e.username} hint={isNew ? '最长 20 个字符，创建后不可修改。' : '用户名不可修改。'}>
          <input id="u-name" className="input" value={f.username} disabled={!isNew} autoComplete="off" onChange={(x) => set('username', x.target.value)} aria-invalid={!!e.username} data-autofocus />
        </Field>
        {isNew && <Field label="角色" htmlFor="u-role" error={e.role} hint={me === ROLE_SUPER_ADMIN ? '不能直接创建超级管理员；创建管理员需要身份验证。' : '管理员只能创建普通用户。'}>
          <select id="u-role" className="select" value={f.role} onChange={(x) => set('role', Number(x.target.value))}>
            <option value={ROLE_USER}>普通用户</option>
            <option value={ROLE_ADMIN} disabled={me !== ROLE_SUPER_ADMIN}>管理员{me !== ROLE_SUPER_ADMIN ? '（仅超管可创建）' : ''}</option>
          </select>
        </Field>}
        <Field label="显示名" htmlFor="u-dn" error={e.display_name} hint="留空则使用用户名。">
          <input id="u-dn" className="input" value={f.display_name} onChange={(x) => set('display_name', x.target.value)} aria-invalid={!!e.display_name} />
        </Field>
        <Field label="密码" htmlFor="u-pw" required={isNew} error={e.password} hint={isNew ? '8–128 个字符。' : '留空表示不修改；修改密码需要身份验证。'}>
          <input id="u-pw" className="input" type="password" autoComplete="new-password" value={f.password} placeholder={isNew ? '' : '留空不修改'} onChange={(x) => set('password', x.target.value)} aria-invalid={!!e.password} />
        </Field>
        {!isNew && <div className="kbq-a-section stack">
          <h3>分组与额度</h3>
          <Field label="分组" htmlFor="u-group" hint="决定可用模型与计费倍率。">
            <select id="u-group" className="select" value={f.group} onChange={(x) => set('group', x.target.value)}>
              {groupOpts.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </Field>
          <div className="field">
            <span className="label">剩余额度</span>
            <div className="row-wrap">
              <span className="num" style={{ fontWeight: 500 }}>{fmtQuota(user!.quota)}</span>
              <span className="muted small num">{user!.quota.toLocaleString()} quota · 已用 {fmtQuota(user!.used_quota)}</span>
              <span className="spacer" />
              <button type="button" className="btn btn-sm" onClick={toQuota}><Icon name="edit" />调整额度</button>
            </div>
            <div className="hint">额度通过独立的原子调整操作修改，不随本表单保存。</div>
          </div>
          <Field label="备注" htmlFor="u-remark" error={e.remark} hint="仅管理员可见。">
            <textarea id="u-remark" className="textarea" rows={3} value={f.remark} onChange={(x) => set('remark', x.target.value)} aria-invalid={!!e.remark} />
          </Field>
        </div>}
        {wantPerms && <div className="kbq-a-section stack-sm" role="group" aria-labelledby="u-perm-h">
          <h3 id="u-perm-h">管理员权限</h3>
          <p className="small muted" style={{ margin: 0 }}>可为该管理员单独覆盖默认的管理员权限。{isNew ? '' : '修改后保存需要身份验证；未改动则不提交。'}</p>
          {catErr ? <ErrorState message={`无法加载权限目录：${catErr}。不加载目录时不会提交权限，原有权限保持不变。`} onRetry={() => void loadPerms()} />
            : !cat || !perm ? <Loading rows={2} />
            : !cat.resources.length ? <p className="small muted">后端未声明可配置的管理员权限。</p>
            : <PermissionMatrix catalog={cat} value={perm} idPrefix="u-perm" onChange={(v) => { setPerm(v); setDirty(true) }} />}
          {permChanged && <p className="small kbq-a-warn" role="status" aria-live="polite">权限有改动，保存时将提交新的权限矩阵。</p>}
        </div>}
        {!wantPerms && !isNew && user!.role >= ROLE_ADMIN && user!.role < ROLE_SUPER_ADMIN && <p className="small muted">管理员权限只有超级管理员可以查看和修改。</p>}
        {!isNew && <div className="kbq-a-section stack-sm">
          <h3>绑定信息</h3>
          <p className="xs muted" style={{ margin: 0 }}>由用户在「安全设置」中管理，这里只读；解绑请使用列表中的「账号绑定…」。</p>
          <dl className="kv-list">
            {BINDING_FIELDS.map((b) => <span key={b.type} style={{ display: 'contents' }}><dt>{b.label}</dt><dd className="mono">{String(user![b.field] ?? '') || '—'}</dd></span>)}
            <dt>邀请码</dt><dd className="mono">{user!.aff_code || '—'}</dd>
            <dt>注册时间</dt><dd>{dt(user!.created_time)}</dd>
          </dl>
        </div>}
        {isNew && <p className="small muted">分组、额度与备注可在创建后通过「编辑」调整。</p>}
      </form>
    </Drawer>
  )
}

/* ---------------- 调整额度 ---------------- */
type QMode = QuotaAdjustMode
function QuotaDialog({ user, onClose, onSubmit }: { user: AdminUser; onClose: () => void; onSubmit: (m: QMode, quota: number) => Promise<void> }) {
  const [m, setM] = useState<QMode>('add')
  const [amt, setAmt] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const usd = Number.parseFloat(amt)
  const valid = amt.trim() !== '' && Number.isFinite(usd)
  const delta = valid ? Math.round(Math.abs(usd) * QUOTA_PER_UNIT) : 0
  const after = m === 'add' ? user.quota + delta : m === 'subtract' ? user.quota - delta : valid ? Math.round(usd * QUOTA_PER_UNIT) : user.quota
  const submit = async () => {
    if (!valid) { setErr('请输入金额'); return }
    if (m !== 'override' && delta <= 0) { setErr('金额必须大于 0'); return }
    setErr(''); setBusy(true)
    try { await onSubmit(m, m === 'override' ? after : delta) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title={`调整额度 · ${user.username}`}
      footer={<><button className="btn" onClick={onClose}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '处理中…' : '确认调整'}</button></>}>
      <div className="stack">
        <Seg label="调整方式" value={m} onChange={(v) => { setM(v); setAmt(''); setErr('') }} options={[{ value: 'add', label: '增加' }, { value: 'subtract', label: '扣减' }, { value: 'override', label: '设定为' }]} />
        <Field label="金额（USD）" htmlFor="q-amt" error={err} hint={`${QUOTA_PER_UNIT.toLocaleString()} quota = $1。${m === 'override' ? '直接覆盖为该金额。' : ''}`}>
          <input id="q-amt" className="input" type="number" step="0.01" min={m === 'override' ? undefined : 0} value={amt} inputMode="decimal"
            onChange={(x) => setAmt(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') submit() }} aria-invalid={!!err} data-autofocus />
        </Field>
        <dl className="kbq-a-preview" aria-live="polite">
          <dt>当前</dt><dd>{fmtQuota(user.quota)}（{user.quota.toLocaleString()}）</dd>
          {m !== 'override' && <><dt>{m === 'add' ? '增加' : '扣减'}</dt><dd>{m === 'add' ? '+' : '−'}{fmtQuota(delta)}（{delta.toLocaleString()}）</dd></>}
          <dt>调整后</dt><dd className={after < 0 ? 'danger-text' : ''}>{fmtQuota(after)}（{after.toLocaleString()}）</dd>
        </dl>
        {after < 0 && <div className="alert alert-warn">调整后额度为负，用户在补足前将无法调用。</div>}
      </div>
    </Dialog>
  )
}
