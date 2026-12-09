import type { ComponentType } from 'react';
import type { GroupId } from './types';
import { SiteHeaderNavigation, SiteNotice, SiteSidebarModules, SiteSystemInfo } from './pages/site';
import { AuthBasic, AuthBotProtection, AuthOAuth, AuthPasskey } from './pages/auth';
import { AuthCustomOAuth } from './pages/authCustomOAuth';
import { BillingCheckin, BillingCurrency, BillingQuota } from './pages/billing';
import { BillingGroupPricing, BillingModelPricing } from './pages/billingPricing';
import { BillingPayment } from './pages/billingPayment';
import { ModelsClaude, ModelsDeployment, ModelsGemini, ModelsGlobal, ModelsGrok } from './pages/models';
import { PolicyHealth, PolicyRouting } from './pages/policies';
import { SecurityRateLimit, SecuritySsrf, SecurityTokenLimits } from './pages/security';
import { ContentAnnouncements, ContentApiInfo, ContentDashboard, ContentFaq } from './pages/content';
import { ContentChat, ContentDrawing, ContentUptimeKuma } from './pages/contentMore';
import { OpsAlerts, OpsBehavior, OpsEmail, OpsWorker } from './pages/operations';
import { OpsLogs, OpsPerformance, OpsUpdateChecker } from './pages/operationsMore';

export interface GroupDef {
  id: GroupId;
  title: string;
  defaultSection: string;
}

export interface SectionDef {
  group: GroupId;
  id: string;
  title: string;
  keywords: string[];
  component: ComponentType;
}

/** 8 个分组，顺序与默认页与原版 section-registry 一致 */
export const GROUPS: GroupDef[] = [
  { id: 'site', title: '站点', defaultSection: 'system-info' },
  { id: 'auth', title: '登录与认证', defaultSection: 'basic-auth' },
  { id: 'billing', title: '计费', defaultSection: 'quota' },
  { id: 'models', title: '模型', defaultSection: 'global' },
  { id: 'request-policies', title: '请求策略', defaultSection: 'routing' },
  { id: 'security', title: '安全', defaultSection: 'rate-limit' },
  { id: 'content', title: '内容', defaultSection: 'dashboard' },
  { id: 'operations', title: '运维', defaultSection: 'behavior' },
];

const S = (group: GroupId, id: string, title: string, component: ComponentType, keywords: string[] = []): SectionDef => ({
  group,
  id,
  title,
  component,
  keywords,
});

