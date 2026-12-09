import { SECRET_KEYS } from './schema';
import type { SettingsAdapter } from './api';
import { PRICING_KEYS, demoVersion, replaceModel, valuesByModel } from './pages/pricing-core';
import {
  SettingsApiError,
  type CustomOAuthProvider,
  type ModelPricingEntry,
  type ModelPricingIssue,
  type OptionMap,
  type PricingUsageField,
  type SecretState,
  type LogCleanupTask,
  type PasskeyDomainChange,
  type UpstreamChannel,
  type UpstreamRatiosResult,
} from './types';

/**
 * ============================================================
 *  演示数据（DEMO ONLY）
 *  - 仅用于无账号验收；不发起任何网络请求（本文件没有 fetch）。
 *  - 状态保存在 localStorage `kbq-s-demo-v1`，便于"刷新后仍在"验收；可一键重置。
 *  - 外部副作用（发信、OIDC 发现、更新检查、支付合规）在演示模式一律
 *    明确返回 demo-blocked 错误，绝不伪装成功。
 * ============================================================
 */

const j = (v: unknown) => JSON.stringify(v, null, 2);

export const DEMO_OPTIONS: OptionMap = {
  // ---- site / system-info
  SystemName: '空悲切 KBQ API',
  Logo: '/logo.png',
  Footer: '© 2026 空悲切 · 莫等闲',
  About: '# 关于 KBQ API\n\n统一的大模型接入网关。',
  HomePageContent: '',
  ServerAddress: 'https://api.example.com',
  TaskPublicAddress: '',
  'general_setting.docs_link': 'https://docs.example.com',
  'legal.user_agreement': '## 用户协议\n\n（演示文本）',
  'legal.privacy_policy': '## 隐私政策\n\n（演示文本）',
  // ---- notice
  Notice: '**维护通知**：12 月 10 日 02:00–03:00 进行数据库升级，期间请求可能短暂失败。',
  // ---- header / sidebar
  HeaderNavModules: JSON.stringify({
    home: true,
    console: true,
    pricing: { enabled: true, requireAuth: false },
    rankings: { enabled: true, requireAuth: false },
    docs: true,
    about: true,
  }),
  SidebarModulesAdmin: JSON.stringify({
    chat: { enabled: true, playground: true, chat: true },
    console: { enabled: true, detail: true, token: true, log: true, audit: true, midjourney: true, task: true },
    personal: { enabled: true, topup: true, personal: true, security: true },
    admin: { enabled: true, channel: true, models: true, user: true, redemption: true, subscription: true, setting: true },
  }),
  // ---- auth
  PasswordLoginEnabled: 'true',
  PasswordRegisterEnabled: 'true',
  RegisterEnabled: 'true',
  EmailVerificationEnabled: 'false',
  EmailDomainRestrictionEnabled: 'false',
  EmailDomainWhitelist: 'gmail.com,outlook.com,qq.com,163.com',
  EmailAliasRestrictionEnabled: 'false',
  // 注：rc.52 没有 legal.*_enabled 键；/api/status 的 user_agreement_enabled 由协议正文是否非空推导（controller/misc.go）
  GitHubOAuthEnabled: 'true',
  GitHubClientId: 'Iv1.demo0000000000',
  'discord.enabled': 'false',
  'discord.client_id': '',
  'oidc.enabled': 'false',
  'oidc.client_id': '',
  'oidc.well_known': '',
  'oidc.authorization_endpoint': '',
  'oidc.token_endpoint': '',
  'oidc.user_info_endpoint': '',
  'oidc.display_name': 'OIDC',
  TelegramOAuthEnabled: 'false',
  'telegram.client_id': '',
  LinuxDOOAuthEnabled: 'false',
  LinuxDOClientId: '',
  LinuxDOMinimumTrustLevel: '0',
  WeChatAuthEnabled: 'false',
  WeChatServerAddress: '',
  WeChatAccountQRCodeImageURL: '',
  'passkey.enabled': 'true',
  'passkey.rp_display_name': 'KBQ API',
  'passkey.rp_id': 'api.example.com',
  'passkey.legacy_rp_ids': '',
  'passkey.origins': 'https://api.example.com',
  'passkey.allow_insecure_origin': 'false',
  'passkey.user_verification': 'preferred',
  'passkey.attachment_preference': '',
  TurnstileCheckEnabled: 'false',
  TurnstileSiteKey: '',
  // ---- billing（键名以 rc.52 billing/index.tsx defaultBillingSettings 为准）
  QuotaForNewUser: '500000',
  QuotaForInviter: '0',
  QuotaForInvitee: '0',
  'quota_setting.enable_free_model_pre_consume': 'true',
  'quota_setting.trust_quota_usd': '10',
  'quota_setting.pre_consume_multiplier': '1',
  QuotaRemindThreshold: '100000',
  TopUpLink: '',
  QuotaPerUnit: '500000',
  USDExchangeRate: '7.2',
  DisplayInCurrencyEnabled: 'true',
  DisplayTokenStatEnabled: 'true',
  'general_setting.quota_display_type': 'USD',
  'general_setting.custom_currency_symbol': '¤',
  'general_setting.custom_currency_exchange_rate': '1',
  ModelRatio: j({ 'gpt-4o': 1.25, 'gpt-4o-mini': 0.075, 'claude-sonnet-4-5': 1.5, 'deepseek-chat': 0.135, 'gemini-2.5-pro': 0.625 }),
  CompletionRatio: j({ 'gpt-4o': 4, 'gpt-4o-mini': 4, 'claude-sonnet-4-5': 5, 'deepseek-chat': 4 }),
  CacheRatio: j({ 'gpt-4o': 0.5, 'claude-sonnet-4-5': 0.1, 'deepseek-chat': 0.1 }),
  CreateCacheRatio: j({ 'claude-sonnet-4-5': 1.25 }),
  ImageRatio: j({}),
  AudioRatio: j({ 'gpt-4o-audio-preview': 16 }),
  AudioCompletionRatio: j({ 'gpt-4o-audio-preview': 2 }),
  ExposeRatioEnabled: 'false',
  ModelPrice: j({ 'dall-e-3': 0.04, 'mj_imagine': 0.1, 'suno_music': 0.1 }),
  // 表达式计费（billing_setting.*；单位：USD / 百万 Token，fixed() 为 USD / 次）
  'billing_setting.billing_mode': j({ 'gemini-2.5-pro': 'tiered_expr', 'demo-video-v1': 'tiered_expr' }),
  'billing_setting.billing_expr': j({
    'gemini-2.5-pro': 'len <= 200000 ? tier("≤200K", p * 1.25 + c * 10 + cr * 0.31) : tier(">200K", p * 2.5 + c * 15 + cr * 0.625)',
    'demo-video-v1': 'tier("base", fixed(0.2))',
  }),
  'billing_setting.plugin_billing_expr': j({ 'demo-video::demo-video-v1': 'u("seconds") * 0.05' }),
  'tool_price_setting.prices': j({ web_search: 0.01, file_search: 0.0025, code_interpreter: 0.03 }),
  GroupRatio: j({ default: 1, vip: 0.8, svip: 0.6 }),
  TopupGroupRatio: j({ default: 1, vip: 1 }),
  UserUsableGroups: j({ default: '默认分组', vip: 'VIP 分组' }),
  GroupGroupRatio: j({ vip: { default: 0.9 } }),
  AutoGroups: j(['default', 'vip']),
  MaxTokenAutoGroups: '5',
  DefaultUseAutoGroup: 'false',
  'group_ratio_setting.group_special_usable_group': j({ vip: { '+:svip': 'SVIP 限时' } }),
  PayAddress: '',
  EpayId: '',
  'payment_setting.epay_sign_type': 'MD5',
  'payment_setting.epay_platform_public_key': '',
  'payment_setting.compliance_confirmed': 'false',
  'payment_setting.compliance_terms_version': '',
  'payment_setting.compliance_confirmed_at': '0',
  'payment_setting.compliance_confirmed_by': '0',
  Price: '7.3',
  MinTopUp: '1',
  CustomCallbackAddress: '',
  PayMethods: j([
    { name: '支付宝', type: 'alipay', color: '#1677ff' },
    { name: '微信', type: 'wxpay', color: '#07c160' },
  ]),
  'payment_setting.amount_options': j([10, 20, 50, 100, 200, 500]),
  'payment_setting.amount_discount': j({ '100': 0.95, '500': 0.9 }),
  StripePriceId: '',
  StripeUnitPrice: '8',
  StripeMinTopUp: '1',
  StripePromotionCodesEnabled: 'false',
  CreemTestMode: 'true',
  CreemProducts: j([{ name: '100 美元额度', productId: 'prod_demo_100', price: 100, quota: 50000000, currency: 'USD' }]),
  WaffoEnabled: 'false',
  WaffoMerchantId: '',
  WaffoSandbox: 'true',
  WaffoPublicCert: '',
  WaffoSandboxPublicCert: '',
  WaffoCurrency: 'USD',
  WaffoUnitPrice: '1',
  WaffoMinTopUp: '1',
  WaffoNotifyUrl: '',
  WaffoReturnUrl: '',
  WaffoPayMethods: j([]),
  WaffoPancakeMerchantID: '',
  WaffoPancakeReturnURL: '',
  WaffoPancakeStoreID: '',
  WaffoPancakeProductID: '',
  'checkin_setting.enabled': 'true',
  'checkin_setting.min_quota': '1000',
  'checkin_setting.max_quota': '10000',
  // ---- models
  'global.pass_through_request_enabled': 'false',
  'global.thinking_model_blacklist': j(['moonshotai/kimi-k2-thinking', 'kimi-k2-thinking']),
  'global.chat_completions_to_responses_policy': j({}),
  'general_setting.ping_interval_enabled': 'false',
  'general_setting.ping_interval_seconds': '60',
  'gemini.safety_settings': j({ default: 'OFF', HARM_CATEGORY_CIVIC_INTEGRITY: 'BLOCK_NONE' }),
  'gemini.version_settings': j({ default: 'v1beta' }),
  'gemini.supported_imagine_models': j(['gemini-2.0-flash-exp-image-generation']),
  'gemini.thinking_adapter_enabled': 'false',
  'gemini.thinking_adapter_budget_tokens_percentage': '0.6',
  'gemini.function_call_thought_signature_enabled': 'true',
  'gemini.remove_function_response_id_enabled': 'true',
  'claude.model_headers_settings': j({ 'claude-sonnet-4-5': { 'anthropic-beta': ['context-1m-2025-08-07'] } }),
  'claude.default_max_tokens': j({ default: 8192 }),
  'claude.thinking_adapter_enabled': 'true',
  'claude.thinking_adapter_budget_tokens_percentage': '0.8',
  'grok.violation_deduction_enabled': 'true',
  'grok.violation_deduction_amount': '0.05',
  'model_deployment.ionet.enabled': 'false',
  // ---- request policies
  // （settings-b：键名与默认值按 rc.52 request-policies/defaults.ts、operation_setting/*.go 核对）
  RetryTimes: '2',
  AutomaticRetryStatusCodes: '100-199,300-399,401-407,409-499,500-503,505-523,525-599',
  'channel_affinity_setting.enabled': 'true',
  'channel_affinity_setting.session_mode': 'prefer',
  'channel_affinity_setting.switch_on_success': 'true',
  'channel_affinity_setting.keep_on_channel_disabled': 'false',
  'channel_affinity_setting.max_entries': '100000',
  'channel_affinity_setting.default_ttl_seconds': '3600',
  'channel_affinity_setting.rules': JSON.stringify([
    {
      name: 'claude cli trace',
      model_regex: ['^claude-.*$'],
      path_regex: ['/v1/messages'],
      key_sources: [{ type: 'gjson', path: 'metadata.user_id' }],
      value_regex: '',
      ttl_seconds: 0,
      skip_retry_on_failure: true,
      include_using_group: true,
      include_model_name: false,
      include_rule_name: true,
      session_mode: 'inherit',
    },
    {
      name: '会话头粘滞',
      model_regex: ['^gpt-.*$'],
      path_regex: [],
      key_sources: [{ type: 'request_header', key: 'X-Session-Id' }],
      value_regex: '',
      ttl_seconds: 900,
      skip_retry_on_failure: false,
      include_using_group: true,
      include_model_name: true,
      include_rule_name: true,
      session_mode: 'strict',
    },
  ]),
  AutomaticDisableChannelEnabled: 'true',
  AutomaticEnableChannelEnabled: 'false',
  ChannelDisableThreshold: '5',
  AutomaticDisableKeywords: 'insufficient_quota\naccount_deactivated\nbilling_not_active',
  AutomaticDisableStatusCodes: '401',
  'monitor_setting.auto_test_channel_enabled': 'false',
  'monitor_setting.auto_test_channel_minutes': '10',
  'monitor_setting.channel_test_concurrency': '1',
  'monitor_setting.channel_test_mode': 'scheduled_all',
  // ---- security
  ModelRequestRateLimitEnabled: 'false',
  ModelRequestRateLimitCount: '0',
  ModelRequestRateLimitSuccessCount: '1000',
  ModelRequestRateLimitDurationMinutes: '1',
  ModelRequestRateLimitGroup: j({ vip: [0, 2000] }),
  'fetch_setting.enable_ssrf_protection': 'true',
  'fetch_setting.allow_private_ip': 'false',
  // domain/ip_filter_mode：true = 白名单，false = 黑名单（setting/system_setting/fetch_setting.go）
  'fetch_setting.domain_filter_mode': 'false',
  'fetch_setting.domain_list': JSON.stringify([]),
  'fetch_setting.ip_filter_mode': 'false',
  'fetch_setting.ip_list': JSON.stringify(['169.254.169.254/32']),
  'fetch_setting.allowed_ports': JSON.stringify(['80', '443', '8080', '8443']),
  'fetch_setting.apply_ip_filter_for_domain': 'true',
  'token_setting.max_user_tokens': '1000',
  // ---- content
  'console_setting.announcements_enabled': 'true',
  'console_setting.api_info_enabled': 'true',
  'console_setting.faq_enabled': 'true',
  'console_setting.uptime_kuma_enabled': 'true',
  DataExportEnabled: 'true',
  DataExportInterval: '5',
  DataExportDefaultTime: 'hour',
  // publishDate 须为 RFC3339（console_setting/validation.go）
  'console_setting.announcements': JSON.stringify([
    { id: 1, content: '**Claude Sonnet 4.5** 已可用。', type: 'success', publishDate: '2026-12-01T02:00:00.000Z', extra: '模型上新' },
    { id: 2, content: '12 月起图像模型按次计费。', type: 'warning', publishDate: '2026-11-28T01:00:00.000Z', extra: '' },
  ]),
  'console_setting.api_info': j([
    { id: 1, route: '主线路', url: 'https://api.example.com', description: '全球加速', color: 'blue' },
    { id: 2, route: '备用线路', url: 'https://backup.example.com', description: '仅限国内', color: 'green' },
  ]),
  'console_setting.faq': j([
    { id: 1, question: '如何创建令牌？', answer: '进入「令牌」页面，点击「新建令牌」。' },
    { id: 2, question: '额度如何换算？', answer: '默认 500000 额度 = 1 美元，可在计费设置中调整。' },
  ]),
  'console_setting.uptime_kuma_groups': JSON.stringify([
    { id: 1, categoryName: '核心接口', url: 'https://status.example.com', slug: 'core-api', description: '主线路与备用线路' },
  ]),
  // Chats：数组，每项为仅含一个键值对的对象 { 客户端名: URL 模板 }（content/chat-settings-section.tsx）
  Chats: JSON.stringify([
    { 'Cherry Studio': 'cherrystudio://providers/api-keys?v=1&data={cherryConfig}' },
    { 'Lobe Chat': 'https://chat-preview.lobehub.com/?settings={"keyVaults":{"openai":{"apiKey":"{key}","baseURL":"{address}/v1"}}}' },
    { NextChat: 'https://app.nextchat.dev/#/?settings={"key":"{key}","url":"{address}"}' },
  ]),
  DrawingEnabled: 'true',
  MjNotifyEnabled: 'false',
  MjAccountFilterEnabled: 'false',
  MjModeClearEnabled: 'false',
  MjForwardUrlEnabled: 'true',
  MjActionCheckSuccessEnabled: 'true',
  // ---- operations
  SelfUseModeEnabled: 'false',
  DemoSiteEnabled: 'false',
  DefaultCollapseSidebar: 'false',
  // （已删除 CheckSensitive* / StopOnSensitiveEnabled / SensitiveWords：rc.52 model/option.go 无这些键，且全仓无引用）
  // （settings-b：按 rc.52 operations/section-registry.tsx 与 setting/*/config.go 核对）
  'perf_metrics_setting.enabled': 'true',
  'perf_metrics_setting.flush_interval': '5',
  'perf_metrics_setting.bucket_time': 'hour',
  'perf_metrics_setting.retention_days': '0',
  EmailProvider: 'smtp',
  ResendFrom: '',
  ResendKeyConfigured: 'false',
  SMTPServer: 'smtp.example.com',
  SMTPPort: '465',
  SMTPAccount: 'noreply@example.com',
  SMTPFrom: 'noreply@example.com',
  SMTPSSLEnabled: 'true',
  SMTPStartTLSEnabled: 'false',
  SMTPInsecureSkipVerify: 'false',
  SMTPForceAuthLogin: 'false',
  QuotaRemindEnabled: 'true',
  WorkerUrl: '',
  WorkerAllowHttpImageRequestEnabled: 'false',
  LogConsumeEnabled: 'true',
  'log_setting.user_export_enabled': 'true',
  'log_setting.max_range_days': '365',
  'system_task_setting.retention_days': '30',
  'performance_setting.disk_cache_enabled': 'false',
  'performance_setting.disk_cache_threshold_mb': '10',
  'performance_setting.disk_cache_max_size_mb': '1024',
  'performance_setting.disk_cache_path': '',
  'performance_setting.monitor_enabled': 'true',
  'performance_setting.monitor_cpu_threshold': '90',
  'performance_setting.monitor_memory_threshold': '90',
  'performance_setting.monitor_disk_threshold': '95',
};

