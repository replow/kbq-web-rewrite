// Integration wrapper: mounts the Opus-Settings module (modules/settings) inside
// the console shell. Core owns routing/guards (router.tsx requires role===100);
// the module gets core mode, role, navigation and the core request layer.
import { useLocation, useNavigate } from 'react-router'
import { useMemo } from 'react'
import { api, type Method } from '../../lib/api'
import { getMode } from '../../lib/mode'
import { useSession } from '../../lib/session'
import { useTitle } from '../../hooks'
import { SettingsShell } from '../../modules/settings/SettingsShell'
import { configureSettingsModule } from '../../modules/settings/context'
import { resolveSettingsPath, findSection } from '../../modules/settings/registry'

// Core api(): GET/DELETE payload -> query string; others -> JSON body.
// The settings module only ever sends bodies with PUT/POST, so this maps 1:1.
configureSettingsModule({
  transport: (method, path, body) => api(method as Method, path, body as Record<string, unknown> | undefined) as any,
})

export default function Settings() {
  const loc = useLocation()
  const nav = useNavigate()
  const { user } = useSession()
  const r = resolveSettingsPath(loc.pathname)
  useTitle(`系统设置 · ${findSection(r.group, r.section)?.title ?? ''}`)
  const navigate = useMemo(() => (to: string) => nav(to, { replace: to === r.canonical && r.redirected }), [nav, r.canonical, r.redirected])
  return (
    <SettingsShell
      pathname={loc.pathname}
      mode={getMode() === 'demo' ? 'demo' : 'live'}
      role={user?.role ?? null}
      navigate={navigate}
    />
  )
}
