import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Brand, ThemeToggle } from '../../layouts/Layouts'

export function AuthShell({ title, lead, children, foot }: { title: string; lead?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="auth-wrap">
      <a href="#main" className="skip-link">跳到正文</a>
      <header className="pub-header"><div className="inner"><Brand /><span className="spacer" /><ThemeToggle /></div></header>
      <main className="auth-main" id="main">
        <div className="auth-card">
          <h1>{title}</h1>
          {lead && <p className="lead">{lead}</p>}
          {children}
          {foot && <div className="small muted" style={{ marginTop: 24 }}>{foot}</div>}
        </div>
      </main>
      <footer className="pub-footer"><div className="inner"><Link to="/user-agreement">用户协议</Link><Link to="/privacy-policy">隐私政策</Link></div></footer>
    </div>
  )
}