/** 演示中"已配置"的密钥（只记录状态，不存在任何值） */
const DEMO_CONFIGURED_SECRETS = new Set<string>(['GitHubClientSecret', 'SMTPToken']);

export const DEMO_CUSTOM_OAUTH: CustomOAuthProvider[] = [
  {
    id: 1,
    name: 'Gitea 自建',
    slug: 'gitea',
    enabled: true,
    client_id: 'kbq-demo-client',
    client_secret: '',
    has_secret: true,
    authorization_endpoint: 'https://git.example.com/login/oauth/authorize',
    token_endpoint: 'https://git.example.com/login/oauth/access_token',
    user_info_endpoint: 'https://git.example.com/api/v1/user',
    scopes: 'read:user user:email',
    icon: '',
    user_id_field: 'id',
    username_field: 'login',
    display_name_field: 'full_name',
    email_field: 'email',
    well_known: '',
    auth_style: 0,
    access_policy: '',
    access_denied_message: '',
  },
];

/** 演示服务器日志文件（按日期，最新在前；仅用于计算 ServerLogInfo） */
export const DEMO_SERVER_LOGS: { date: string; size: number }[] = Array.from({ length: 14 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 11, 8 - i)).toISOString().slice(0, 10),
  size: 2_457_600 + ((i * 1_310_720) % 9_830_400),
}));

