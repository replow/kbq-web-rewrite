/**
 * /oauth/plugin/:key/callback 的页面级权限说明。
 * 原版 rc.52 路由 `_authenticated/oauth/plugin/$key/callback.tsx` 只要求登录（无角色守卫）；
 * 后端 POST /api/channel/plugin_login/callback 属于渠道管理（AdminAuth），普通用户提交必然被拒绝。
 * 因此：路由层只要求登录；这里对 role < 10 的账号给出诚实的权限提示，并且不把授权回调参数（含授权码）发给后端。
 */
import { Link, useParams } from 'react-router'
import { useTitle } from '../../../hooks'
import { PluginCallback } from '../../../pages/auth/OAuthCallback'
import { useAdmin } from '../context'
import { ROLE_ADMIN } from '../types'

export default function PluginCallbackGate() {
  const { role } = useAdmin()
  if (role >= ROLE_ADMIN) return <PluginCallback />
  return <NoPermission />
}

function NoPermission() {
  const { key = '' } = useParams()
  useTitle('插件授权回调')
  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: 'var(--fs-xl)' }}>插件授权：{key}</h1>
      <div className="alert alert-warn" role="alert">
        <div>
          <strong>当前账号无权完成插件登录</strong>
          <div className="small">渠道插件登录属于渠道管理，需要管理员账号。本页没有把授权结果发送到服务器，渠道凭据未改变。请切换到发起登录的管理员账号，回到渠道页重新发起插件登录。</div>
        </div>
      </div>
      <Link className="btn" to="/dashboard/overview" style={{ alignSelf: 'flex-start' }}>返回控制台</Link>
    </div>
  )
}
