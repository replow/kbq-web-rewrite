import { Navigate, useLocation, useParams, type RouteObject } from 'react-router'
import type { ReactNode } from 'react'
import { useSession } from '../lib/session'
import { ROLE } from '../lib/roles'
import { ConsoleLayout, PublicLayout } from '../layouts/Layouts'
import { LEGACY_SETTING_TABS } from './manifest'
import { SETTINGS_GROUPS } from './nav'

import Home from '../pages/public/Home'
import Legal from '../pages/public/Legal'
import Pricing from '../pages/public/Pricing'
import PricingDetail from '../pages/public/PricingDetail'
import Rankings from '../pages/public/Rankings'
import MonitorPage from '../pages/public/Monitor'
import Setup from '../pages/public/Setup'
import SignIn from '../pages/auth/SignIn'
import SignUp from '../pages/auth/SignUp'
import ForgotPassword from '../pages/auth/ForgotPassword'
import ResetConfirm from '../pages/auth/ResetConfirm'
import Otp from '../pages/auth/Otp'
import { OAuthProviderCallback, WechatOAuth } from '../pages/auth/OAuthCallback'
import ErrorPage, { ConsoleErrorPage } from '../pages/errors/ErrorPage'
import Dashboard from '../pages/console/Dashboard'
import Keys from '../pages/console/Keys'
import UsageLogs from '../pages/console/UsageLogs'
import AuditLogs from '../pages/console/AuditLogs'
import Wallet from '../pages/console/Wallet'
import Profile from '../pages/console/Profile'
import Security from '../pages/console/Security'
import Playground from '../pages/console/Playground'
import { ChatPreset, Chat2Link } from '../pages/console/ChatPreset'
import Channels from '../modules/admin/pages/Channels'
import Models from '../modules/admin/pages/Models'
import Users from '../modules/admin/pages/Users'
import Redemptions from '../modules/admin/pages/Redemptions'
import Subscriptions from '../modules/admin/pages/Subscriptions'
import SystemInfo from '../modules/admin/pages/SystemInfo'
import TaskPlugins from '../modules/admin/pages/TaskPlugins'
import RequestProcessing from '../modules/admin/pages/RequestProcessing'
import PluginCallbackGate from '../modules/admin/pages/PluginCallbackGate'
import Settings from '../pages/settings/Settings'

/* ---------------- guards ---------------- */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useSession()
  const loc = useLocation()
  if (!user) return <Navigate to={`/sign-in?redirect=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}
/** role >= min, or role === exact. Failing renders the 403 page in place (URL kept for clarity, matches 原站 redirect('/403') semantics via Navigate). */
function RequireRole({ min, exact, children }: { min?: number; exact?: number; children: ReactNode }) {
  const { user } = useSession()
  const role = user?.role ?? 0
  if ((exact !== undefined && role !== exact) || (min !== undefined && role < min)) return <Navigate to="/403" replace />
  return <>{children}</>
}
function GuestOnly({ children }: { children: ReactNode }) {
  const { user } = useSession()
  if (user) return <Navigate to="/dashboard/overview" replace />
  return <>{children}</>
}
/** /pricing & /rankings follow /api/status toggles (enabled / require auth). */
function StatusGate({ flag, authFlag, children }: { flag: string; authFlag?: string; children: ReactNode }) {
  const { status, user } = useSession()
  const loc = useLocation()
  if (status[flag] === false) return <Navigate to="/" replace />
  if (authFlag && status[authFlag] && !user) return <Navigate to={`/sign-in?redirect=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}