/** 39 个子页 —— 页面清单唯一真源 */
export const SECTIONS: SectionDef[] = [
  S('site', 'system-info', '站点信息', SiteSystemInfo, ['名称', 'logo', '页脚', '关于', '协议', '隐私', 'ServerAddress']),
  S('site', 'notice', '公告通知', SiteNotice, ['notice', '公告']),
  S('site', 'header-navigation', '顶栏导航', SiteHeaderNavigation, ['header', '定价', '排行']),
  S('site', 'sidebar-modules', '侧栏模块', SiteSidebarModules, ['sidebar', '菜单']),

  S('auth', 'basic-auth', '基础认证', AuthBasic, ['注册', '密码', '邮箱', '白名单']),
  S('auth', 'oauth', 'OAuth 登录', AuthOAuth, ['github', 'discord', 'oidc', 'telegram', 'linuxdo', '微信']),
  S('auth', 'passkey', 'Passkey', AuthPasskey, ['webauthn', 'rp']),
  S('auth', 'bot-protection', '人机验证', AuthBotProtection, ['turnstile', 'cloudflare']),
  S('auth', 'custom-oauth', '自定义 OAuth', AuthCustomOAuth, ['oauth', 'provider']),

  S('billing', 'quota', '额度', BillingQuota, ['新用户', '邀请', '预扣']),
  S('billing', 'currency', '货币与显示', BillingCurrency, ['汇率', 'usd', 'cny']),
  S('billing', 'model-pricing', '模型定价', BillingModelPricing, ['倍率', 'ratio', '价格', '同步']),
  S('billing', 'group-pricing', '分组定价', BillingGroupPricing, ['分组', 'group', '倍率']),
  S('billing', 'payment', '支付', BillingPayment, ['epay', 'stripe', 'creem', 'waffo', '充值']),
  S('billing', 'checkin', '签到', BillingCheckin, ['签到', 'checkin']),

  S('models', 'global', '全局', ModelsGlobal, ['透传', 'thinking', 'responses', 'ping']),
  S('models', 'gemini', 'Gemini', ModelsGemini, ['安全', 'safety', 'google']),
  S('models', 'claude', 'Claude', ModelsClaude, ['anthropic', 'max_tokens']),
  S('models', 'grok', 'Grok', ModelsGrok, ['xai', '违规']),
  S('models', 'model-deployment', '模型部署', ModelsDeployment, ['io.net', 'ionet']),

  S('request-policies', 'routing', '路由与重试', PolicyRouting, ['重试', '亲和', 'affinity']),
  S('request-policies', 'health', '渠道健康', PolicyHealth, ['自动禁用', '冷却']),

  S('security', 'rate-limit', '速率限制', SecurityRateLimit, ['限流', 'rpm']),
  S('security', 'ssrf', 'SSRF 防护', SecuritySsrf, ['内网', 'ip', '域名']),
  S('security', 'token-limits', '令牌限制', SecurityTokenLimits, ['token', '令牌数量']),

  S('content', 'dashboard', '控制台面板', ContentDashboard, ['概览', '面板', '数据看板']),
  S('content', 'announcements', '系统公告', ContentAnnouncements, ['公告']),
  S('content', 'api-info', 'API 地址', ContentApiInfo, ['线路', 'api']),
  S('content', 'faq', '常见问题', ContentFaq, ['faq', '问答']),
  S('content', 'uptime-kuma', 'Uptime Kuma', ContentUptimeKuma, ['状态页', '监控']),
  S('content', 'chat', '聊天预设', ContentChat, ['chats', '客户端', 'chat2link']),
  S('content', 'drawing', '绘图', ContentDrawing, ['midjourney', 'mj']),

  S('operations', 'behavior', '系统行为', OpsBehavior, ['自用', '演示站', '敏感词']),
  S('operations', 'alerts', '性能指标', OpsAlerts, ['perf', '指标', '告警']),
  S('operations', 'email', '邮件 SMTP', OpsEmail, ['smtp', '邮件']),
  S('operations', 'worker', 'Worker 代理', OpsWorker, ['worker', '代理']),
  S('operations', 'logs', '日志', OpsLogs, ['日志', '清理']),
  S('operations', 'performance', '性能与缓存', OpsPerformance, ['磁盘缓存', '监控']),
  S('operations', 'update-checker', '更新检查', OpsUpdateChecker, ['版本', '更新']),
];

export function findSection(group: string, id: string): SectionDef | undefined {
  return SECTIONS.find((s) => s.group === group && s.id === id);
}

/**
 * 解析路径：/system-settings[/<group>[/<section>]]
 * 缺省或非法 → 回落到分组默认页（分组非法 → site/system-info）
 */
export function resolveSettingsPath(pathname: string): { group: GroupId; section: string; canonical: string; redirected: boolean } {
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, '');
  const parts = clean.split('/').filter(Boolean);
  const gi = parts.indexOf('system-settings');
  const gRaw = gi >= 0 ? parts[gi + 1] : undefined;
  const sRaw = gi >= 0 ? parts[gi + 2] : undefined;
  const group = GROUPS.find((g) => g.id === gRaw) ?? GROUPS[0];
  const sec = sRaw && findSection(group.id, sRaw) ? sRaw : group.defaultSection;
  const canonical = `/system-settings/${group.id}/${sec}`;
  return { group: group.id, section: sec, canonical, redirected: canonical !== clean };
}
