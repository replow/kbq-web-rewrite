/**
 * KBQ Settings 模块 — 共享类型。
 * 所有系统设置项在后端都是 `{ key, value: string }`，前端一律按字符串处理，
 * 布尔用 "true"/"false"，JSON 用字符串化文本。
 */

export type OptionMap = Record<string, string>;

/** demo = 本地内存演示，绝不发网络请求；live = 走真实 /api/option/ */
export type SettingsMode = 'demo' | 'live';

/** 密钥字段状态：后端不回显明文，所以只能是"已配置 / 未配置 / 未知"。 */
export type SecretState = 'configured' | 'empty' | 'unknown';

export interface OptionsSnapshot {
  options: OptionMap;
  secrets: Record<string, SecretState>;
}

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

export class SettingsApiError extends Error {
  status: number | undefined;
  /** 'demo-blocked'：演示模式下拒绝伪造的外部动作（发信/支付/OAuth 发现等） */
  code: string | undefined;
  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'SettingsApiError';
    this.status = status;
    this.code = code;
  }
}

export type GroupId =
  | 'site'
  | 'auth'
  | 'billing'
  | 'models'
  | 'request-policies'
  | 'security'
  | 'content'
  | 'operations';

/** 与原版 rc.52 auth/custom-oauth/types.ts 字段一致 */
export interface CustomOAuthProvider {
  id: number;
  name: string;
  slug: string;
  icon: string;
  enabled: boolean;
  client_id: string;
  /** 只写：读取时永远为空；留空 = 不修改 */
  client_secret?: string;
  /** 前端推断：后端是否已保存 secret（后端列表不保证提供） */
  has_secret?: boolean;
  authorization_endpoint: string;
  token_endpoint: string;
  user_info_endpoint: string;
  scopes: string;
  /** 用户字段映射（支持 a.b.c 路径） */
  user_id_field: string;
  username_field: string;
  display_name_field: string;
  email_field: string;
  well_known: string;
  /** 0 = 自动，1 = 参数（body），2 = Header（Basic Auth） */
  auth_style: number;
  /** 访问策略表达式（JSON 文本，空 = 不限制） */
  access_policy: string;
  access_denied_message: string;
}

/** POST /api/custom-oauth-provider/discovery 返回的 data.discovery */
export interface OidcDiscovery {
  issuer?: string;
  authorization_endpoint?: string;
  token_endpoint?: string;
  userinfo_endpoint?: string;
  scopes_supported?: string[];
}

/* ---------- passkey 域名两段式（PUT /api/option/passkey/domains） ---------- */

export interface PasskeyDomainChange {
  rp_id: string;
  legacy_rp_ids: string;
  origins: string;
  previous_rp_id: string;
  effective_rp_id: string;
  removed_rp_ids: string[];
  affected_credentials: number;
  unknown_credentials: number;
  confirmation_required: boolean;
  removal_confirmation: string;
}

export interface PasskeyDomainsRequest {
  rp_id: string;
  /** 逗号分隔 */
  legacy_rp_ids: string;
  /** 逗号分隔 */
  origins: string;
  preview: boolean;
  removal_confirmation?: string;
}

/** ok=false：后端 409 要求确认（change 中带 removal_confirmation） */
export type PasskeyDomainsResult = { ok: true; change: PasskeyDomainChange } | { ok: false; change: PasskeyDomainChange; message: string };

export interface PaymentComplianceInfo {
  confirmed: boolean;
  terms_version: string;
  confirmed_at: number;
  confirmed_by: number;
}

/* ---------- 上游倍率同步（/api/ratio_sync/*） ---------- */

export interface UpstreamChannel {
  id: number;
  name: string;
  base_url: string;
  status: number;
  type?: number;
}

export interface UpstreamConfig {
  id: number;
  name: string;
  base_url: string;
  endpoint: string;
}

export type RatioType =
  | 'model_ratio'
  | 'completion_ratio'
  | 'cache_ratio'
  | 'create_cache_ratio'
  | 'image_ratio'
  | 'audio_ratio'
  | 'audio_completion_ratio'
  | 'model_price'
  | 'billing_mode'
  | 'billing_expr';

export interface RatioDifference {
  current: number | string | null;
  upstreams: Record<string, number | string | 'same'>;
  confidence: Record<string, boolean>;
}

export type PricingSyncValues = Partial<Record<RatioType, number | string>>;

export interface UpstreamRatiosResult {
  differences: Record<string, Partial<Record<RatioType, RatioDifference>>>;
  prices: Record<string, { current: PricingSyncValues; upstreams: Record<string, PricingSyncValues> }>;
  test_results: { name: string; status: 'success' | 'error'; error?: string }[];
}

export interface FetchUpstreamRatiosRequest {
  upstreams: UpstreamConfig[];
  timeout: number;
  include_unchanged?: boolean;
}

