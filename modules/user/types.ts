/**
 * Opus-User 模块 — 数据类型
 * 字段名与 new-api v1.0.0-rc.52 前端契约对齐（snake_case 保持原样，便于直连后端 JSON）。
 * 若与主工程 lib/ 中的类型重复，集成时以本文件为模块内部视图，不要求合并。
 */

export type Role = 0 | 1 | 10 | 100;
export const ROLE = { GUEST: 0, USER: 1, ADMIN: 10, SUPER_ADMIN: 100 } as const;

export type RunMode = 'demo' | 'live';

/** 列表包络：data = { items, total, page, page_size } */
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface UserSelf {
  id: number;
  username: string;
  display_name: string;
  email: string;
  role: Role;
  status: 1 | 2;
  group: string;
  quota: number;
  used_quota: number;
  request_count: number;
  aff_code: string;
  aff_count: number;
  aff_quota: number;
  aff_history_quota: number;
  inviter_id: number;
  github_id: string;
  discord_id: string;
  oidc_id: string;
  linux_do_id: string;
  telegram_id: string;
  wechat_id: string;
  avatar_url?: string;
  setting: UserSetting;
  created_at: number;
}

export interface UserSetting {
  language: string;
  notify_type: 'email' | 'webhook' | 'bark' | 'none';
  quota_warning_threshold: number;
  webhook_url: string;
  notification_email: string;
  accept_unset_model_ratio_model: boolean;
  record_ip_log: boolean;
  sidebar_modules: Record<string, boolean>;
}

/** /api/status 中本模块用到的子集 */
export interface SiteStatus {
  system_name: string;
  server_address: string;
  quota_per_unit: number;
  quota_display_type: 'USD' | 'CNY' | 'CUSTOM' | 'TOKENS';
  usd_exchange_rate: number;
  custom_currency_symbol: string;
  custom_currency_exchange_rate: number;
  display_in_currency: boolean;
  checkin_enabled: boolean;
  github_oauth: boolean;
  discord_oauth: boolean;
  oidc_enabled: boolean;
  linuxdo_oauth: boolean;
  telegram_oauth: boolean;
  wechat_login: boolean;
  passkey_login: boolean;
  email_verification: boolean;
  /** 已启用的支付方式；空数组 = 未配置任何支付网关 */
  pay_methods: PayMethod[];
  min_topup: number;
  topup_discount: Record<string, number>;
  amount_options: number[];
  Chats: ChatPreset[];
  docs_link: string;
}

export interface PayMethod {
  type: 'alipay' | 'wxpay' | 'stripe' | 'creem' | 'waffo' | 'waffo_pancake';
  name: string;
  min_topup?: number;
}

export interface ChatPreset {
  name: string;
  /** web 预设为含 {{API_KEY}} / {{SERVER_ADDRESS}} 的地址模板 */
  url: string;
  kind: 'web' | 'external';
}

export type TokenStatus = 1 | 2 | 3 | 4; // 1启用 2禁用 3过期 4耗尽

export interface ApiToken {
  id: number;
  name: string;
  /** 列表接口只返回掩码；明文需单独请求 /api/token/:id/key */
  key_masked: string;
  status: TokenStatus;
  remain_quota: number;
  used_quota: number;
  unlimited_quota: boolean;
  expired_time: number; // -1 永不过期, 否则 unix 秒
  created_time: number;
  accessed_time: number;
  group: string;
  auto_group: boolean;
  auto_groups: string[];
  model_limits_enabled: boolean;
  model_limits: string[];
  allow_ips: string;
  allow_user_quota_query: boolean;
  cross_group_retry: boolean;
}

export interface TokenDraft {
  name: string;
  remain_quota: number;
  unlimited_quota: boolean;
  expired_time: number;
  group: string;
  auto_group: boolean;
  auto_groups: string[];
  model_limits_enabled: boolean;
  model_limits: string[];
  allow_ips: string;
  allow_user_quota_query: boolean;
  cross_group_retry: boolean;
  /** 一次生成多个（仅新建） */
  count?: number;
}

/** 日志类型 0-7（与原站一致） */
export type LogType = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface UsageLog {
  id: number;
  created_at: number;
  type: LogType;
  username: string;
  user_id: number;
  token_name: string;
  model_name: string;
  group: string;
  channel: number;
  quota: number;
  prompt_tokens: number;
  completion_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  use_time: number; // 秒
  is_stream: boolean;
  request_id: string;
  upstream_request_id: string;
  content: string;
  ip: string;
  other?: {
    prompt?: string;
    image_url?: string;
    audio_url?: string;
    fail_reason?: string;
    frt?: number; // 首字时间 ms
  };
}