/* ---------------- section validators (unknown -> default) ---------------- */
function Section({ allowed, base, def, children }: { allowed: string[]; base: string; def: string; children: ReactNode }) {
  const { section } = useParams()
  const loc = useLocation()
  if (!section || !allowed.includes(section)) return <Navigate to={`${base}/${def}${loc.search}`} replace />
  return <>{children}</>
}
function SettingsRoute() {
  const { group, section } = useParams()
  const g = SETTINGS_GROUPS.find((x) => x.id === group)
  if (!g) return <Navigate to="/system-settings/site/system-info" replace />
  if (!section || !g.sections.some((s) => s.id === section)) return <Navigate to={`/system-settings/${g.id}/${g.sections[0].id}`} replace />
  return <Settings key={`${g.id}/${section}`} />
}
function UsageSection() {
  const { section } = useParams()
  const loc = useLocation()
  if (!['common', 'drawing', 'task'].includes(section ?? '')) return <Navigate to="/usage-logs/common" replace />
  // ?type only applies to common
  const sp = new URLSearchParams(loc.search)
  if (section !== 'common' && sp.has('type')) { sp.delete('type'); return <Navigate to={`/usage-logs/${section}${sp.toString() ? '?' + sp : ''}`} replace /> }
  return <UsageLogs key={section} />
}

/* ---------------- legacy (lib/legacy-route.ts) ---------------- */
const LEGACY: Record<string, string> = {
  '/login': '/sign-in', '/forbidden': '/403', '/console': '/dashboard/overview', '/console/models': '/models/metadata', '/console/deployment': '/models/deployments',
  '/console/subscription': '/subscriptions', '/console/channel': '/channels', '/console/token': '/keys', '/console/playground': '/playground',
  '/console/redemption': '/redemption-codes', '/console/user': '/users', '/console/personal': '/profile', '/console/log': '/usage-logs/common',
  '/console/midjourney': '/usage-logs/drawing', '/console/task': '/usage-logs/task', '/console/topup': '/wallet', '/console/chat': '/dashboard/overview',
}
/** 原站 resolveLegacyRoute: every query param (including ?tab=) and the hash are carried over;
 *  unknown /console/* paths fall back to /dashboard (→ /dashboard/overview). */
function Legacy() {
  const loc = useLocation()
  const pathname = loc.pathname === '/' ? '/' : loc.pathname.replace(/\/+$/, '')
  const keep = loc.search + loc.hash
  let target: string | undefined
  if (pathname === '/console/setting') target = LEGACY_SETTING_TABS[new URLSearchParams(loc.search).get('tab') ?? ''] ?? '/system-settings/site/system-info'
  else if (pathname.startsWith('/console/chat/')) { const id = pathname.slice('/console/chat/'.length); target = id ? `/chat/${id}` : '/dashboard/overview' }
  else target = LEGACY[pathname] ?? (pathname.startsWith('/console/') ? '/dashboard/overview' : undefined)
  if (target) return <Navigate to={target + keep} replace />
  return <ErrorPage code={404} />
}

const pub = (el: ReactNode) => <PublicLayout>{el}</PublicLayout>
const R = (min?: number, exact?: number) => (el: ReactNode) => <RequireRole min={min} exact={exact}>{el}</RequireRole>
const admin = R(ROLE.ADMIN)
const root = R(undefined, ROLE.ROOT)

