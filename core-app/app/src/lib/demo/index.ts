// In-browser mock of the new-api endpoints used by this UI. State lives in
// memory (+ sessionStorage for the current identity). Nothing is sent over the
// network. Payment / email / OAuth / real model calls are REFUSED explicitly
// so the UI can never show a fake success for those.
import * as S from './seed'
import { handleConsoleData } from './consoleData'
import { handleDemoPublicData } from './publicData'

type Resp = { success: boolean; message?: string; data?: any }
const ok = (data?: any, message = ''): Resp => ({ success: true, message, data })
const fail = (message: string): Resp => ({ success: false, message })
const NOW = () => Math.floor(Date.now() / 1000)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

const db = {
  users: clone(S.USERS) as any[], tokens: clone(S.TOKENS) as any[], channels: clone(S.CHANNELS) as any[],
  redemptions: clone(S.REDEMPTIONS) as any[], models: clone(S.MODELS_META) as any[], vendors: clone(S.VENDORS) as any[],
  plans: clone(S.PLANS) as any[], logs: S.LOGS, tasks: S.TASKS, audit: S.AUDIT, options: {} as Record<string, string>,
  checkins: [] as string[], accessTokens: [{ id: 1, name: 'CLI', scopes: ['token:read'], created_at: NOW() - 86400 * 4, last_used_at: NOW() - 3600, expires_at: 0 }] as any[],
  sessions: [
    { sid: 's1', current: true, user_agent: 'Safari · iOS', ip: '198.51.100.7', created_at: NOW() - 7200, last_seen_at: NOW() - 30 },
    { sid: 's2', current: false, user_agent: 'Chrome · macOS', ip: '198.51.100.21', created_at: NOW() - 86400 * 2, last_seen_at: NOW() - 86400 },
  ] as any[],
  taskPlugins: clone(S.TASK_PLUGINS) as any[], requestPlugins: clone(S.REQUEST_PLUGINS) as any[],
  instances: clone(S.SYSTEM_INSTANCES) as any[], userSubs: [] as any[],
}
let nextId = 5000

// Demo identities — role picked on the demo sign-in screen.
export const DEMO_ACCOUNTS = [
  { username: 'demo', role: 1, label: '普通用户 (role 1)' },
  { username: 'admin', role: 10, label: '管理员 (role 10)' },
  { username: 'root', role: 100, label: '超级管理员 (role 100)' },
]
const currentUser = () => {
  const raw = sessionStorage.getItem('kbq.demo.user')
  return raw ? db.users.find((u) => u.username === raw) : undefined
}

function page<T>(rows: T[], p: any) {
  const pageNo = Math.max(1, Number(p?.p ?? p?.page ?? 1))
  const size = Math.max(1, Number(p?.page_size ?? p?.size ?? 10))
  return { items: rows.slice((pageNo - 1) * size, pageNo * size), total: rows.length, page: pageNo, page_size: size }
}
const kw = (v: any) => String(v ?? '').trim().toLowerCase()
const has = (s: any, k: string) => !k || String(s ?? '').toLowerCase().includes(k)

export const DEMO_STATUS = {
  system_name: '空悲切', logo: '/logo.png', version: 'v1.0.0-rc.52 (demo)', server_address: 'https://api.kbq.example',
  quota_per_unit: 500000, display_in_currency: true, quota_display_type: 'USD', setup: true,
  email_verification: true, register_enabled: true, password_login_enabled: true, password_register_enabled: true,
  github_oauth: true, discord_oauth: false, oidc_enabled: false, linuxdo_oauth: true, telegram_oauth: false, wechat_login: false,
  passkey_login: true, turnstile_check: true, turnstile_site_key: 'demo-site-key', top_up_link: '', chats: S.CHAT_PRESETS,
  user_agreement_enabled: true, privacy_policy_enabled: true, telegram_bot_name: '', price: 7, usd_exchange_rate: 7.3, checkin_enabled: true,
  docs_link: '', pricing_enabled: true, pricing_require_auth: false, rankings_enabled: true,
  footer_html: '', home_page_content: '', about: '', privacy_policy: '', user_agreement: '',
  announcements_enabled: true, faq_enabled: true, api_info_enabled: true, uptime_kuma_enabled: true,
  // rc.52 delivers these lists inside /api/status (controller/misc.go)
  announcements: S.ANNOUNCEMENTS, faq: S.FAQ, api_info: S.API_INFO, log_export_enabled: true, log_max_range_days: 365,
  self_use_mode_enabled: false, demo_site_enabled: true,
}