/** 演示「已启用渠道」中的模型（GET /api/channel/models_enabled 的本地替身） */
const DEMO_ENABLED_MODELS = ['gpt-4o', 'gpt-4o-mini', 'claude-sonnet-4-5', 'deepseek-chat', 'gemini-2.5-pro', 'gpt-4.1', 'o4-mini', 'qwen-max', 'demo-video-v1', 'demo-video-pro'];

/** 演示任务插件：用于展示「任务计费」与定价问题告警（不对应任何真实插件） */
const DEMO_TASK_PLUGINS: { key: string; name: string; models: string[]; usage: Record<string, PricingUsageField> }[] = [
  {
    key: 'demo-video',
    name: '演示视频插件',
    models: ['demo-video-v1', 'demo-video-pro'],
    usage: { seconds: { type: 'number', description: '视频时长（秒）' }, hd: { type: 'boolean', description: '是否高清' } },
  },
];

const STORE_KEY = 'kbq-s-demo-v1';

interface DemoState {
  options: OptionMap;
  configuredSecrets: string[];
  oauth: CustomOAuthProvider[];
  logRows: number;
  /* settings-b 扩展（旧存档缺失时由 ext() 补齐） */
  serverLogs?: { date: string; size: number }[];
  affinityByRule?: Record<string, number>;
  affinityUnknown?: number;
  disk?: { bytes: number; files: number; hits: number; memBytes: number; memBuffers: number; memHits: number };
  tasks?: Record<string, LogCleanupTask>;
}