/** GET /api/option/channel_affinity_cache（原版 channel-affinity/types.ts CacheStats） */
export interface AffinityCacheStats {
  enabled: boolean;
  total: number;
  unknown: number;
  by_rule_name: Record<string, number>;
  cache_capacity: number;
  cache_algo: string;
}

/** GET /api/performance/logs（原版 maintenance/server-log-files.tsx ServerLogInfo） */
export interface ServerLogInfo {
  enabled: boolean;
  log_dir: string;
  file_count: number;
  total_size: number;
  oldest_time?: string;
  newest_time?: string;
}

/** DELETE /api/performance/logs?mode=&value= 的结果 */
export interface ServerLogCleanupResult {
  deleted_count: number;
  freed_bytes: number;
}

export type SystemTaskStatus = 'pending' | 'running' | 'succeeded' | 'failed' | string;

/** POST /api/system-task/log-cleanup 返回的后台任务（原版 system-settings/types.ts LogCleanupTask） */
export interface LogCleanupTask {
  id: number;
  task_id: string;
  type: string;
  status: SystemTaskStatus;
  payload?: { target_timestamp: number; batch_size: number };
  state?: { total: number; processed: number; progress: number; remaining: number };
  result?: { deleted_count: number };
  error?: string;
  created_at: number;
  updated_at: number;
}

/** GET /api/performance/stats（原版 maintenance/performance-section.tsx PerformanceStats） */
export interface PerformanceStats {
  cache_stats?: {
    current_disk_usage_bytes: number;
    disk_cache_max_bytes: number;
    active_disk_files: number;
    disk_cache_hits: number;
    current_memory_usage_bytes: number;
    active_memory_buffers: number;
    memory_cache_hits: number;
  };
  disk_space_info?: { total: number; free: number; used: number; used_percent: number };
  memory_stats?: { alloc: number; total_alloc: number; sys: number; num_gc: number; num_goroutine: number };
  disk_cache_info?: { path: string; file_count: number; total_size: number };
  config?: { is_running_in_container: boolean };
}

/** 版本检查结果：原版由浏览器直接读取上游发行列表（无后端端点） */
export interface UpdateCheckResult {
  current: string;
  latest: string;
  has_update: boolean;
  prerelease: boolean;
  changelog: string;
  published_at: string;
  release_url: string;
}

/* ---------- 版本化模型定价（/api/option/model_pricing，rc.52 model-pricing/api.ts） ---------- */

/** 单个模型的定价值；billing_setting.plugin_billing_expr 为 { 插件键: 表达式 } */
export type PricingValues = Record<string, number | string | Record<string, string>>;

export interface PricingUsageField {
  type?: string;
  description?: unknown;
  [k: string]: unknown;
}

export interface ModelPricingPluginVariant {
  plugin_key: string;
  plugin_name: string;
  icon?: string;
  usage_schema: Record<string, PricingUsageField>;
  configured: string;
  effective: string;
  compatible: boolean;
  relay?: boolean;
  stale?: boolean;
}

export interface ModelPricingEntry {
  model_name: string;
  /** sha256(configured)；保存时作为 expected_version 做冲突检查 */
  version: string;
  configured: PricingValues;
  effective: PricingValues;
  plugin_variants?: ModelPricingPluginVariant[];
  usage_schema?: Record<string, PricingUsageField>;
}

export interface ModelPricingSnapshot {
  entries: ModelPricingEntry[];
  /** 11 张定价表的完整 JSON 文本（含内置表达式作为显示默认值） */
  options: Record<string, string>;
  empty_version: string;
}

export interface ModelPricingChange {
  model_name: string;
  expected_version: string;
  pricing: PricingValues;
  reset?: boolean;
}

/** GET /api/option/model_pricing/issues */
export interface ModelPricingIssue {
  model_name: string;
  plugin_key: string;
  plugin_name: string;
  reason: 'unconfigured' | 'incompatible' | 'stale';
}

/* ---------- Waffo Pancake 绑定（/api/option/waffo-pancake/*） ---------- */

export interface PancakeProduct {
  id: string;
  name: string;
  status: string;
}

export interface PancakeStore {
  id: string;
  name: string;
  status: string;
  prodEnabled: boolean;
  onetimeProducts: PancakeProduct[];
}

export interface PancakePairResult {
  store_id: string;
  store_name: string;
  product_id: string;
  product_name: string;
}

/** 凭据留空 = 由后端回落到已保存的凭据 */
export interface PancakeCreds {
  merchantId: string;
  privateKey: string;
}

export interface UpdateCheckOptions {
  /** false = 只考虑正式版（KBQ 本地偏好；原版总是包含预发布） */
  includePrerelease?: boolean;
}

export interface EndpointSpec {
  method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'PATCH';
  path: string;
  /** 是否已在原版源码契约中核实（CONTRACT-NOTES）；false 表示按原版行为推断，待联调 */
  verified: boolean;
  note?: string;
}