let demoLoginFlow: { token: string; exp: number } | null = null
let demoFails = 0
let demoLock = 0
function handleAuth(method: string, path: string, b: any): Resp | null {
  if (path === '/api/status' && method === 'GET') return ok(DEMO_STATUS)
  if (path === '/api/setup' && method === 'GET') return ok({ status: true, root_init: true, database_type: 'sqlite' })
  if (path === '/api/setup' && method === 'POST') return fail('演示模式：系统已初始化，不能再次执行初始化。')
  if (path === '/api/user/login' && method === 'POST') {
    const acc = DEMO_ACCOUNTS.find((a) => a.username === kw(b?.username))
    if (!acc || b?.password !== 'demo1234') return fail('用户名或密码错误（演示账号见下方说明）')
    if (acc.username === 'root' && !b?.skip2fa) {
      // rc.52 login challenge contract (controller/login_verification.go): second factor via /api/user/login/verify
      demoLoginFlow = { token: `demo-flow-${Date.now()}`, exp: Math.floor(Date.now() / 1000) + 300 }
      return ok({ require_verification: true, flow_token: demoLoginFlow.token, expires_at: demoLoginFlow.exp,
        methods: [{ method: '2fa', available: true }, { method: 'passkey', available: false, reason: '演示模式不调用真实 Passkey' }] })
    }
    sessionStorage.setItem('kbq.demo.user', acc.username)
    return ok({ user: currentUser() })
  }
  if (path === '/api/user/login/verify' && method === 'POST') {
    if (!demoLoginFlow || demoLoginFlow.token !== b?.flow_token || demoLoginFlow.exp * 1000 <= Date.now()) return fail('登录流程已失效，请重新登录（演示）')
    if (demoLock > Date.now()) return fail(`账户已锁定，请在 ${new Date(demoLock).toLocaleTimeString('zh-CN', { hour12: false })} 后重试（演示）`)
    const code = String(b?.code ?? '')
    if (code !== '000000' && code.toUpperCase() !== 'DEMO-CODE') {
      demoFails += 1
      if (demoFails >= 5) { demoFails = 0; demoLock = Date.now() + 60_000; return fail(`账户已锁定，请在 ${new Date(demoLock).toLocaleTimeString('zh-CN', { hour12: false })} 后重试（演示：连续 5 次错误锁定 60 秒）`) }
      return fail(`验证码错误（演示：000000），还可尝试 ${5 - demoFails} 次`)
    }
    demoFails = 0; demoLoginFlow = null
    sessionStorage.setItem('kbq.demo.user', 'root')
    return ok({ user: currentUser() })
  }
  if (path === '/api/user/login/2fa' && method === 'POST') {
    if (!/^\d{6}$/.test(String(b?.code ?? '')) && !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(String(b?.code ?? ''))) return fail('验证码格式不正确')
    if (b.code !== '000000' && b.code.toUpperCase() !== 'DEMO-CODE') return fail('验证码错误（演示：000000）')
    sessionStorage.setItem('kbq.demo.user', 'root')
    return ok({ user: currentUser() })
  }
  if (path === '/api/user/auth/logout') { sessionStorage.removeItem('kbq.demo.user'); return ok() }
  if (path === '/api/user/register') return fail('演示模式不创建真实账号。请使用演示账号登录。')
  if (path.startsWith('/api/verification') || path === '/api/reset_password' || path === '/api/user/reset')
    return fail('演示模式未连接邮件服务，未发送任何邮件。')
  if (path.startsWith('/api/oauth')) return fail('演示模式未配置第三方 OAuth 凭据，无法完成授权。')
  return null
}

