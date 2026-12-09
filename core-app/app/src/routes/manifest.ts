// Single source of truth for every reachable page of new-api rc.52 web/src/routes.
// Counting rule: each concrete URL a user can land on = 1 page. `$section`
// routes are expanded with their finite registry IDs; `$param` routes with an
// open domain (chat/$chatId, pricing/$modelId, oauth/$provider ...) count once.
// Redirect-only routes are listed separately (not pages).
// Source evidence path is relative to new-api web/src/routes.

export type Role = 'public' | 'guest-only' | 'user' | 'admin' | 'root'
export interface RouteEntry {
  path: string
  role: Role
  group: string
  title: string
  source: string
  module: string // new implementation file (relative to app/src)
  flows: string[]
  note?: string
}

const R = (
  path: string, role: Role, group: string, title: string, source: string,
  module: string, flows: string[], note?: string
): RouteEntry => ({ path, role, group, title, source, module, flows, note })

const settingsSection = (
  group: string, groupTitle: string, id: string, title: string, flows: string[]
) => R(`/system-settings/${group}/${id}`, 'root', 'system-settings', `${groupTitle} · ${title}`,
  `_authenticated/system-settings/${group}/$section.tsx`, `modules/settings/pages (registry.ts: ${group}/${id})`, flows)

export const ROUTES: RouteEntry[] = [
  // ---------- public ----------
  R('/', 'public', 'public', '首页', 'index.tsx', 'pages/public/Home.tsx', ['hero', 'API 地址复制', '自定义首页内容(iframe/markdown)']),
  R('/about', 'public', 'public', '关于', 'about/index.tsx', 'pages/public/Legal.tsx', ['markdown/URL 内容', '空态']),
  R('/privacy-policy', 'public', 'public', '隐私政策', 'privacy-policy.tsx', 'pages/public/Legal.tsx', ['内容', '空态']),
  R('/user-agreement', 'public', 'public', '用户协议', 'user-agreement.tsx', 'pages/public/Legal.tsx', ['内容', '空态']),
  R('/pricing', 'public', 'public', '模型定价', 'pricing/index.tsx', 'pages/public/Pricing.tsx', ['搜索', '供应商/分组/计费类型筛选', '排序', '卡片/表格切换', 'K/M 单位', 'URL 同步', '空结果']),
  R('/pricing/:modelId', 'public', 'public', '模型详情', 'pricing/$modelId/index.tsx', 'pages/public/PricingDetail.tsx', ['分组价格表', 'API 示例复制', '返回保留筛选', '不存在态']),
  R('/rankings', 'public', 'public', '模型排行', 'rankings/index.tsx', 'pages/public/Rankings.tsx', ['周期切换', '空数据']),
  R('/setup', 'public', 'public', '初始化向导', 'setup/index.tsx', 'pages/public/Setup.tsx', ['数据库只读', '管理员账号校验', '使用模式', '完成', '已初始化跳转']),
  R('/oauth/:provider', 'public', 'auth', 'OAuth 回调', 'oauth/$provider.tsx', 'pages/auth/OAuthCallback.tsx', ['缺 code/state 错误态', 'login/bind 模式说明', '失败回登录']),
  // ---------- auth ----------
  R('/sign-in', 'guest-only', 'auth', '登录', '(auth)/sign-in.tsx', 'pages/auth/SignIn.tsx', ['用户名密码', 'OAuth 按钮按 status 显隐', 'Passkey', '2FA 跳 OTP', 'redirect 回跳(拒外站)']),
  R('/sign-up', 'guest-only', 'auth', '注册', '(auth)/sign-up.tsx', 'pages/auth/SignUp.tsx', ['注册开关', '邮箱验证码倒计时', '邀请码 aff', '协议勾选', '密码规则']),
  R('/forgot-password', 'guest-only', 'auth', '找回密码', '(auth)/forgot-password.tsx', 'pages/auth/ForgotPassword.tsx', ['邮箱校验', '冷却倒计时', '邮件不可用诚实提示']),
  R('/reset', 'guest-only', 'auth', '重置密码', '(auth)/reset.tsx', 'pages/auth/ResetConfirm.tsx', ['email+token 校验', '缺参数错误态', '新密码显示复制']),
  R('/user/reset', 'guest-only', 'auth', '重置密码(旧链接)', '(auth)/user/reset.tsx', 'pages/auth/ResetConfirm.tsx', ['同 /reset']),
  R('/otp', 'guest-only', 'auth', '两步验证', '(auth)/otp.tsx', 'pages/auth/Otp.tsx', ['6 位输入', '备用码切换', '错误', '返回']),
  R('/oauth', 'guest-only', 'auth', '微信 OAuth 回调', '(auth)/oauth.tsx', 'pages/auth/OAuthCallback.tsx', ['wechat code 交换', '失败回登录']),
  // ---------- errors ----------
  R('/401', 'public', 'errors', '未授权', '(errors)/401.tsx', 'pages/errors/ErrorPage.tsx', ['说明', '去登录']),
  R('/403', 'public', 'errors', '无权限', '(errors)/403.tsx', 'pages/errors/ErrorPage.tsx', ['说明', '返回']),
  R('/404', 'public', 'errors', '页面不存在', '(errors)/404.tsx', 'pages/errors/ErrorPage.tsx', ['说明', '返回']),
  R('/500', 'public', 'errors', '服务器错误', '(errors)/500.tsx', 'pages/errors/ErrorPage.tsx', ['说明', '重试']),
  R('/503', 'public', 'errors', '维护中', '(errors)/503.tsx', 'pages/errors/ErrorPage.tsx', ['说明']),
  ...['unauthorized', 'forbidden', 'not-found', 'internal-server-error', 'maintenance-error'].map((e) =>
    R(`/errors/${e}`, 'user', 'errors', `错误 · ${e}`, '_authenticated/errors/$error.tsx', 'pages/errors/ErrorPage.tsx', ['控制台壳内错误'], '原路由在 _authenticated 下，需登录')),
  // ---------- user ----------
  R('/dashboard/overview', 'user', 'console', '概览', '_authenticated/dashboard/$section.tsx', 'pages/console/Dashboard.tsx', ['余额/用量卡', 'API 地址复制', '公告详情', 'FAQ 展开', 'Uptime']),
  R('/dashboard/models', 'user', 'console', '模型调用分析', '_authenticated/dashboard/$section.tsx', 'pages/console/Dashboard.tsx', ['时间范围/粒度', '统计卡', '趋势图', '模型分布', '零值不 NaN']),
  R('/dashboard/flow', 'user', 'console', '流量', '_authenticated/dashboard/$section.tsx', 'pages/console/Dashboard.tsx', ['渠道→模型流向', '节点筛选']),
  R('/dashboard/users', 'admin', 'console', '用户分析', '_authenticated/dashboard/$section.tsx', 'pages/console/Dashboard.tsx', ['用户排行', '非管理员无权限态'], '原站 adminOnly 仅隐藏 tab，未做路由守卫；新站给 403'),
  R('/keys', 'user', 'console', 'API 令牌', '_authenticated/keys/index.tsx', 'pages/console/Keys.tsx', ['新建/编辑抽屉', '无限额度联动', '过期', '分组', '模型限制', 'IP 白名单', '批量生成', '复制 key', '启停', '删除确认', '批量删除/启停', '搜索分页', '空态']),
  R('/usage-logs/common', 'user', 'console', '使用日志', '_authenticated/usage-logs/$section.tsx', 'pages/console/UsageLogs.tsx', ['类型/模型/令牌/分组/请求ID 筛选', '时间范围', '统计', '详情', '分页', '管理员渠道/用户列', '移动卡片']),
  R('/usage-logs/drawing', 'user', 'console', '绘图日志', '_authenticated/usage-logs/$section.tsx', 'pages/console/UsageLogs.tsx', ['任务状态', '图片预览', '失败原因']),
  R('/usage-logs/task', 'user', 'console', '任务日志', '_authenticated/usage-logs/$section.tsx', 'pages/console/UsageLogs.tsx', ['任务状态', '进度', '失败原因', '详情']),
  R('/usage-logs/audit', 'user', 'console', '审计日志', '_authenticated/usage-logs/audit.tsx', 'pages/console/AuditLogs.tsx', ['额度变动', '详情差异', '管理员用户筛选', '普通用户仅自身']),
  R('/wallet', 'user', 'console', '钱包', '_authenticated/wallet/index.tsx', 'pages/console/Wallet.tsx', ['余额', '充值金额预设', '支付方式', '兑换码', '邀请返利划转', '账单历史', '订阅套餐', '支付未配置诚实态']),
  R('/profile', 'user', 'console', '个人资料', '_authenticated/profile/index.tsx', 'pages/console/Profile.tsx', ['显示名', '签到日历', '通知设置', '语言', '侧栏模块偏好']),
  R('/security', 'user', 'console', '安全与访问', '_authenticated/security/index.tsx', 'pages/console/Security.tsx', ['改密', '2FA 启用/禁用/备用码', 'Passkey', '账号绑定', '访问令牌', '登录会话撤销', '注销账号确认']),
  R('/playground', 'user', 'console', '操练场', '_authenticated/playground/index.tsx', 'pages/console/Playground.tsx', ['模型/分组选择', '参数', '多轮对话', '停止', '清空', '演示不调用真实模型']),
  R('/chat/:chatId', 'user', 'console', '聊天预设', '_authenticated/chat/$chatId.tsx', 'pages/console/ChatPreset.tsx', ['预设解析', 'iframe 或外链', '需 key 时取令牌', '无效 id']),
  R('/chat2link', 'user', 'console', '聊天跳转', '_authenticated/chat2link.tsx', 'pages/console/ChatPreset.tsx', ['首个 web 预设跳转', '无令牌回 /keys']),
  R('/oauth/plugin/:key/callback', 'user', 'admin', '渠道插件登录回调', '_authenticated/oauth/plugin/$key/callback.tsx', 'modules/admin/pages/PluginCallbackGate.tsx', ['插件回调结果', '错误态', '非管理员权限提示（不提交回调）'], '与原版一致只要求登录；role<10 时页面诚实提示无权限，且不把授权码发给后端'),
  // ---------- admin (role >= 10) ----------
  R('/channels', 'admin', 'admin', '渠道', '_authenticated/channels/index.tsx', 'modules/admin/pages/Channels.tsx', ['列表/搜索/类型状态筛选', '新建/编辑抽屉', '测试', '余额查询', '启停', '复制', '删除确认', '批量', '标签', '优先级权重']),
  R('/models/metadata', 'admin', 'admin', '模型元数据', '_authenticated/models/$section.tsx', 'modules/admin/pages/Models.tsx', ['列表筛选', '新建/编辑', '启停', '删除', '缺失模型', '上游同步']),
  R('/models/vendors', 'admin', 'admin', '供应商', '_authenticated/models/$section.tsx', 'modules/admin/pages/Models.tsx', ['供应商 CRUD', '关联模型数']),
  R('/models/deployments', 'admin', 'admin', '模型部署', '_authenticated/models/$section.tsx', 'modules/admin/pages/Models.tsx', ['部署列表', '未启用诚实态', '日志/续期/删除']),
  R('/users', 'admin', 'admin', '用户', '_authenticated/users/index.tsx', 'modules/admin/pages/Users.tsx', ['搜索/角色/状态筛选', '新建/编辑', '调整额度', '提升/降级', '禁用', '删除确认', '重置 2FA/Passkey']),
  R('/redemption-codes', 'admin', 'admin', '兑换码', '_authenticated/redemption-codes/index.tsx', 'modules/admin/pages/Redemptions.tsx', ['批量生成', '复制/导出', '启停', '删除', '清理失效']),
  R('/subscriptions', 'admin', 'admin', '订阅套餐', '_authenticated/subscriptions/index.tsx', 'modules/admin/pages/Subscriptions.tsx', ['套餐 CRUD', '上下架', '用户订阅', '重置']),
  // ---------- root (role == 100) ----------
  R('/system-info', 'root', 'admin', '系统信息', '_authenticated/system-info/index.tsx', 'modules/admin/pages/SystemInfo.tsx', ['版本/运行时', '实例列表', '清理离线实例', '性能统计']),
  R('/task-plugins', 'root', 'admin', '任务插件', '_authenticated/task-plugins/index.tsx', 'modules/admin/pages/TaskPlugins.tsx', ['插件列表', '启停', '配置', '系统任务']),
  R('/request-processing', 'root', 'admin', '请求处理', '_authenticated/request-processing/index.tsx', 'modules/admin/pages/RequestProcessing.tsx', ['请求插件链', '顺序', '启停']),
  // system-settings: 8 groups, 39 sections
  ...([
    ['site', '站点', [['system-info', '系统信息'], ['notice', '系统公告'], ['header-navigation', '顶部导航'], ['sidebar-modules', '侧栏模块']]],
    ['auth', '认证', [['basic-auth', '基础认证'], ['oauth', 'OAuth 集成'], ['passkey', 'Passkey'], ['bot-protection', '人机验证'], ['custom-oauth', '自定义 OAuth']]],
    ['billing', '计费', [['quota', '额度'], ['currency', '货币与显示'], ['model-pricing', '模型定价'], ['group-pricing', '分组定价'], ['payment', '支付网关'], ['checkin', '签到奖励']]],
    ['content', '内容', [['dashboard', '数据看板'], ['announcements', '公告'], ['api-info', 'API 地址'], ['faq', 'FAQ'], ['uptime-kuma', 'Uptime Kuma'], ['chat', '聊天预设'], ['drawing', '绘图']]],
    ['models', '模型', [['global', '全局模型配置'], ['gemini', 'Gemini'], ['claude', 'Claude'], ['grok', 'Grok'], ['model-deployment', '模型部署']]],
    ['operations', '运维', [['behavior', '系统行为'], ['alerts', '性能告警'], ['email', '邮件与通知'], ['worker', 'Worker 代理'], ['logs', '日志维护'], ['performance', '性能'], ['update-checker', '系统维护']]],
    ['request-policies', '请求策略', [['routing', '会话与重试'], ['health', '渠道健康']]],
    ['security', '安全', [['rate-limit', '速率限制'], ['ssrf', 'SSRF 防护'], ['token-limits', 'Token 限制']]],
  ] as [string, string, [string, string][]][]).flatMap(([g, gt, secs]) =>
    secs.map(([id, t]) => settingsSection(g, gt, id, t, ['字段校验', '保存(演示仅本地)', '重置', '未保存提示']))),
]