function freshState(): DemoState {
  return {
    options: { ...DEMO_OPTIONS },
    configuredSecrets: [...DEMO_CONFIGURED_SECRETS],
    oauth: DEMO_CUSTOM_OAUTH.map((p) => ({ ...p })),
    logRows: 184_220,
  };
}

function ext(s: DemoState): Required<Pick<DemoState, 'serverLogs' | 'affinityByRule' | 'affinityUnknown' | 'disk' | 'tasks'>> & DemoState {
  s.serverLogs ??= DEMO_SERVER_LOGS.map((l) => ({ ...l }));
  s.affinityByRule ??= { 'claude cli trace': 1_036, 会话头粘滞: 248 };
  s.affinityUnknown ??= 12;
  s.disk ??= { bytes: 327_155_712, files: 87, hits: 4_210, memBytes: 18_874_368, memBuffers: 42, memHits: 15_388 };
  s.tasks ??= {};
  return s as ReturnType<typeof ext>;
}

function readState(): DemoState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
    if (raw) {
      const s = JSON.parse(raw) as DemoState;
      // 新增种子键时补齐
      s.options = { ...DEMO_OPTIONS, ...s.options };
      return s;
    }
  } catch {
    /* ignore */
  }
  return freshState();
}

function writeState(s: DemoState) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* 隐私模式等：仅内存 */
  }
}

