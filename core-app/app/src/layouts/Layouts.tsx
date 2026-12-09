import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Icon } from '../components/Icon'
import { Drawer, useToast } from '../components/ui'
import { useSession, logout } from '../lib/session'
import { useTheme, type ThemePref } from '../lib/theme'
import { NAV, canSee } from '../routes/nav'

export function Brand({ compact }: { compact?: boolean }) {
  const { status } = useSession()
  return (
    <Link to="/" className="brand" aria-label="空悲切 首页">
      <img src={status.logo || '/logo.png'} alt="" width={26} height={26} />
      <span>{status.system_name || '空悲切'}</span>{!compact && <span className="sub">KBQ API</span>}
    </Link>
  )
}

export function ThemeToggle() {
  const { pref, setTheme } = useTheme()
  const order: ThemePref[] = ['system', 'light', 'dark']
  const next = order[(order.indexOf(pref) + 1) % 3]
  const label = pref === 'system' ? '跟随系统' : pref === 'light' ? '浅色' : '深色'
  return (
    <button className="btn btn-ghost btn-icon" onClick={() => setTheme(next)} aria-label={`主题：${label}，点击切换`} title={`主题：${label}`}>
      <Icon name={pref === 'system' ? 'monitor' : pref === 'light' ? 'sun' : 'moon'} />
    </button>
  )
}

/* ---------------- public ---------------- */
const PUB_LINKS = [{ to: '/pricing', label: '模型广场' }, { to: '/monitor', label: '模型监控' }]

/** Avatar + dropdown shared by the public header and the console topbar: name/UID, email, then account links and sign-out. */
function AccountMenu({ afterLogout = '/' }: { afterLogout?: string }) {
  const { user } = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // focus first item on open; Esc closes and returns focus to the trigger
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])
        const i = items.indexOf(document.activeElement as HTMLElement)
        const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]
        if (n) { e.preventDefault(); n.focus() }
      }
    }
    const c = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.account-menu')) setOpen(false) }
    document.addEventListener('keydown', k); document.addEventListener('mousedown', c)
    return () => { document.removeEventListener('keydown', k); document.removeEventListener('mousedown', c) }
  }, [open])
  if (!user) return null
  const name = user.display_name || user.username
  const close = () => setOpen(false)
  return (
    <div className="account-menu" style={{ position: 'relative' }}>
      <button ref={btnRef} className="btn btn-ghost" style={{ padding: '0 4px' }} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label={`账户菜单：${name}`}>
        <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
      </button>
      {open && <div ref={menuRef} className="menu account-menu-pop" role="menu" aria-label="账户">
        <div className="account-menu-id">
          <div className="row" style={{ gap: 8, minWidth: 0 }}><strong className="ellipsis">{name}</strong><span className="badge badge-outline">UID {user.id}</span></div>
          <div className="xs muted ellipsis">{user.email || '未绑定邮箱'}</div>
        </div>
        <div className="sep" />
        <Link role="menuitem" to="/profile" onClick={close}><Icon name="user" />个人中心</Link>
        <Link role="menuitem" to="/security" onClick={close}><Icon name="shield" />账户设置</Link>
        <Link role="menuitem" to="/wallet" onClick={close}><Icon name="wallet" />钱包与充值</Link>
        <div className="sep" />
        <button role="menuitem" className="danger" disabled={signingOut} onClick={async () => {
          setSigningOut(true)
          const r = await logout()
          setSigningOut(false)
          if (r.success) { close(); nav(afterLogout, { replace: true }) } else toast(`退出登录失败：${r.message || '服务器返回失败'}`, 'err')
        }}><Icon name="logout" />{signingOut ? '正在退出…' : '退出登录'}</button>
      </div>}
    </div>
  )
}