export interface LogStat {
  quota: number;
  rpm: number;
  tpm: number;
  count: number;
}

export interface DrawingTask {
  id: number;
  mj_id: string;
  action: 'IMAGINE' | 'UPSCALE' | 'VARIATION' | 'BLEND' | 'DESCRIBE' | 'REROLL' | 'INPAINT';
  status: 'NOT_START' | 'SUBMITTED' | 'IN_PROGRESS' | 'SUCCESS' | 'FAILURE' | 'MODAL';
  progress: string;
  prompt: string;
  prompt_en: string;
  image_url: string;
  fail_reason: string;
  submit_time: number;
  start_time: number;
  finish_time: number;
  quota: number;
  channel_id: number;
  username: string;
}

export interface AsyncTask {
  id: number;
  task_id: string;
  platform: 'suno' | 'kling' | 'jimeng' | 'vidu' | 'sora' | 'veo';
  action: string;
  status: 'NOT_START' | 'SUBMITTED' | 'QUEUED' | 'IN_PROGRESS' | 'SUCCESS' | 'FAILURE' | 'UNKNOWN';
  progress: string;
  fail_reason: string;
  submit_time: number;
  start_time: number;
  finish_time: number;
  quota: number;
  username: string;
  model_name: string;
  artifacts?: { kind: 'video' | 'audio' | 'image'; url: string }[];
}

export interface AuditLog {
  id: number;
  created_at: number;
  user_id: number;
  username: string;
  action: string;
  target: string;
  ip: string;
  result: 'success' | 'failure';
  changes: { field: string; before: string; after: string }[];
}

export interface DashboardPoint {
  /** 桶起始 unix 秒 */
  t: number;
  model: string;
  count: number;
  quota: number;
  tokens: number;
}

export interface FlowEdge {
  source: string; // 令牌名 / 分组
  target: string; // 模型
  quota: number;
  tokens: number;
  count: number;
}

export interface TopupRecord {
  id: number;
  trade_no: string;
  amount: number; // 充值额（quota 单位）
  money: number; // 实付金额
  payment_method: string;
  status: 'pending' | 'success' | 'expired' | 'failed';
  create_time: number;
  complete_time: number;
}

export interface SubscriptionPlan {
  id: number;
  title: string;
  subtitle: string;
  price: number; // 货币金额
  currency: 'USD' | 'CNY';
  duration_days: number;
  quota: number;
  features: string[];
  pay_methods: ('balance' | 'stripe' | 'creem' | 'waffo')[];
  enabled: boolean;
}

export interface UserSubscription {
  plan_id: number;
  plan_title: string;
  start_time: number;
  end_time: number;
  status: 'active' | 'expired' | 'cancelled';
}

export interface Announcement {
  id: number;
  title: string;
  content: string;
  date: number;
  type: 'default' | 'ongoing' | 'success' | 'warning' | 'error';
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface UptimeMonitor {
  name: string;
  group: string;
  status: 0 | 1 | 2; // 0 down 1 up 2 pending
  uptime: number; // 0-1
}

export interface PasskeyItem {
  id: string;
  name: string;
  created_at: number;
  last_used_at: number;
}

export interface LoginSession {
  id: string;
  device: string;
  ip: string;
  location: string;
  created_at: number;
  last_active_at: number;
  current: boolean;
}

export interface AccessToken {
  id: number;
  name: string;
  scopes: string[];
  created_at: number;
  expires_at: number; // -1 永久
  last_used_at: number;
}

export type ProofMethod = '2fa' | 'password' | 'passkey' | 'session';

export interface CheckinStatus {
  enabled: boolean;
  checked_today: boolean;
  streak: number;
  month_days: number[]; // 本月已签日期
  last_reward: number;
}

export interface PlaygroundMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  status?: 'streaming' | 'done' | 'error' | 'stopped';
  error?: string;
  demo?: boolean;
}

export interface PlaygroundParams {
  model: string;
  group: string;
  temperature: number;
  top_p: number;
  max_tokens: number;
  presence_penalty: number;
  frequency_penalty: number;
  stream: boolean;
  system: string;
}
