import { Link, useNavigate, useParams } from 'react-router'
import { useTitle } from '../../hooks'
import { useSession } from '../../lib/session'

const TEXT: Record<number, { t: string; d: string }> = {
  401: { t: '需要登录', d: '你的登录状态已失效或尚未登录。' },
  403: { t: '没有访问权限', d: '当前账号的角色无法访问该页面。如需开通，请联系站点管理员。' },
  404: { t: '页面不存在', d: '链接可能已失效，或页面已被移动。' },
  500: { t: '服务器出错了', d: '请求处理时发生内部错误，请稍后重试。' },
  503: { t: '系统维护中', d: '服务正在维护，请稍后再访问。' },
}

export default function ErrorPage({ code }: { code: number }) {
  const t = TEXT[code] ?? TEXT[404]
  useTitle(t.t)
  const nav = useNavigate()
  const { user } = useSession()
  return (
    <main className="error-page" id="main">
      <div className="code-num" aria-hidden>{code}</div>
      <h1 style={{ fontSize: 'var(--fs-2xl)' }}>{t.t}</h1>
      <p className="text-2">{t.d}</p>
      <div className="row-wrap" style={{ marginTop: 8 }}>
        {code === 401 ? <Link className="btn btn-primary" to="/sign-in">去登录</Link>
          : code === 500 ? <button className="btn btn-primary" onClick={() => location.reload()}>重试</button>
          : <Link className="btn btn-primary" to={user ? '/dashboard/overview' : '/'}>{user ? '回到控制台' : '回到首页'}</Link>}
        <button className="btn" onClick={() => nav(-1)}>返回上一页</button>
      </div>
    </main>
  )
}

const MAP: Record<string, number> = { unauthorized: 401, forbidden: 403, 'not-found': 404, 'internal-server-error': 500, 'maintenance-error': 503 }
/** /errors/:error — same messages rendered inside the console shell. Unknown → not-found. */
export function ConsoleErrorPage() {
  const { error = '' } = useParams()
  return <ErrorPage code={MAP[error] ?? 404} />
}
