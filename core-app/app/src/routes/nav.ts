// Console navigation — mirrors new-api hooks/use-sidebar-data.ts groups and
// role gates (System Info / Plugins / Request processing / System Settings are
// ROOT only; the rest of "Admin" needs role >= 10).
import { ROLE } from '../lib/roles'

export interface NavItem { title: string; to: string; icon: string; minRole?: number; exactRole?: number; match?: string[] }
export interface NavGroup { id: string; title: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { id: 'chat', title: '对话', items: [
    { title: '操练场', to: '/playground', icon: 'flask' },
    { title: '聊天', to: '/chat2link', icon: 'chat', match: ['/chat/'] },
  ] },
  { id: 'general', title: '常用', items: [
    { title: '概览', to: '/dashboard/overview', icon: 'home' },
    { title: '数据看板', to: '/dashboard/models', icon: 'chart', match: ['/dashboard/models', '/dashboard/flow', '/dashboard/users'] },
    { title: 'API 令牌', to: '/keys', icon: 'key' },
    { title: '使用日志', to: '/usage-logs/common', icon: 'list' },
    { title: '审计日志', to: '/usage-logs/audit', icon: 'audit' },
    { title: '任务日志', to: '/usage-logs/task', icon: 'task', match: ['/usage-logs/drawing'] },
  ] },
  { id: 'personal', title: '个人', items: [
    { title: '钱包', to: '/wallet', icon: 'wallet' },
    { title: '个人资料', to: '/profile', icon: 'user' },
    { title: '安全与访问', to: '/security', icon: 'shield' },
  ] },
  { id: 'admin', title: '管理', items: [
    { title: '渠道', to: '/channels', icon: 'radio', minRole: ROLE.ADMIN },
    { title: '模型', to: '/models/metadata', icon: 'box', minRole: ROLE.ADMIN, match: ['/models/'] },
    { title: '用户', to: '/users', icon: 'users', minRole: ROLE.ADMIN },
    { title: '兑换码', to: '/redemption-codes', icon: 'ticket', minRole: ROLE.ADMIN },
    { title: '订阅套餐', to: '/subscriptions', icon: 'card', minRole: ROLE.ADMIN },
    { title: '系统信息', to: '/system-info', icon: 'server', exactRole: ROLE.ROOT },
    { title: '任务插件', to: '/task-plugins', icon: 'plug', exactRole: ROLE.ROOT },
    { title: '请求处理', to: '/request-processing', icon: 'flow', exactRole: ROLE.ROOT },
    { title: '系统设置', to: '/system-settings/site/system-info', icon: 'settings', exactRole: ROLE.ROOT, match: ['/system-settings'] },
  ] },
]

export const canSee = (it: { minRole?: number; exactRole?: number }, role: number) =>
  (it.exactRole === undefined || role === it.exactRole) && (it.minRole === undefined || role >= it.minRole)

export const SETTINGS_GROUPS: { id: string; title: string; sections: { id: string; title: string }[] }[] = [
  { id: 'site', title: '站点', sections: [{ id: 'system-info', title: '系统信息' }, { id: 'notice', title: '系统公告' }, { id: 'header-navigation', title: '顶部导航' }, { id: 'sidebar-modules', title: '侧栏模块' }] },
  { id: 'auth', title: '认证', sections: [{ id: 'basic-auth', title: '基础认证' }, { id: 'oauth', title: 'OAuth 集成' }, { id: 'passkey', title: 'Passkey' }, { id: 'bot-protection', title: '人机验证' }, { id: 'custom-oauth', title: '自定义 OAuth' }] },
  { id: 'billing', title: '计费', sections: [{ id: 'quota', title: '额度' }, { id: 'currency', title: '货币与显示' }, { id: 'model-pricing', title: '模型定价' }, { id: 'group-pricing', title: '分组定价' }, { id: 'payment', title: '支付网关' }, { id: 'checkin', title: '签到奖励' }] },
  { id: 'content', title: '内容', sections: [{ id: 'dashboard', title: '数据看板' }, { id: 'announcements', title: '公告' }, { id: 'api-info', title: 'API 地址' }, { id: 'faq', title: 'FAQ' }, { id: 'uptime-kuma', title: 'Uptime Kuma' }, { id: 'chat', title: '聊天预设' }, { id: 'drawing', title: '绘图' }] },
  { id: 'models', title: '模型', sections: [{ id: 'global', title: '全局配置' }, { id: 'gemini', title: 'Gemini' }, { id: 'claude', title: 'Claude' }, { id: 'grok', title: 'Grok' }, { id: 'model-deployment', title: '模型部署' }] },
  { id: 'operations', title: '运维', sections: [{ id: 'behavior', title: '系统行为' }, { id: 'alerts', title: '性能告警' }, { id: 'email', title: '邮件与通知' }, { id: 'worker', title: 'Worker 代理' }, { id: 'logs', title: '日志维护' }, { id: 'performance', title: '性能' }, { id: 'update-checker', title: '系统维护' }] },
  { id: 'request-policies', title: '请求策略', sections: [{ id: 'routing', title: '会话与重试' }, { id: 'health', title: '渠道健康' }] },
  { id: 'security', title: '安全', sections: [{ id: 'rate-limit', title: '速率限制' }, { id: 'ssrf', title: 'SSRF 防护' }, { id: 'token-limits', title: 'Token 限制' }] },
]
