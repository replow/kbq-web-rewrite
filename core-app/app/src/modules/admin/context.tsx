/**
 * Opus-Admin 运行上下文（与 Core 集成）。
 *
 * - 角色：来自 Core `useSession().user.role`。权限守卫只在路由层（routes/router.tsx `RequireRole`）完成；
 *   本模块页面内没有角色拦截，也不渲染 403，`role` 仅用于按钮可用性（如用户页提权/降级）。
 * - 模式：Core `getMode()`：'demo' → 本模块 demoData.ts 内存仓库（零网络）；'api' → api.ts live 适配器，
 *   请求经 Core `api()`（Bearer、401 全局单飞刷新后重放一次、同源）。
 * - 安全验证（X-Security-Proof）：ProofFn 默认取 Core `useSecureVerification().requestProof`
 *   （GET /api/verify/methods → POST /api/verify）。live 下 proof 经 `X-Security-Proof` 头 + singleUseAuthorization 发送；
 *   demo 下同样弹出验证对话框，由演示处理器（lib/demo）应答，随后才调用演示仓库。用户取消时操作不执行。
 * - <AdminProvider> 可选：集成方可注入自定义 http / requestProof / role（测试用）。
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '../../lib/session'
import { getMode } from '../../lib/mode'
import { api as coreApi, type Method } from '../../lib/api'
import { useSecureVerification } from '../../components/SecureVerification'
import type { AdminMode } from './types'
import { getDemoApi } from './demoData'
import { createLiveApi, type AdminApi, type HttpFn, type ProofFn } from './api'

export interface AdminContextValue {
  role: number
  mode: AdminMode
  api: AdminApi
  navigate: (to: string) => void
}

interface Overrides { role?: number; http?: HttpFn; requestProof?: ProofFn }
const OverrideCtx = createContext<Overrides | null>(null)

export function AdminProvider({ children, ...o }: Overrides & { children: ReactNode }) {
  return <OverrideCtx.Provider value={o}>{children}</OverrideCtx.Provider>
}

function qs(params?: Record<string, unknown>) {
  if (!params) return ''
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v))
  const s = u.toString()
  return s ? `?${s}` : ''
}

/** 把 Core api() 适配成本模块 HttpFn：透传自定义头（X-Security-Proof）与 singleUseAuthorization。 */
export const coreHttp: HttpFn = async (method, url, opts) => {
  const m = method as Method
  const o = { headers: opts?.headers, singleUseAuthorization: opts?.singleUseAuthorization }
  // DELETE with an explicit body (e.g. Ollama delete) is sent as JSON; otherwise DELETE params go to the query string
  if (m === 'DELETE' && opts?.body !== undefined) return coreApi(m, url + qs(opts?.params), opts.body, { ...o, deleteBody: true })
  if (m === 'GET' || m === 'DELETE') return coreApi(m, url, opts?.params ?? {}, o)
  return coreApi(m, url + qs(opts?.params), opts?.body ?? {}, o)
}

/**
 * demo：与 live 相同的 scope/context 先走验证对话框（演示处理器应答），通过后才调用演示仓库。
 * scope 与 api.ts createLiveApi 中 withProof 的调用保持一致。
 */
function withDemoProof(base: AdminApi, proof: ProofFn): AdminApi {
  return {
    ...base,
    saveUser: async (d) => {
      if (d.id && d.password) await proof('admin.user.update', { user_id: d.id })
      else if (!d.id && (d.role || 1) >= 10) await proof('admin.user.create', { role: d.role })
      return base.saveUser(d)
    },
    manageUser: async (id, action) => {
      if (action === 'delete') await proof('admin.user.delete', { user_id: id })
      else if (action === 'reset_2fa') await proof('admin.user.2fa.disable', { user_id: id })
      else if (action === 'reset_passkey') await proof('admin.user.passkey.reset', { user_id: id })
      else await proof('admin.user.manage', { user_id: id, action })
      return base.manageUser(id, action)
    },
    clearUserBinding: async (id, type) => {
      await proof('admin.user.binding.clear', { user_id: id, binding_type: type })
      return base.clearUserBinding(id, type)
    },
    // gap-channels：渠道密钥查看（原版 scope channel.key.read）；演示仓库不存密钥，验证后诚实拒绝
    revealChannelKey: async (id) => { await proof('channel.key.read', { channel_id: id }); return base.revealChannelKey(id) },
  }
}

// 单例在首次调用时创建；ProofFn 经可变引用转发到当前 Provider 的 requestProof（其引用稳定）。
let currentProof: ProofFn | null = null
const forwardProof: ProofFn = (scope, ctx) => currentProof ? currentProof(scope, ctx) : Promise.reject(new Error('安全验证组件未挂载'))
let liveSingleton: AdminApi | null = null
let demoSingleton: AdminApi | null = null

export function useAdmin(): AdminContextValue {
  const o = useContext(OverrideCtx)
  const sess = useSession()
  const nav = useNavigate()
  const { requestProof } = useSecureVerification()
  currentProof = requestProof
  const mode: AdminMode = getMode() === 'demo' ? 'demo' : 'live'
  const api = useMemo<AdminApi>(() => {
    if (mode === 'demo') {
      if (o?.requestProof) return withDemoProof(getDemoApi(), o.requestProof)
      if (!demoSingleton) demoSingleton = withDemoProof(getDemoApi(), forwardProof)
      return demoSingleton
    }
    if (o?.http || o?.requestProof) return createLiveApi(o.http ?? coreHttp, o.requestProof ?? forwardProof)
    if (!liveSingleton) liveSingleton = createLiveApi(coreHttp, forwardProof)
    return liveSingleton
  }, [mode, o?.http, o?.requestProof])
  return {
    role: o?.role ?? sess.user?.role ?? 0,
    mode,
    api,
    navigate: (to: string) => nav(to),
  }
}