let state: DemoState | null = null;
const S = () => (state ??= readState());

const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

const blocked = (what: string) =>
  new SettingsApiError(`演示模式不会${what}。请切换到真实 API 模式并由后端执行。`, undefined, 'demo-blocked');

export function resetDemoSettings(): void {
  state = freshState();
  writeState(state);
}

export function createDemoAdapter(): SettingsAdapter {
  return {
    mode: 'demo',
    async loadOptions() {
      await wait();
      const s = S();
      const secrets: Record<string, SecretState> = {};
      for (const k of SECRET_KEYS) secrets[k] = s.configuredSecrets.includes(k) ? 'configured' : 'empty';
      return { options: { ...s.options }, secrets };
    },
    async putOption(key, value) {
      await wait(120);
      const s = S();
      if ((SECRET_KEYS as readonly string[]).includes(key)) {
        // 只记录"已配置"，丢弃值本身
        if (value && !s.configuredSecrets.includes(key)) s.configuredSecrets.push(key);
      } else {
        s.options[key] = value;
      }
      writeState(s);
    },
    async putPasskeyDomains(body) {
      await wait();
      const s = S();
      const split = (x: string) => x.split(',').map((v) => v.trim()).filter(Boolean);
      const prevRp = s.options['passkey.rp_id'] ?? '';
      const prevAll = [prevRp, ...split(s.options['passkey.legacy_rp_ids'] ?? '')].filter(Boolean);
      const nextAll = [body.rp_id.trim(), ...split(body.legacy_rp_ids)].filter(Boolean);
      const removed = prevAll.filter((d) => !nextAll.includes(d));
      // 演示：假定每个被移除的域名上有 3 个已注册 Passkey
      const token = removed.length ? `demo-confirm:${removed.join('|')}` : '';
      const change: PasskeyDomainChange = {
        rp_id: body.rp_id.trim(),
        legacy_rp_ids: split(body.legacy_rp_ids).join(','),
        origins: split(body.origins).join(','),
        previous_rp_id: prevRp,
        effective_rp_id: body.rp_id.trim() || 'api.example.com',
        removed_rp_ids: removed,
        affected_credentials: removed.length * 3,
        unknown_credentials: removed.length ? 1 : 0,
        confirmation_required: removed.length > 0,
        removal_confirmation: token,
      };
      if (body.preview) return { ok: true, change };
      if (removed.length && body.removal_confirmation !== token) {
        return { ok: false, change, message: '演示：移除兼容域名需要确认影响范围后再次提交' };
      }
      s.options['passkey.rp_id'] = change.rp_id;
      s.options['passkey.legacy_rp_ids'] = change.legacy_rp_ids;
      s.options['passkey.origins'] = change.origins;
      writeState(s);
      return { ok: true, change };
    },
    async submitPaymentCompliance() {
      await wait();
      throw blocked('向后端提交支付合规声明');
    },
    async listCustomOAuth() {
      await wait();
      return S().oauth.map((p) => ({ ...p, client_secret: '' }));
    },
    async saveCustomOAuth(p) {
      await wait();
      const s = S();
      const hasSecret = Boolean(p.client_secret) || Boolean(p.has_secret);
      const clean: CustomOAuthProvider = { ...p, client_secret: '', has_secret: hasSecret };
      if (s.oauth.some((o) => o.slug === p.slug && o.id !== p.id)) {
        throw new SettingsApiError(`标识「${p.slug}」已被其他提供商使用`, 409, 'conflict');
      }
      if (p.id > 0) {
        s.oauth = s.oauth.map((o) => (o.id === p.id ? clean : o));
      } else {
        clean.id = Math.max(0, ...s.oauth.map((o) => o.id)) + 1;
        s.oauth.push(clean);
      }
      writeState(s);
      return clean;
    },
    async deleteCustomOAuth(id) {
      await wait();
      const s = S();
      s.oauth = s.oauth.filter((o) => o.id !== id);
      writeState(s);
    },
    async discoverOidc() {
      await wait();
      throw blocked('访问外部 OIDC 发现地址');
    },
    async listRatioSyncChannels() {
      await wait();
      const list: UpstreamChannel[] = [
        { id: -100, name: '官方倍率预设', base_url: 'https://basellm.github.io', status: 1 },
        { id: -101, name: 'models.dev 价格预设', base_url: 'https://models.dev', status: 1 },
        { id: 3, name: '演示上游 A', base_url: 'https://upstream-a.example.com', status: 1, type: 1 },
      ];
      return list;
    },
    async fetchUpstreamRatios(req) {
      await wait(400);
      // 演示：不访问任何上游，返回固定样例（标注为演示数据）
      const src = req.upstreams[0]?.name ?? '演示上游';
      const cur = (k: string) => {
        try {
          return JSON.parse(S().options[k] || '{}') as Record<string, number>;
        } catch {
          return {} as Record<string, number>;
        }
      };
      const mr = cur('ModelRatio');
      const cr = cur('CompletionRatio');
      const sample: [string, 'model_ratio' | 'completion_ratio' | 'model_price', number][] = [
        ['gpt-4o', 'model_ratio', 1.25],
        ['gpt-4o-mini', 'model_ratio', 0.08],
        ['deepseek-chat', 'completion_ratio', 1.5],
        ['o4-mini', 'model_ratio', 0.55],
        ['gpt-image-1', 'model_price', 0.04],
      ];
      const out: UpstreamRatiosResult = { differences: {}, prices: {}, test_results: [] };
      for (const [model, type, up] of sample) {
        const current = type === 'model_ratio' ? mr[model] ?? null : type === 'completion_ratio' ? cr[model] ?? null : null;
        const same = current !== null && Math.abs(Number(current) - up) < 1e-9;
        out.differences[model] = { ...(out.differences[model] ?? {}), [type]: { current, upstreams: { [src]: same ? 'same' : up }, confidence: { [src]: true } } };
        out.prices[model] = { current: current === null ? {} : { [type]: current }, upstreams: { [src]: { [type]: up } } };
      }
      out.test_results = req.upstreams.map((u, i) => (i === 0 ? { name: u.name, status: 'success' as const } : { name: u.name, status: 'error' as const, error: '演示模式只模拟第一个上游' }));
      return out;
    },
    async affinityCacheStats() {
      await wait();
      const s = ext(S());
      const by = { ...s.affinityByRule };
      const total = Object.values(by).reduce((a, b) => a + b, 0) + s.affinityUnknown;
      return {
        enabled: s.options['channel_affinity_setting.enabled'] === 'true',
        total,
        unknown: s.affinityUnknown,
        by_rule_name: by,
        cache_capacity: Number(s.options['channel_affinity_setting.max_entries'] || 100000),
        cache_algo: 'lru',
      };
    },
    async clearAffinityCache(ruleName) {
      await wait();
      const s = ext(S());
      if (ruleName) {
        delete s.affinityByRule[ruleName];
      } else {
        s.affinityByRule = {};
        s.affinityUnknown = 0;
      }
      writeState(s);
    },
    async sendTestEmail() {
      await wait();
      throw blocked('真实发送测试邮件');
    },
    async cleanupLogs(beforeUnix) {
      await wait(300);
      const s = ext(S());
      const now = Math.floor(Date.now() / 1000);
      const days = Math.max(0, (now - beforeUnix) / 86400);
      // 演示：越早的时间点删除越少（假设日志均匀分布在近 180 天内）
      const removed = Math.min(s.logRows, Math.round(s.logRows * Math.max(0, 1 - days / 180)));
      const id = `demo-${now}`;
      const task: LogCleanupTask = {
        id: Object.keys(s.tasks).length + 1,
        task_id: id,
        type: 'log_cleanup',
        status: 'running',
        payload: { target_timestamp: beforeUnix, batch_size: 1000 },
        state: { total: removed, processed: 0, progress: 0, remaining: removed },
        created_at: now,
        updated_at: now,
      };
      s.tasks[id] = task;
      writeState(s);
      return { ...task };
    },
    async getSystemTask(taskId) {
      await wait(400);
      const s = ext(S());
      const t = s.tasks[taskId];
      if (!t) throw new SettingsApiError('任务不存在', 404);
      if (t.status === 'running' && t.state) {
        // 每次轮询推进 50%
        const step = Math.max(1, Math.ceil(t.state.total / 2));
        const processed = Math.min(t.state.total, t.state.processed + step);
        t.state = { ...t.state, processed, remaining: t.state.total - processed, progress: t.state.total ? Math.round((processed / t.state.total) * 100) : 100 };
        t.updated_at = Math.floor(Date.now() / 1000);
        if (processed >= t.state.total) {
          t.status = 'succeeded';
          t.result = { deleted_count: t.state.total };
          s.logRows = Math.max(0, s.logRows - t.state.total);
        }
        writeState(s);
      }
      return { ...t };
    },
    async currentLogCleanupTask() {
      await wait();
      const s = ext(S());
      return Object.values(s.tasks).find((t) => t.status === 'running' || t.status === 'pending') ?? null;
    },
    async getServerLogInfo() {
      await wait();
      const logs = ext(S()).serverLogs;
      return {
        enabled: true,
        log_dir: '/data/logs',
        file_count: logs.length,
        total_size: logs.reduce((a, l) => a + l.size, 0),
        oldest_time: logs.length ? `${logs[logs.length - 1].date}T00:00:00Z` : undefined,
        newest_time: logs.length ? `${logs[0].date}T00:00:00Z` : undefined,
      };
    },
    async clearServerLogFiles(mode, value) {
      await wait();
      const s = ext(S());
      const before = s.serverLogs;
      // 当天正在写入的文件永远保留
      const keep = mode === 'by_count' ? before.slice(0, Math.max(1, value)) : before.slice(0, Math.max(1, value));
      const removed = before.slice(keep.length);
      s.serverLogs = keep;
      writeState(s);
      return { deleted_count: removed.length, freed_bytes: removed.reduce((a, l) => a + l.size, 0) };
    },
    async diskCacheStats() {
      await wait();
      const s = ext(S());
      const maxMb = Number(s.options['performance_setting.disk_cache_max_size_mb'] || 1024);
      return {
        cache_stats: {
          current_disk_usage_bytes: s.disk.bytes,
          disk_cache_max_bytes: maxMb * 1024 * 1024,
          active_disk_files: s.disk.files,
          disk_cache_hits: s.disk.hits,
          current_memory_usage_bytes: s.disk.memBytes,
          active_memory_buffers: s.disk.memBuffers,
          memory_cache_hits: s.disk.memHits,
        },
        disk_space_info: { total: 107_374_182_400, free: 64_424_509_440, used: 42_949_672_960, used_percent: 40 },
        memory_stats: { alloc: 96_468_992, total_alloc: 8_589_934_592, sys: 201_326_592, num_gc: 1_842, num_goroutine: 64 },
        disk_cache_info: { path: s.options['performance_setting.disk_cache_path'] || '/tmp/kbq-cache', file_count: s.disk.files, total_size: s.disk.bytes },
        config: { is_running_in_container: false },
      };
    },
    async clearDiskCache() {
      await wait();
      const s = ext(S());
      s.disk = { ...s.disk, bytes: 0, files: 0 };
      writeState(s);
    },
    async resetPerfStats() {
      await wait();
      const s = ext(S());
      s.disk = { ...s.disk, hits: 0, memHits: 0 };
      writeState(s);
    },
    async forceGC() {
      await wait();
      throw blocked('在服务器上执行垃圾回收');
    },
    async checkUpdate() {
      await wait();
      throw blocked('连接更新源检查版本');
    },
    async getModelPricing() {
      await wait();
      const s = S();
      const opts: Record<string, string> = {};
      for (const k of PRICING_KEYS) opts[k] = s.options[k] || '{}';
      const byModel = valuesByModel(opts);
      const names = [...byModel.keys()].sort();
      const entries: ModelPricingEntry[] = names.map((name) => {
        const configured = byModel.get(name) ?? {};
        const plugins = DEMO_TASK_PLUGINS.filter((p) => p.models.includes(name));
        return {
          model_name: name,
          version: demoVersion(configured),
          configured,
          effective: configured,
          plugin_variants: plugins.length
            ? plugins.map((p) => {
                const expr = ((configured['billing_setting.plugin_billing_expr'] as Record<string, string> | undefined) ?? {})[p.key] ?? '';
                return { plugin_key: p.key, plugin_name: p.name, usage_schema: p.usage, configured: expr, effective: expr, compatible: expr !== '' };
              })
            : undefined,
          usage_schema: plugins[0]?.usage,
        };
      });
      return { entries, options: opts, empty_version: demoVersion({}) };
    },
    async saveModelPricing(changes) {
      await wait(260);
      const s = S();
      let opts: Record<string, string> = {};
      for (const k of PRICING_KEYS) opts[k] = s.options[k] || '{}';
      const byModel = valuesByModel(opts);
      // 与后端一致：任一模型版本不符则整批拒绝（不做部分写入）
      for (const c of changes) {
        if (demoVersion(byModel.get(c.model_name) ?? {}) !== c.expected_version) {
          throw new SettingsApiError(`演示：价格已被修改，请重新加载后再保存（${c.model_name}）`, 409, 'conflict');
        }
      }
      for (const c of changes) opts = replaceModel(opts, c.model_name, c.reset ? {} : c.pricing);
      Object.assign(s.options, opts);
      writeState(s);
      return changes.map((c) => c.model_name);
    },
    async getModelPricingIssues() {
      await wait();
      const s = S();
      const plugin = valuesByModel({ 'billing_setting.plugin_billing_expr': s.options['billing_setting.plugin_billing_expr'] || '{}' });
      const out: ModelPricingIssue[] = [];
      for (const p of DEMO_TASK_PLUGINS) {
        for (const m of p.models) {
          const expr = ((plugin.get(m)?.['billing_setting.plugin_billing_expr'] as Record<string, string> | undefined) ?? {})[p.key];
          if (!expr) out.push({ model_name: m, plugin_key: p.key, plugin_name: p.name, reason: 'unconfigured' });
        }
      }
      return out;
    },
    async listEnabledModels() {
      await wait();
      return [...DEMO_ENABLED_MODELS];
    },
    async pancakeCatalog() {
      await wait();
      throw blocked('连接 Waffo Pancake 读取商户店铺与商品');
    },
    async pancakeCreatePair() {
      await wait();
      throw blocked('在 Waffo Pancake 创建店铺与商品');
    },
    async pancakeSave() {
      await wait();
      throw blocked('向后端提交 Waffo Pancake 绑定');
    },
    async testIoNetConnection() {
      await wait();
      throw blocked('连接 io.net 测试 API Key');
    },
  };
}