export const routes: RouteObject[] = [
  { path: '/', element: pub(<Home />) },
  { path: '/about', element: pub(<Legal kind="about" />) },
  { path: '/privacy-policy', element: pub(<Legal kind="privacy-policy" />) },
  { path: '/user-agreement', element: pub(<Legal kind="user-agreement" />) },
  { path: '/pricing', element: <StatusGate flag="pricing_enabled" authFlag="pricing_require_auth">{pub(<Pricing />)}</StatusGate> },
  { path: '/pricing/:modelId', element: <StatusGate flag="pricing_enabled" authFlag="pricing_require_auth">{pub(<PricingDetail />)}</StatusGate> },
  { path: '/rankings', element: <StatusGate flag="rankings_enabled" authFlag="rankings_require_auth">{pub(<Rankings />)}</StatusGate> },
  // KBQ addition (not an rc.52 route): public service status from GET /api/uptime/status
  { path: '/monitor', element: pub(<MonitorPage />) },
  { path: '/setup', element: <Setup /> },
  { path: '/oauth/:provider', element: <OAuthProviderCallback /> },
  { path: '/sign-in', element: <GuestOnly><SignIn /></GuestOnly> },
  { path: '/sign-up', element: <GuestOnly><SignUp /></GuestOnly> },
  { path: '/register', element: <RegisterRedirect /> },
  { path: '/forgot-password', element: <GuestOnly><ForgotPassword /></GuestOnly> },
  { path: '/reset', element: <ResetConfirm /> },
  { path: '/user/reset', element: <ResetConfirm /> },
  { path: '/otp', element: <Otp /> },
  { path: '/oauth', element: <WechatOAuth /> },
  ...[401, 403, 404, 500, 503].map((c) => ({ path: `/${c}`, element: <ErrorPage code={c} /> })),
  {
    element: <RequireAuth><ConsoleLayout /></RequireAuth>,
    children: [
      { path: '/dashboard', element: <Navigate to="/dashboard/overview" replace /> },
      { path: '/dashboard/users', element: admin(<Dashboard section="users" />) },
      { path: '/dashboard/:section', element: <Section allowed={['overview', 'models', 'flow', 'users']} base="/dashboard" def="overview"><DashboardBySection /></Section> },
      { path: '/keys', element: <Keys /> },
      { path: '/usage-logs', element: <Navigate to="/usage-logs/common" replace /> },
      { path: '/usage-logs/audit', element: <AuditLogs /> },
      { path: '/usage-logs/:section', element: <UsageSection /> },
      { path: '/wallet', element: <Wallet /> },
      { path: '/profile', element: <Profile /> },
      { path: '/security', element: <Security /> },
      { path: '/playground', element: <Playground /> },
      { path: '/chat/:chatId', element: <ChatPreset /> },
      { path: '/chat2link', element: <Chat2Link /> },
      { path: '/errors/:error', element: <ConsoleErrorPage /> },
      // 原版 _authenticated/oauth/plugin/$key/callback.tsx 只要求登录；非管理员由页面给出权限提示且不提交回调
      { path: '/oauth/plugin/:key/callback', element: <PluginCallbackGate /> },
      { path: '/channels', element: admin(<Channels />) },
      { path: '/models', element: admin(<Navigate to="/models/metadata" replace />) },
      { path: '/models/:section', element: admin(<Section allowed={['metadata', 'vendors', 'deployments']} base="/models" def="metadata"><Models /></Section>) },
      { path: '/users', element: admin(<Users />) },
      { path: '/redemption-codes', element: admin(<Redemptions />) },
      { path: '/subscriptions', element: admin(<Subscriptions />) },
      { path: '/system-info', element: root(<SystemInfo />) },
      { path: '/task-plugins', element: root(<TaskPlugins />) },
      { path: '/request-processing', element: root(<RequestProcessing />) },
      { path: '/system-settings', element: root(<Navigate to="/system-settings/site/system-info" replace />) },
      { path: '/system-settings/:group', element: root(<SettingsRoute />) },
      { path: '/system-settings/:group/:section', element: root(<SettingsRoute />) },
    ],
  },
  { path: '/console/*', element: <Legacy /> },
  { path: '/console', element: <Legacy /> },
  { path: '/login', element: <Legacy /> },
  { path: '/forbidden', element: <Legacy /> },
  { path: '*', element: <ErrorPage code={404} /> },
]

function DashboardBySection() {
  const { section } = useParams()
  const { user } = useSession()
  if (section === 'users' && (user?.role ?? 0) < ROLE.ADMIN) return <Navigate to="/403" replace />
  return <Dashboard key={section} section={section as any} />
}
function RegisterRedirect() {
  const loc = useLocation()
  return <Navigate to={`/sign-up${loc.search}`} replace />
}