function handleUser(method: string, path: string, b: any, me: any): Resp | null {
  if (path === '/api/user/self' && method === 'GET') return ok({ ...me, setting: me.setting ?? '{}' })
  if (path === '/api/user/self' && method === 'PUT') { Object.assign(me, { display_name: b.display_name ?? me.display_name }); return ok(me, '已保存（仅本地演示）') }
  if (path === '/api/user/self' && method === 'DELETE') return fail('演示模式不允许注销账号。')
  if (path === '/api/user/setting' && method === 'PUT') { me.setting = JSON.stringify(b); return ok(null, '已保存（仅本地演示）') }
  if (path === '/api/user/self/groups') return ok(S.GROUPS)
  if (path === '/api/user/models') {
    // with ?group= (playground): chat models enabled for that group; without: unchanged full list (Keys page)
    if (!b?.group) return ok(S.PRICING.map((p) => p.model_name))
    if (!S.GROUPS[b.group]) return ok([])
    return ok(S.PRICING.filter((p) => p.enable_groups.includes(b.group) && !S.CHAT_MODEL_EXCLUDE.test(p.model_name)).map((p) => p.model_name))
  }
  if (path === '/api/user/aff') return ok(me.aff_code)
  if (path === '/api/user/aff_transfer') return fail('演示模式不划转邀请额度（演示账号无真实邀请奖励）。')
  // Shape mirrors rc.52 TopupInfo so every gateway flow (epay/stripe/creem/waffo/waffo_pancake) is reachable; all *pay endpoints below refuse.
  if (path === '/api/user/topup/info') return ok({
    enable_online_topup: true, enable_stripe_topup: true, stripe_min_topup: 5, enable_creem_topup: true, enable_waffo_topup: true, waffo_min_topup: 5, enable_waffo_pancake_topup: true, waffo_pancake_min_topup: 10, enable_redemption: true,
    pay_methods: [{ name: '支付宝', type: 'alipay' }, { name: '微信支付', type: 'wxpay' }, { name: 'Stripe', type: 'stripe', min_topup: 5 }],
    waffo_pay_methods: [{ name: '银行卡' }, { name: 'PayPal' }],
    creem_products: [{ name: '入门包', productId: 'demo_prod_starter', price: 9.9, quota: 5000000, currency: 'USD' }, { name: '进阶包', productId: 'demo_prod_pro', price: 49, quota: 30000000, currency: 'USD' }],
    min_topup: 1, amount_options: [5, 10, 20, 50, 100], discount: { 50: 0.95, 100: 0.9 },
  })
  if (path === '/api/subscription/self' && method === 'GET') return ok({ billing_preference: 'subscription_first', subscriptions: [], all_subscriptions: [] })
  if (path === '/api/subscription/plans' && method === 'GET') return ok(db.plans.filter((p) => p.enabled).map((p) => ({ plan: { allow_balance_pay: true, stripe_price_id: 'demo_price', creem_product_id: 'demo_prod', ...p } })))
  if (path === '/api/subscription/self/preference') return fail('演示模式：没有生效中的订阅，无法修改扣费偏好。')
  if (path === '/api/user/topup' && method === 'POST') {
    const r = db.redemptions.find((x) => x.key === String(b?.key ?? '').trim())
    if (!r) return fail('兑换码无效')
    if (r.status !== 1) return fail('兑换码已使用或已禁用')
    r.status = 3; r.redeemed_time = NOW(); r.used_user_id = me.id; me.quota += r.quota
    return ok(r.quota, '兑换成功（演示数据，额度仅在本页内存中变化）')
  }
  if (/^\/api\/user\/(pay|amount|stripe|creem|waffo)/.test(path) || path.startsWith('/api/subscription/') && path.endsWith('/pay'))
    return fail('演示模式未接入任何支付网关，不会产生真实订单或扣款。')
  if (path === '/api/user/topup/self') return ok(page([], b))
  if (path.startsWith('/api/user/checkin')) {
    // rc.52 shape: GET → { enabled, stats: { checked_in_today, total_checkins, total_quota, checkin_count, records[{checkin_date, quota_awarded}] } }; POST → { quota_awarded }
    const today = new Date().toISOString().slice(0, 10)
    if (method === 'POST') {
      if (db.checkins.includes(today)) return fail('今天已签到')
      db.checkins.push(today); return ok({ quota_awarded: 50000 }, '签到成功（演示额度，仅在本页内存中）')
    }
    const month = String(b?.month ?? today.slice(0, 7))
    const records = db.checkins.filter((d) => d.startsWith(month)).map((d) => ({ checkin_date: d, quota_awarded: 50000 }))
    return ok({ enabled: true, stats: { checked_in_today: db.checkins.includes(today), total_checkins: db.checkins.length, total_quota: db.checkins.length * 50000, checkin_count: records.length, records } })
  }
  if (path === '/api/user/2fa/status') return ok({ enabled: !!me.has_2fa, backup_codes_remaining: me.has_2fa ? 8 : 0 })
  // 2FA: setup returns a locally generated demo secret so the QR/secret/backup-code steps are visible; enabling is refused because the demo cannot verify TOTP codes.
  if (path === '/api/user/2fa/setup' && method === 'POST') {
    const secret = Array.from({ length: 32 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[Math.floor(Math.random() * 32)]).join('')
    const codes = Array.from({ length: 8 }, () => Math.random().toString(36).slice(2, 10).toUpperCase())
    return ok({ secret, qr_code_data: `otpauth://totp/KBQ%20API%EF%BC%88%E6%BC%94%E7%A4%BA%EF%BC%89:${encodeURIComponent(me.username)}?secret=${secret}&issuer=KBQ%20API%20Demo`, backup_codes: codes, flow_token: `demo-2fa-${NOW()}`, expires_at: NOW() + 600 }, '演示密钥（不可用于真实验证器绑定）')
  }
  if (path === '/api/user/2fa/enable') return fail('演示模式无法校验动态码，两步验证未启用。')
  if (path === '/api/user/2fa/backup_codes' && method === 'POST') {
    if (!me.has_2fa) return fail('未启用两步验证')
    return ok({ backup_codes: Array.from({ length: 8 }, () => `DEMO${Math.random().toString(36).slice(2, 6).toUpperCase()}`) }, '演示备用码（不能用于登录）')
  }
  if (path === '/api/user/2fa/disable') return fail('演示模式不关闭两步验证。')
  if (path === '/api/user/passkey' && method === 'GET') return ok({ enabled: false, last_used_at: null })
  if (path.startsWith('/api/user/passkey')) return fail('演示模式不调用真实认证器，Passkey 未注册或移除。')
  if (path === '/api/user/access_tokens/catalog') return ok({ groups: [
    { group: 'personal', resources: [
      { resource: 'token', label_key: 'API 令牌', actions: [{ action: 'read', label_key: '读取', description_key: '' }, { action: 'write', label_key: '管理', description_key: '' }] },
      { resource: 'log', label_key: '使用日志', actions: [{ action: 'read', label_key: '读取', description_key: '' }] },
      { resource: 'user', label_key: '账户信息', actions: [{ action: 'read', label_key: '读取', description_key: '' }] },
    ] },
    { group: 'admin', resources: [] }, { group: 'system', resources: [] },
  ], max_tokens: 10, default_expiry_days: 30 })
  if (path === '/api/user/access_tokens' && method === 'GET') return ok({ items: db.accessTokens.map((t) => ({ token_ref: `at_${t.id}`, token_hint: `kbq_at_…${String(t.id).padStart(4, '0')}`, last_used_ip: t.last_used_at ? '203.0.113.7' : '', ...t })), legacy: null })
  if (/^\/api\/user\/access_tokens\/\d+$/.test(path) && method === 'PATCH') {
    const t = db.accessTokens.find((x) => x.id === Number(path.split('/').pop())); if (!t) return fail('令牌不存在')
    if (b.name) t.name = String(b.name); if (Array.isArray(b.scopes)) t.scopes = b.scopes
    return ok(t, '已保存（演示）')
  }
  if (path === '/api/user/oauth/bindings' && method === 'GET') return ok([])
  if (path.startsWith('/api/oauth/email/bind') || path === '/api/oauth/wechat/bind' || path === '/api/oauth/telegram/bind/start') return fail('演示模式不发送邮件、不连接微信或 Telegram，绑定未执行。')
  if (path === '/api/user/sessions' && method === 'GET') return ok(db.sessions)
  if (path === '/api/user/sessions/revoke-others') { db.sessions = db.sessions.filter((s) => s.current); return ok(null, '已撤销其他会话（演示）') }
  if (path.startsWith('/api/user/sessions/') && method === 'DELETE') { const sid = decodeURIComponent(path.split('/').pop()!); db.sessions = db.sessions.filter((s) => s.sid !== sid); return ok() }
  if (path === '/api/user/access_tokens' && method === 'POST') {
    if (!String(b.name ?? '').trim()) return fail('请输入名称')
    if (!Array.isArray(b.scopes) || !b.scopes.length) return fail('至少选择一个权限')
    const t = { id: ++nextId, name: String(b.name).trim(), scopes: b.scopes, created_at: NOW(), last_used_at: 0, expires_at: Number(b.expires_at) || 0 }
    db.accessTokens.push(t); return ok({ token: 'kbq_at_demo_not_usable', item: { ...t, token_ref: `at_${t.id}`, token_hint: `kbq_at_…${String(t.id).padStart(4, '0')}`, last_used_ip: '' } }, '已创建（演示令牌不可用于调用）')
  }
  if (path.startsWith('/api/user/access_tokens/') && method === 'DELETE') { const id = Number(path.split('/').pop()); db.accessTokens = db.accessTokens.filter((t) => t.id !== id); return ok(null, '已吊销（演示）') }
  if (path === '/api/user/change_password' || path === '/api/user/self/password') return fail('演示模式不修改密码。')
  return null
}

function handleTokens(method: string, path: string, b: any, me: any): Resp | null {
  if (!path.startsWith('/api/token')) return null
  const mine = () => db.tokens.filter((t) => t.user_id === me.id || me.username === 'demo')
  if (path === '/api/token/' && method === 'GET') return ok(page(mine().slice().sort((a, c) => c.id - a.id), b))
  if (path === '/api/token/search') {
    const k = kw(b?.keyword), st = b?.status, tk = String(b?.token ?? '').trim().replace(/^sk-/, '')
    if (tk) return ok(page(mine().filter((t) => has(t.name, k) && String(t.key).includes(tk)).sort((a, c) => c.id - a.id), b))
    return ok(page(mine().filter((t) => has(t.name, k) && (!st || String(t.status) === String(st))).sort((a, c) => c.id - a.id), b))
  }
  if (path === '/api/token/' && method === 'POST') {
    const n = Math.min(Math.max(1, Number(b.count ?? 1)), 50)
    const made = Array.from({ length: n }, (_, i) => {
      const t = { ...b, id: ++nextId, user_id: me.id, name: n > 1 ? `${b.name}-${i + 1}` : b.name, status: 1, used_quota: 0, created_time: NOW(), accessed_time: 0, key: `kbqdemo${nextId}${'y'.repeat(36)}`.slice(0, 48) }
      db.tokens.push(t); return t
    })
    return ok(made, `已创建 ${n} 个令牌（演示）`)
  }
  if (path.startsWith('/api/token/') && method === 'PUT') {
    const t = db.tokens.find((x) => x.id === b.id); if (!t) return fail('令牌不存在')
    if (path.includes('status_only')) t.status = b.status; else Object.assign(t, b)
    return ok(t)
  }
  if (path === '/api/token/batch' && method === 'POST') { const ids: number[] = b.ids ?? []; db.tokens = db.tokens.filter((t) => !ids.includes(t.id)); return ok(ids.length) }
  if (/^\/api\/token\/\d+\/key$/.test(path)) { const t = db.tokens.find((x) => x.id === Number(path.split('/')[3])); return t ? ok({ key: t.key }) : fail('令牌不存在') }
  if (/^\/api\/token\/\d+\/?$/.test(path) && method === 'DELETE') { const id = Number(path.split('/')[3]); db.tokens = db.tokens.filter((t) => t.id !== id); return ok() }
  if (/^\/api\/token\/\d+\/?$/.test(path)) { const t = db.tokens.find((x) => x.id === Number(path.split('/')[3])); return t ? ok(t) : fail('令牌不存在') }
  return null
}

function handleLogs(method: string, path: string, b: any, me: any): Resp | null {
  const admin = me.role >= 10
  if (path === '/api/log/' || path === '/api/log/self') {
    const self = path.endsWith('self') || !admin
    let rows: Array<Omit<(typeof db.logs)[number], 'channel' | 'username'> & { channel?: number; username?: string }> = db.logs.filter((l) => (!self || l.user_id === me.id || me.username === 'demo') && (!b?.type || String(l.type) === String(b.type))
      && has(l.model_name, kw(b?.model_name)) && has(l.token_name, kw(b?.token_name)) && has(l.username, self ? '' : kw(b?.username))
      && (!b?.group || l.group === b.group) && (!b?.request_id || l.request_id === b.request_id) && (!b?.upstream_request_id || (l as any).upstream_request_id === b.upstream_request_id)
      && (!b?.start_timestamp || l.created_at >= Number(b.start_timestamp)) && (!b?.end_timestamp || l.created_at <= Number(b.end_timestamp))
      && (!b?.channel || String(l.channel) === String(b.channel)))
    if (self) rows = rows.map((l) => ({ ...l, channel: undefined, username: undefined }))
    return ok(page(rows, b))
  }
  if (path === '/api/log/stat' || path === '/api/log/self/stat') {
    const rows = db.logs.filter((l) => l.type === 2)
    return ok({ quota: rows.reduce((s, l) => s + l.quota, 0), rpm: 12, tpm: 18400 })
  }
  // /api/task, /api/mj, /api/audit and /api/data/* are served by ./consoleData (rc.52 shapes)
  return null
}

function handleAdmin(method: string, path: string, b: any, me: any): Resp | null {
  const admin = me.role >= 10, root = me.role === 100
  const adminPaths = ['/api/channel', '/api/user/', '/api/redemption', '/api/models', '/api/vendors', '/api/subscription/admin', '/api/deployments', '/api/group', '/api/prefill_group']
  const rootPaths = ['/api/option', '/api/system-info', '/api/performance', '/api/task_plugin', '/api/request_plugin', '/api/system-task', '/api/custom-oauth-provider', '/api/ratio_sync']
  if (rootPaths.some((p) => path.startsWith(p)) && !root) return fail('无权限：需要超级管理员')
  const isAdminPath = adminPaths.some((p) => path.startsWith(p)) && !path.startsWith('/api/user/self')
  if (isAdminPath && !admin) return fail('无权限：需要管理员')

  // channels
  if (path === '/api/channel/' && method === 'GET') {
    const k = kw(b?.keyword)
    let rows = db.channels.filter((c) => (has(c.name, k) || has(c.models, k) || String(c.id) === k) && (!b?.type || String(c.type) === String(b.type)) && (!b?.status || String(c.status) === String(b.status)) && (!b?.tag || c.tag === b.tag))
    const sortKey = b?.sort || 'id'
    rows = rows.slice().sort((a, c) => sortKey === 'priority' ? c.priority - a.priority : sortKey === 'balance' ? c.balance - a.balance : sortKey === 'response_time' ? a.response_time - c.response_time : c.id - a.id)
    return ok(page(rows, b))
  }
  if (path === '/api/channel/' && method === 'POST') { const c = { ...b, id: ++nextId, status: 1, used_quota: 0, balance: 0, response_time: 0, test_time: 0, created_time: NOW() }; delete c.key; db.channels.push(c); return ok(c, '已创建（演示，密钥未保存）') }
  if (path === '/api/channel/' && method === 'PUT') { const c = db.channels.find((x) => x.id === b.id); if (!c) return fail('渠道不存在'); const { key: _k, ...rest } = b; Object.assign(c, rest); return ok(c) }
  if (/^\/api\/channel\/\d+$/.test(path) && method === 'DELETE') { const id = Number(path.split('/')[3]); db.channels = db.channels.filter((c) => c.id !== id); return ok() }
  if (/^\/api\/channel\/\d+$/.test(path)) { const c = db.channels.find((x) => x.id === Number(path.split('/')[3])); return c ? ok(c) : fail('渠道不存在') }
  if (/^\/api\/channel\/test\/\d+/.test(path)) return fail('演示模式不会向上游发送测试请求。')
  if (path.startsWith('/api/channel/update_balance')) return fail('演示模式不会查询上游余额。')
  if (path === '/api/channel/status/batch' || path === '/api/channel/batch') {
    const ids: number[] = b.ids ?? []
    if (path.endsWith('batch') && method === 'POST' && b.status === undefined) { db.channels = db.channels.filter((c) => !ids.includes(c.id)); return ok(ids.length) }
    db.channels.forEach((c) => { if (ids.includes(c.id)) c.status = b.status }); return ok(ids.length)
  }
  if (/^\/api\/channel\/copy\/\d+/.test(path)) { const c = db.channels.find((x) => x.id === Number(path.split('/')[4])); if (!c) return fail('渠道不存在'); const n = { ...c, id: ++nextId, name: `${c.name} 副本`, status: 2 }; db.channels.push(n); return ok(n) }
  if (path === '/api/channel/disabled' && method === 'DELETE') { const n = db.channels.filter((c) => c.status !== 1).length; db.channels = db.channels.filter((c) => c.status === 1); return ok(n) }
  if (path === '/api/channel/fetch_models') return fail('演示模式不会访问上游 /models。')

  // users
  if (path === '/api/user/' && method === 'GET') {
    const k = kw(b?.keyword)
    return ok(page(db.users.filter((u) => (has(u.username, k) || has(u.display_name, k) || has(u.email, k) || String(u.id) === k) && (!b?.role || String(u.role) === String(b.role)) && (!b?.status || String(u.status) === String(b.status)) && (!b?.group || u.group === b.group)), b))
  }
  if (path === '/api/user/' && method === 'POST') {
    if (db.users.some((u) => u.username === b.username)) return fail('用户名已存在')
    const u = { id: ++nextId, username: b.username, display_name: b.display_name || b.username, role: 1, status: 1, group: 'default', email: '', quota: 0, used_quota: 0, request_count: 0, aff_code: '', inviter_id: 0, created_at: NOW() }
    db.users.push(u); return ok(u, '已创建（演示）')
  }
  if (path === '/api/user/' && method === 'PUT') { const u = db.users.find((x) => x.id === b.id); if (!u) return fail('用户不存在'); const { password: _p, ...rest } = b; Object.assign(u, rest); return ok(u) }
  if (path === '/api/user/manage') {
    const u = db.users.find((x) => x.id === b.id); if (!u) return fail('用户不存在')
    if (u.role >= me.role && me.role !== 100) return fail('不能管理同级或更高权限的用户')
    switch (b.action) {
      case 'disable': u.status = 2; break
      case 'enable': u.status = 1; break
      case 'promote': if (me.role !== 100) return fail('仅超级管理员可提升为管理员'); u.role = 10; break
      case 'demote': if (u.role === 100) return fail('不能降级超级管理员'); u.role = 1; break
      case 'delete': db.users = db.users.filter((x) => x.id !== u.id); break
      case 'add_quota': u.quota += Number(b.value || 0); break
      default: return fail('未知操作')
    }
    return ok(u)
  }
  if (/^\/api\/user\/\d+\/2fa$/.test(path) || /^\/api\/user\/\d+\/reset_passkey$/.test(path)) { return ok(null, '已重置（演示）') }

  // redemption
  if (path === '/api/redemption/' && method === 'GET' || path === '/api/redemption/search') {
    const k = kw(b?.keyword)
    return ok(page(db.redemptions.filter((r) => has(r.name, k) || has(r.key, k) || String(r.id) === k).sort((a, c) => c.id - a.id), b))
  }
  if (path === '/api/redemption/' && method === 'POST') {
    const n = Math.min(Math.max(1, Number(b.count || 1)), 100)
    const keys = Array.from({ length: n }, () => { const r = { id: ++nextId, name: b.name, key: `KBQ-${(nextId * 104729).toString(16).toUpperCase()}-DEMO`, status: 1, quota: Number(b.quota), created_time: NOW(), redeemed_time: 0, used_user_id: 0, expired_time: Number(b.expired_time || 0) }; db.redemptions.push(r); return r.key })
    return ok(keys, `已生成 ${n} 个兑换码（演示）`)
  }
  if (path.startsWith('/api/redemption/') && method === 'PUT') { const r = db.redemptions.find((x) => x.id === b.id); if (!r) return fail('兑换码不存在'); if (path.includes('status_only')) r.status = b.status; else Object.assign(r, b); return ok(r) }
  if (path === '/api/redemption/invalid' && method === 'DELETE') { const n = db.redemptions.filter((r) => r.status !== 1).length; db.redemptions = db.redemptions.filter((r) => r.status === 1); return ok(n) }
  if (/^\/api\/redemption\/\d+\/?$/.test(path) && method === 'DELETE') { const id = Number(path.split('/')[3]); db.redemptions = db.redemptions.filter((r) => r.id !== id); return ok() }

  // models / vendors / deployments
  if (path === '/api/models/' && method === 'GET' || path === '/api/models/search') {
    const k = kw(b?.keyword)
    return ok(page(db.models.filter((m) => has(m.model_name, k) && (!b?.vendor || String(m.vendor_id) === String(b.vendor)) && (b?.status === undefined || b?.status === '' || String(m.status) === String(b.status))), b))
  }
  if (path === '/api/models/' && method === 'POST') { if (db.models.some((m) => m.model_name === b.model_name)) return fail('模型名已存在'); const m = { ...b, id: ++nextId, created_time: NOW(), updated_time: NOW(), bound_channels: [] }; db.models.push(m); return ok(m) }
  if (path.startsWith('/api/models/') && method === 'PUT') { const m = db.models.find((x) => x.id === b.id); if (!m) return fail('模型不存在'); Object.assign(m, b, { updated_time: NOW() }); return ok(m) }
  if (/^\/api\/models\/\d+$/.test(path) && method === 'DELETE') { const id = Number(path.split('/')[3]); db.models = db.models.filter((m) => m.id !== id); return ok() }
  if (path === '/api/models/missing') { const known = new Set(db.models.map((m) => m.model_name)); return ok(['gpt-4o-2024-11-20', 'deepseek-v3.2-exp'].filter((x) => !known.has(x))) }
  if (path === '/api/models/sync_upstream') return fail('演示模式不会访问官方模型库进行同步。')
  if (path === '/api/vendors/' && method === 'GET') return ok(page(db.vendors.map((v) => ({ ...v, model_count: db.models.filter((m) => m.vendor_id === v.id).length })), { ...b, page_size: 100 }))
  if (path === '/api/vendors/' && method === 'POST') { if (!b.name) return fail('名称必填'); const v = { ...b, id: ++nextId, status: 1 }; db.vendors.push(v); return ok(v) }
  if (path === '/api/vendors/' && method === 'PUT') { const v = db.vendors.find((x) => x.id === b.id); if (!v) return fail('供应商不存在'); Object.assign(v, b); return ok(v) }
  if (/^\/api\/vendors\/\d+$/.test(path) && method === 'DELETE') { const id = Number(path.split('/')[3]); if (db.models.some((m) => m.vendor_id === id)) return fail('该供应商下仍有模型，无法删除'); db.vendors = db.vendors.filter((v) => v.id !== id); return ok() }
  if (path.startsWith('/api/deployments/settings')) return ok({ enabled: false, provider: 'io.net', configured: false })
  if (path.startsWith('/api/deployments')) return method === 'GET' ? ok(page(S.DEPLOYMENTS, b)) : fail('模型部署未启用：需要在系统设置 → 模型 → 模型部署中配置供应商凭据。')
  if (path === '/api/group/') return ok(Object.keys(S.GROUPS))

  // subscriptions admin
  if (path === '/api/subscription/admin/plans' && method === 'GET') return ok(db.plans)
  if (path === '/api/subscription/admin/plans' && method === 'POST') { const p = { ...b, id: ++nextId }; db.plans.push(p); return ok(p) }
  if (/^\/api\/subscription\/admin\/plans\/\d+$/.test(path) && (method === 'PUT' || method === 'PATCH')) { const p = db.plans.find((x) => x.id === Number(path.split('/').pop())); if (!p) return fail('套餐不存在'); Object.assign(p, b); return ok(p) }
  if (/^\/api\/subscription\/admin\/users\/\d+\/subscriptions$/.test(path)) {
    const uid = Number(path.split('/')[5])
    if (method === 'GET') return ok(db.userSubs.filter((s) => s.user_id === uid))
    const plan = db.plans.find((p) => p.id === Number(b.plan_id)); if (!plan) return fail('套餐不存在')
    const s = { id: ++nextId, user_id: uid, plan_id: plan.id, title: plan.title, status: 'active', start_time: NOW(), end_time: NOW() + 86400 * 30 * plan.duration_value }
    db.userSubs.push(s); return ok(s, '已发放（演示）')
  }
  if (path.startsWith('/api/subscription/admin/')) return ok(null, '已执行（演示）')

  // root: options / system info / plugins
  if (path === '/api/option/' && method === 'GET') return ok(Object.entries(db.options).map(([key, value]) => ({ key, value })))
  if (path === '/api/option/' && method === 'PUT') { db.options[b.key] = String(b.value); return ok(null, '已保存（仅演示内存，刷新后丢失）') }
  if (path === '/api/system-info/instances') return ok(db.instances)
  if (path === '/api/system-info/stale-instances' && method === 'DELETE') { const n = db.instances.filter((i) => !i.online).length; db.instances = db.instances.filter((i) => i.online); return ok(n) }
  if (path === '/api/performance/stats') return ok({ goroutines: 312, heap_alloc_mb: 96, heap_sys_mb: 180, gc_count: 1402, uptime_seconds: 86400 * 6, disk_cache_mb: 12, requests_total: 1294032 })
  if (path === '/api/performance/gc') return ok(null, '已触发 GC（演示）')
  if (path === '/api/task_plugin_options' && method === 'GET') return ok(db.taskPlugins)
  if (path === '/api/task_plugin_options' && method === 'PUT') { const p = db.taskPlugins.find((x) => x.key === b.key); if (p) Object.assign(p, b); return ok(p) }
  if (path === '/api/request_plugins' && method === 'GET') return ok(db.requestPlugins)
  if (path === '/api/request_plugins' && method === 'PUT') { db.requestPlugins = b.items; return ok(db.requestPlugins, '已保存（演示）') }
  if (path === '/api/system-task/list') return ok(S.SYSTEM_TASKS)
  if (path === '/api/custom-oauth-provider/') return ok([])
  return null
}

function handlePublic(method: string, path: string, b: any): Resp | null {
  if (path === '/api/pricing') return ok({ data: S.PRICING, vendors: S.VENDORS, group_ratio: Object.fromEntries(Object.entries(S.GROUPS).map(([k, v]) => [k, v.ratio])), usable_group: Object.fromEntries(Object.entries(S.GROUPS).map(([k, v]) => [k, v.desc])) })
  // /api/rankings (RankingsSnapshot) and /api/perf-metrics(/summary): generated, labelled demo data
  const pubData = handleDemoPublicData(path, b)
  if (pubData) return pubData
  if (path === '/api/notice') return ok('')
  if (path === '/api/home_page_content') return ok('')
  if (path === '/api/about') return ok('## 关于空悲切 KBQ API（演示文本）\n\n这段内容由管理员在 **系统设置 → 站点** 中填写，支持 Markdown、HTML 或一个外部 URL（整页嵌入）。\n\n- 统一的 OpenAI 兼容接口\n- 按量计费，用量透明\n\n> 演示模式：此文本为本地示例，非真实站点信息。')
  if (path === '/api/privacy-policy' || path === '/api/user-agreement')
    return ok(`# ${path.endsWith('privacy-policy') ? '隐私政策' : '用户协议'}（演示文本）\n\n本文本仅用于演示 Markdown 渲染，**不构成任何法律文件**。真实站点由管理员在系统设置中发布。\n\n1. 第一条示例条款\n2. 第二条示例条款\n\n| 项目 | 说明 |\n|---|---|\n| 数据 | 演示模式下不离开浏览器 |`)
  if (path === '/api/uptime/status') return ok(S.UPTIME)
  return null
}

// Playground: NO model is called. The reply is generated locally from the
// request itself and is explicitly labelled. The page simulates streaming.
export const DEMO_REPLY_LABEL = '【演示回复，未调用模型】'
function handlePlayground(method: string, path: string, b: any, me: any): Resp | null {
  if (path !== '/pg/chat/completions') return null
  if (method !== 'POST') return fail('Method Not Allowed')
  const model = String(b?.model ?? '')
  const group = String(b?.group || me.group || 'default')
  const msgs: any[] = Array.isArray(b?.messages) ? b.messages : []
  if (!model) return fail('请选择模型')
  const allowed = S.PRICING.find((p) => p.model_name === model)
  if (!allowed || !allowed.enable_groups.includes(group)) return fail(`分组 ${group} 下模型 ${model} 无可用渠道（演示）`)
  const lastUser = [...msgs].reverse().find((m) => m?.role === 'user')
  const text = typeof lastUser?.content === 'string' ? lastUser.content : ''
  if (!text.trim()) return fail('消息内容为空')
  if (text.includes('演示错误')) return fail('上游返回 429：rate limit exceeded（这是演示模式模拟的错误，可点击重试）')
  const system = msgs.find((m) => m?.role === 'system')?.content
  const turns = msgs.filter((m) => m?.role === 'user').length
  const params = ['temperature', 'top_p', 'max_tokens', 'frequency_penalty', 'presence_penalty', 'seed']
    .filter((k) => b[k] !== undefined).map((k) => `${k}=${b[k]}`).join('，') || '全部使用默认值'
  const quoted = text.length > 120 ? `${text.slice(0, 120)}…` : text
  const content = [
    DEMO_REPLY_LABEL,
    '',
    `这是本地生成的演示内容，没有请求任何真实模型，也没有消耗额度。`,
    '',
    `你的第 ${turns} 条消息：「${quoted}」`,
    `模型：${model} · 分组：${group} · ${b?.stream ? '流式' : '非流式'}`,
    `参数：${params}`,
    system ? `系统提示：已设置（${String(system).length} 字）` : '系统提示：未设置',
    '',
    '下面是一个示例代码块，可用于测试复制功能：',
    '',
    '```python',
    'from openai import OpenAI',
    '',
    'client = OpenAI(base_url="https://api.kbq.example/v1", api_key="sk-你的令牌")',
    `resp = client.chat.completions.create(model="${model}", messages=[{"role": "user", "content": "你好"}])`,
    'print(resp.choices[0].message.content)',
    '```',
    '',
    '在消息中包含「演示错误」可以查看错误与重试流程。',
  ].join('\n')
  const reasoning = /reasoner|o4|opus/.test(model) ? '（演示推理过程，未调用模型）先理解用户的问题，再整理成结构化回答。' : undefined
  const pt = msgs.reduce((s, m) => s + String(m?.content ?? '').length, 0), ct = content.length
  return ok({
    id: `chatcmpl-demo-${++nextId}`, object: 'chat.completion', created: NOW(), model, demo: true,
    choices: [{ index: 0, message: { role: 'assistant', content, reasoning_content: reasoning ?? null }, finish_reason: 'stop' }],
    usage: { prompt_tokens: pt, completion_tokens: ct, total_tokens: pt + ct },
  })
}

// Demo security verification (rc.52 GET /api/verify/methods + POST /api/verify).
// Only the password method is offered; any non-empty password passes. Proofs are
// single-use and only valid inside this mock — they never reach a real backend.
const demoProofs = new Map<string, { scope: string; exp: number }>()
function handleVerify(method: string, path: string, b: any): Resp | null {
  if (path === '/api/verify/methods' && method === 'GET') {
    const scope = String(b?.scope ?? '')
    if (!scope) return fail('缺少 scope')
    return ok({ scope, demo: true, password_encryption_enabled: false, oauth_providers: [],
      methods: [{ method: 'password', available: true }, { method: '2fa', available: false, reason: '演示模式仅提供密码验证' }, { method: 'passkey', available: false, reason: '演示模式不调用真实 Passkey' }] })
  }
  if (path === '/api/verify' && method === 'POST') {
    const scope = String(b?.scope ?? '')
    if (!scope) return fail('缺少 scope')
    if (b?.method !== 'password') return fail('This verification method is not allowed for this action.')
    if (typeof b?.password !== 'string' || !b.password) return fail('Verification failed. Please try again.')
    const token = `demo-proof-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
    const exp = NOW() + 300
    demoProofs.set(token, { scope, exp })
    return ok({ proof_token: token, expires_at: exp, method: 'password', scope })
  }
  return null
}
/** A request carrying X-Security-Proof must use a fresh, unexpired demo proof (consumed on use). */
function checkDemoProof(headers?: Record<string, string>): Resp | null {
  const key = headers && Object.keys(headers).find((k) => k.toLowerCase() === 'x-security-proof')
  if (!key) return null
  const p = demoProofs.get(headers![key])
  demoProofs.delete(headers![key])
  if (!p || p.exp <= NOW()) return fail('安全验证凭证无效或已使用（演示）')
  return null
}

export function demoHandle(method: string, rawPath: string, payload: any, headers?: Record<string, string>): Resp {
  const [path, query] = rawPath.split('?')
  const b = { ...(query ? Object.fromEntries(new URLSearchParams(query)) : {}), ...(payload ?? {}) }
  try {
    const pub = handleAuth(method, path, b) ?? handlePublic(method, path, b)
    if (pub) return clone(pub)
    const me = currentUser()
    if (!me) return fail('未登录')
    const v = handleVerify(method, path, b)
    if (v) return clone(v)
    const bad = checkDemoProof(headers)
    if (bad) return bad
    const r = handleConsoleData(method, path, b, me, db) ?? handleUser(method, path, b, me) ?? handleTokens(method, path, b, me) ?? handleLogs(method, path, b, me) ?? handlePlayground(method, path, b, me) ?? handleAdmin(method, path, b, me)
    if (r) return clone(r)
    return fail(`演示后端未模拟该接口：${method} ${path}`)
  } catch (e) {
    return fail(`演示后端异常：${(e as Error).message}`)
  }
}

export function demoCurrentUser() { const u = currentUser(); return u ? clone(u) : null }