export function PublicLayout({ children }: { children?: ReactNode }) {
  const { user, status } = useSession()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  const links = PUB_LINKS.filter((l) => (l.to !== '/pricing' || status.pricing_enabled !== false))
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main" className="skip-link">跳到正文</a>
      <header className="pub-header">
        <div className="inner">
          <Brand compact />
          <span className="spacer" />
          <nav className="pub-nav" aria-label="主导航">
            {links.map((l) => <NavLink key={l.to} to={l.to} className={({ isActive }) => (isActive ? 'active' : '')}>{l.label}</NavLink>)}
            {user && <NavLink to="/dashboard/overview" className={({ isActive }) => (isActive ? 'active' : '')}>控制台</NavLink>}
          </nav>
          <ThemeToggle />
          {user ? <AccountMenu />
            : <><Link className="btn btn-ghost btn-sm" to="/sign-in">登录</Link><Link className="btn btn-primary btn-sm hide-mobile" to="/sign-up">注册</Link></>}
          <button className="btn btn-ghost btn-icon only-mobile" onClick={() => setOpen(true)} aria-label="打开导航" aria-expanded={open}><Icon name="menu" /></button>
        </div>
      </header>
      <Drawer open={open} onClose={() => setOpen(false)} side="right" title="导航">
        <nav className="stack-sm" aria-label="移动导航">
          {links.map((l) => <NavLink key={l.to} to={l.to} end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>{l.label}</NavLink>)}
          <hr />
          {user ? <Link className="nav-item" to="/dashboard/overview">控制台</Link> : <><Link className="nav-item" to="/sign-in">登录</Link><Link className="nav-item" to="/sign-up">注册</Link></>}
        </nav>
      </Drawer>
      <main id="main" className="pub-main" style={{ flex: 1, width: '100%' }}>{children ?? <Outlet />}</main>
      <footer className="pub-footer">
        <div className="inner">
          <span>© {new Date().getFullYear()} {status.system_name || '空悲切'} · KBQ API</span>
          <span className="spacer" />
          {status.rankings_enabled !== false && <Link to="/rankings">模型排行</Link>}
          <Link to="/user-agreement">用户协议</Link><Link to="/privacy-policy">隐私政策</Link><Link to="/about">关于</Link>
        </div>
      </footer>
    </div>
  )
}

/* ---------------- console ---------------- */
function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useSession()
  const loc = useLocation()
  const role = user?.role ?? 0
  const isActive = (to: string, match?: string[]) => loc.pathname === to || (match ?? []).some((m) => loc.pathname.startsWith(m))
  return (
    <div className="sidebar">
      <div className="sidebar-head"><Brand compact /></div>
      <nav className="sidebar-nav" aria-label="控制台导航">
        {NAV.map((g) => {
          const items = g.items.filter((i) => canSee(i, role))
          if (!items.length) return null
          return (
            <div className="nav-group" key={g.id}>
              <div className="nav-group-title">{g.title}</div>
              {items.map((i) => (
                <Link key={i.to} to={i.to} onClick={onNavigate} className={`nav-item${isActive(i.to, i.match) ? ' active' : ''}`} aria-current={isActive(i.to, i.match) ? 'page' : undefined}>
                  <Icon name={i.icon} />{i.title}{i.exactRole === 100 && <span className="tag">超管</span>}
                </Link>
              ))}
            </div>
          )
        })}
      </nav>
      <div className="sidebar-foot">
        <Link to="/pricing" className="nav-item" onClick={onNavigate}><Icon name="globe" />模型定价</Link>
      </div>
    </div>
  )
}

export function ConsoleLayout() {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  return (
    <div className="shell">
      <a href="#main" className="skip-link">跳到正文</a>
      <SidebarBody />
      <div className="main-col">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon only-mobile" style={{ display: undefined }} onClick={() => setOpen(true)} aria-label="打开导航" aria-expanded={open}><Icon name="menu" /></button>
          <span className="only-mobile"><Brand compact /></span>
          <span className="spacer" />
          <ThemeToggle />
          <AccountMenu afterLogout="/sign-in" />
        </header>
        <main id="main" className="page"><Outlet /></main>
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} side="left"><SidebarBody onNavigate={() => setOpen(false)} /></Drawer>
    </div>
  )
}