export interface RedirectEntry { from: string; to: string; source: string; kind: 'route' | 'legacy' }
export const REDIRECTS: RedirectEntry[] = [
  { from: '/register', to: '/sign-up', source: '(auth)/register.tsx', kind: 'route' },
  { from: '/dashboard', to: '/dashboard/overview', source: '_authenticated/dashboard/index.tsx', kind: 'route' },
  { from: '/models', to: '/models/metadata', source: '_authenticated/models/index.tsx', kind: 'route' },
  { from: '/usage-logs', to: '/usage-logs/common', source: '_authenticated/usage-logs/index.tsx', kind: 'route' },
  { from: '/system-settings', to: '/system-settings/site/system-info', source: '_authenticated/system-settings/index.tsx', kind: 'route' },
  ...['site:system-info', 'auth:basic-auth', 'billing:quota', 'content:dashboard', 'models:global', 'operations:behavior', 'request-policies:routing', 'security:rate-limit'].map((s) => {
    const [g, d] = s.split(':')
    return { from: `/system-settings/${g}`, to: `/system-settings/${g}/${d}`, source: `_authenticated/system-settings/${g}/index.tsx`, kind: 'route' as const }
  }),
  ...Object.entries({
    '/login': '/sign-in', '/forbidden': '/403', '/console': '/dashboard', '/console/models': '/models', '/console/deployment': '/models/deployments',
    '/console/subscription': '/subscriptions', '/console/channel': '/channels', '/console/token': '/keys', '/console/playground': '/playground',
    '/console/redemption': '/redemption-codes', '/console/user': '/users', '/console/personal': '/profile', '/console/log': '/usage-logs',
    '/console/midjourney': '/usage-logs/drawing', '/console/task': '/usage-logs/task', '/console/topup': '/wallet', '/console/chat': '/dashboard',
    '/console/setting': '/system-settings (按 ?tab= 映射)', '/console/chat/:id': '/chat/:id',
  }).map(([from, to]) => ({ from, to, source: 'lib/legacy-route.ts', kind: 'legacy' as const })),
]

export const LEGACY_SETTING_TABS: Record<string, string> = {
  operation: '/system-settings/operations/behavior', dashboard: '/system-settings/content/dashboard',
  chats: '/system-settings/content/chat', drawing: '/system-settings/content/drawing',
  payment: '/system-settings/billing/payment', ratio: '/system-settings/billing/model-pricing',
  ratelimit: '/system-settings/security/rate-limit', models: '/system-settings/models/global',
  'model-deployment': '/system-settings/models/model-deployment', performance: '/system-settings/operations/performance',
  system: '/system-settings/site/system-info', other: '/system-settings/site/system-info',
}
