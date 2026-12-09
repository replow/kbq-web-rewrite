/**
 * Opus-Admin 模块：领域类型。
 * 字段名尽量与 new-api v1.0.0-rc.52 后端 JSON 保持一致（snake_case），
 * 未经真实联调的字段在 MANIFEST.md 标记 unverified。
 */

export const ROLE_GUEST = 0;
export const ROLE_USER = 1;
export const ROLE_ADMIN = 10;
export const ROLE_SUPER_ADMIN = 100;

export type AdminMode = 'demo' | 'live';

/** 后端统一包络 */
export interface Envelope<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface ListQuery {
  page: number;
  pageSize: number;
  keyword?: string;
  [k: string]: string | number | boolean | undefined;
}

/* ---------------- Channels ---------------- */
export type ChannelStatus = 1 | 2 | 3; // 1 启用 2 手动禁用 3 自动禁用

export interface Channel {
  id: number;
  name: string;
  type: number; // 供应商类型 id
  status: ChannelStatus;
  group: string; // 逗号分隔
  models: string; // 逗号分隔
  tag: string;
  priority: number;
  weight: number;
  base_url: string;
  /** 只写字段：列表/详情永不回传明文，仅给出是否已配置与 key 数量 */
  key_configured: boolean;
  key_count: number;
  multi_key_mode?: 'random' | 'polling';
  model_mapping: string; // JSON 字符串
  status_code_mapping: string;
  param_override: string;
  header_override: string;
  test_model: string;
  auto_ban: boolean;
  remark: string;
  balance: number; // 上游余额（USD）
  balance_updated_time: number;
  response_time: number; // ms
  test_time: number;
  used_quota: number;
  created_time: number;
  plugin_key?: string; // 插件渠道
  /** 原版 setting 列（ChannelSettings JSON 原文，含 pass_through_body_enabled） */
  setting_raw?: string;
  /** 原版 settings 列（ChannelOtherSettings JSON 原文，含 advanced_custom / upstream_model_update_*） */
  settings_raw?: string;
  /** 解析自 setting.pass_through_body_enabled */
  pass_through_body?: boolean;
  /** 解析自 settings.advanced_custom（格式化 JSON 文本，仅类型 58） */
  advanced_custom?: string;
}

export interface ChannelDraft {
  /** 请求体透传（写入 setting.pass_through_body_enabled）；undefined = 不修改 */
  pass_through_body?: boolean;
  /** 高级自定义路由 JSON（写入 settings.advanced_custom，仅类型 58）；undefined = 不修改 */
  advanced_custom?: string;
  /** 编辑时原样携带的 setting / settings 原文，供合并写入 */
  setting_raw?: string;
  settings_raw?: string;
  id?: number;
  name: string;
  type: number;
  group: string;
  models: string;
  tag: string;
  priority: number;
  weight: number;
  base_url: string;
  /** 新建时必填；编辑时留空表示不修改 */
  key: string;
  key_input_mode: 'append' | 'replace';
  multi_key_mode: 'random' | 'polling';
  model_mapping: string;
  status_code_mapping: string;
  param_override: string;
  header_override: string;
  test_model: string;
  auto_ban: boolean;
  remark: string;
  status: ChannelStatus;
}

export interface ChannelTestResult {
  ok: boolean;
  time_ms: number;
  message: string;
  simulated: boolean;
}

export interface ProviderType {
  id: number;
  name: string;
  category: 'builtin' | 'plugin' | 'gateway' | 'custom';
  defaultBaseUrl?: string;
}

/** 渠道优先级拖拽排序（对齐 rc.52 features/channels/lib/channel-priority-order.ts） */
export type PriorityPosition = 'before' | 'after' | 'same';
export interface PriorityChange { id: number; previous: number | null; priority: number | null }
export interface PriorityOrder { revision: string; items: { id: number; priority: number | null }[]; changes: PriorityChange[] }
export interface PriorityMove { revision: string; id?: number; target_id?: number; position?: PriorityPosition; preview?: boolean; restore?: PriorityChange[] }

/** 插件登录步骤（对齐 rc.52 features/channels/lib/plugin-login.ts 的 StepView） */
export interface PluginLoginField { name: string; label?: string | Record<string, string> | null; type: 'text' | 'password' | 'textarea'; required?: boolean; placeholder?: string | Record<string, string> | null; description?: string | Record<string, string> | null }
export interface PluginCredentialSummary { index: number; label?: string; account_id?: string; expires_at?: number; needs_login?: boolean }
export type PluginLoginStep =
  | { type: 'redirect'; url: string }
  | { type: 'paste'; url: string; hint?: string | Record<string, string> | null }
  | { type: 'device'; user_code: string; verification_uri: string; verification_uri_complete?: string; interval?: number; expires_at?: number }
  | { type: 'pending'; interval?: number }
  | { type: 'fields'; fields: PluginLoginField[] }
  | { type: 'done'; credential?: PluginCredentialSummary };
export type PluginLoginInput = { callback_url: string } | { fields: Record<string, string> } | { poll: true };
export interface PluginLoginStart { flow: string; step: PluginLoginStep }

/* ---- 渠道运维（gap-channels，对齐 rc.52 features/channels/types.ts 与 api.ts） ---- */
/** 多 Key 单项状态：1 启用 2 手动禁用 3 自动禁用；key_preview 为服务端掩码 */
export interface MultiKeyItem { index: number; status: 1 | 2 | 3; disabled_time?: number; reason?: string; key_preview?: string }
export interface MultiKeyStatus {
  keys: MultiKeyItem[]; total: number; page: number; page_size: number; total_pages: number;
  enabled_count: number; manual_disabled_count: number; auto_disabled_count: number;
}
export type MultiKeyAction = 'enable_key' | 'disable_key' | 'delete_key' | 'enable_all_keys' | 'disable_all_keys' | 'delete_disabled_keys';
/** GET /api/channel/update_balance → 系统任务；task 轮询 /update_balance/task/:id */
export interface BalanceTask { task_id: string; status: 'pending' | 'running' | 'succeeded' | 'failed'; total?: number; processed?: number; error?: string }
export interface BalanceAllStart { started: boolean; task_id?: string; status?: string; simulated: boolean; message?: string }
/** GET /api/channel/:id/codex/usage 等：upstream_status 与 data 在包络顶层 */
export interface CodexResult { upstream_status?: number; data: Record<string, unknown>; message?: string }
/** upstream_updates/detect */
export interface UpstreamDiff { add_models: string[]; remove_models: string[] }
/** upstream_updates/apply */
export interface UpstreamApplyResult { added_models: string[]; removed_models: string[]; remaining_models: string[]; remaining_remove_models: string[] }
export interface UpstreamApplyAllResult { processed_channels: number; added_models: number; removed_models: number; failed_channel_ids: number[] }
/** GET /api/channel/:id/{vllm|sglang}/status（rc.52 lib/inference-status.ts） */
export interface InferenceMetric { name: string; labels: Record<string, string>; value: number }
export interface InferenceStatus {
  sampled_at: number; endpoints: Record<string, { status: number; error?: string }>; version: string;
  models: { id: string; root: string; max_model_len: number | null }[]; metrics: InferenceMetric[]; raw_metrics: string;
}

/* ---------------- Models（rc.52 features/models/types.ts：Model / Vendor / Deployment）---------------- */
export interface ModelMeta {
  id: number;
  model_name: string;
  description: string;
  icon: string;
  tags: string; // 逗号分隔能力标签
  vendor_id: number | null;
  /** 原版 Model 的 endpoints（JSON 字符串），可空 */
  endpoints?: string;
  /** KBQ 扩展字段：原版后端无此列，live 模式不提交、读取为 0 */
  context_length: number;
  /** KBQ 扩展字段：同上 */
  max_output: number;
  status: 0 | 1;
  /** KBQ 扩展字段：原版定价在系统设置 · 模型定价维护，live 模式不提交、读取为 null */
  price_override: { input: number; output: number; cache?: number } | null;
  name_rule: 0 | 1 | 2 | 3; // 精确/前缀/包含/后缀
  /** 原版为 0/1 数字，live 适配器转换 */
  sync_official: boolean;
  /** 原版为 BoundChannel[]，live 适配器取长度 */
  bound_channels: number;
  enable_groups: string[];
  created_time: number;
  updated_time: number;
}

export interface ModelDeleteOptions { remove_from_channels?: boolean; remove_pricing?: boolean }
export interface ModelDeleteResult { deleted_count: number; updated_channels: number }
export interface ModelSyncResult { created: number; updated: number; skipped: number; created_vendors: number; simulated: boolean }

export interface Vendor {
  id: number;
  name: string;
  description: string;
  icon: string;
  status: 0 | 1;
  /** KBQ 扩展：原版无排序列，live 读取时按返回顺序编号 */
  sort: number;
  model_count: number;
  created_time: number;
  /** 原版 Vendor.version（乐观并发），编辑时原样回传 */
  version?: string;
  updated_time?: number;
}

/* ---- 模型运维（gap-channels，对齐 rc.52 features/models/{types,api,vendor-api}.ts） ---- */
export type MetadataSyncField = 'description' | 'icon' | 'tags' | 'vendor' | 'endpoints' | 'name_rule' | 'status';
export interface MetadataSyncCandidate {
  model_name: string;
  kind: 'create' | 'update' | 'unchanged' | 'blocked' | 'missing_upstream' | 'missing_vendor';
  scope?: 'site' | 'catalog';
  record_version: string;
  fields: { field: MetadataSyncField; local: string | number; upstream: string | number }[];
  vendor_to_create?: string;
}
export interface MetadataSyncPreview { source: { locale: string; version: string; models_url?: string; vendors_url?: string }; candidates: MetadataSyncCandidate[]; simulated: boolean }
export interface MetadataSyncSelection { model_name: string; record_version: string; create: boolean; fields: MetadataSyncField[] }
export interface MetadataSyncResult { created_models: string[]; updated_models: number; created_vendors: string[]; simulated: boolean }
/** GET /api/models/square_usage?days */
export interface ModelSquareUsage { model_name: string; icon?: string; vendor_name?: string; requests: number; tokens: number }
/** 系统选项 model_square_setting.*（仅超管可写） */
export interface SquareOrder { mode: 'manual' | 'usage' | 'mixed'; metric: 'tokens' | 'requests'; days: number; models: string[] }
/** /api/prefill_group */
export type PrefillType = 'model' | 'tag' | 'endpoint';
export interface PrefillGroup { id: number; name: string; type: PrefillType; items: string[]; description: string }
/** /api/vendors/operations(/preview) */
export interface VendorOperation { action: 'assign' | 'merge' | 'delete'; vendor_ids?: number[]; model_ids?: number[]; target_vendor_id?: number; expected_version?: string }
export interface VendorOperationPreview {
  action: VendorOperation['action']; sources: { id: number; name: string }[]; target: { id: number; name: string } | null;
  models: { id: number; model_name: string; vendor_name: string }[]; version: string; simulated?: boolean;
}
export interface VendorOperationResult { updated_models: number[]; deleted_vendors: number[] }
/** GET /api/deployments/:id/containers */
export interface DeploymentContainer { container_id: string; status?: string; public_url?: string }

export type DeploymentStatus = 'running' | 'pending' | 'stopped' | 'failed' | 'expired';

export interface Deployment {
  id: string;
  name: string;
  /** 镜像地址（原版 registry_config.image_url）；列表接口可能不返回，则为空 */
  model: string;
  provider: string; // e.g. io.net
  hardware: string; // 原版 brand_name + hardware_name
  gpu_count: number; // 原版 hardware_quantity
  replicas: number;
  region: string;
  status: DeploymentStatus;
  /** 原版原始状态文本（未归一化） */
  status_text?: string;
  endpoint: string;
  hourly_cost: number; // USD；原版列表不返回时为 0
  expires_at: number; // 原版不返回绝对到期时间时为 0，见 time_remaining
  /** 原版 time_remaining，例如 "2 hour 15 minutes" */
  time_remaining?: string;
  /** 原版 completed_percent（0–100） */
  completed_percent?: number;
  created_time: number;
  env_keys: string[]; // 仅键名，值只写
}

export interface EnvPair { key: string; value: string }
/** GET /api/deployments/settings → data.enabled */
export interface DeploymentSettings { enabled: boolean; message?: string }
/** GET /api/deployments/hardware-types → data.hardware_types[] */
export interface DeploymentHardware { id: string; label: string; max_gpus: number }
/** GET /api/deployments/available-replicas?hardware_id&gpu_count → data.replicas[] 去重后的位置 */
export interface DeploymentLocation { id: string; name: string }
/** 对应原版 POST /api/deployments/ 的表单（适配器转为 resource_private_name / container_config / registry_config） */
export interface DeploymentCreateInput {
  name: string;
  image_url: string;
  traffic_port: number;
  hardware_id: string;
  gpu_count: number;
  location_ids: string[];
  replicas: number;
  hours: number;
  env: EnvPair[];
  secret_env: EnvPair[];
  registry_username?: string;
  registry_secret?: string;
}
/** 对应原版 PUT /api/deployments/:id（原版不支持改副本数） */
export interface DeploymentConfigInput {
  env: EnvPair[];
  secret_env: EnvPair[];
  image_url?: string;
  traffic_port?: number;
}

/* ---------------- Users ---------------- */
export type UserStatus = 1 | 2 | -1; // 1 正常 2 封禁 -1 已删除（原版 USER_STATUS.DELETED，DeletedAt 非空）

/** 原版内置第三方绑定类型（DELETE /api/user/:id/bindings/:type 的 :type） */
export type BindingType = 'email' | 'github' | 'discord' | 'wechat' | 'oidc' | 'telegram' | 'linuxdo';
/** 绑定类型 → AdminUser 上的原版字段名（web/src/features/users/components/dialogs/user-binding-dialog.tsx） */
export const BINDING_FIELDS: { type: BindingType; field: 'email' | 'github_id' | 'discord_id' | 'wechat_id' | 'oidc_id' | 'telegram_id' | 'linux_do_id'; label: string }[] = [
  { type: 'email', field: 'email', label: '邮箱' },
  { type: 'github', field: 'github_id', label: 'GitHub' },
  { type: 'discord', field: 'discord_id', label: 'Discord' },
  { type: 'wechat', field: 'wechat_id', label: '微信' },
  { type: 'oidc', field: 'oidc_id', label: 'OIDC' },
  { type: 'telegram', field: 'telegram_id', label: 'Telegram' },
  { type: 'linuxdo', field: 'linux_do_id', label: 'LinuxDO' },
];

export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  email: string;
  role: number;
  status: UserStatus;
  group: string;
  quota: number;
  used_quota: number;
  request_count: number;
  aff_code: string;
  inviter_id: number;
  remark: string;
  /** 以下两项原版列表不返回，仅演示数据提供；live 下缺省为 false / 0 */
  has_2fa: boolean;
  passkey_count: number;
  /* 原版内置绑定字段（空字符串或缺省 = 未绑定） */
  github_id?: string;
  discord_id?: string;
  oidc_id?: string;
  wechat_id?: string;
  telegram_id?: string;
  linux_do_id?: string;
  /** 原版字段为 created_at / last_login_at，live 适配器归一化到下列字段 */
  created_time: number;
  last_login_time: number;
  /** 管理员权限矩阵（仅 GET /api/user/:id 返回；列表不返回） */
  admin_permissions?: AdminPermissionMatrix;
}

/* ---- 管理员权限矩阵（rc.52 web/src/lib/admin-permissions.ts + service/authz） ---- */
/** resource → action → 是否授予 */
export type AdminPermissionMatrix = Record<string, Record<string, boolean>>;
export interface PermissionActionDef { action: string; label_key: string; description_key: string }
export interface PermissionResourceDef { resource: string; label_key: string; actions: PermissionActionDef[] }
export interface PermissionRoleDef { key: string; name: string; built_in: boolean; superuser: boolean; grants: AdminPermissionMatrix }
/** GET /api/authz/catalog → data */
export interface PermissionCatalog { resources: PermissionResourceDef[]; roles: PermissionRoleDef[] }

/** GET /api/user/:id/oauth/bindings（rc.52 lib/oauth.ts CustomOAuthBinding） */
export interface CustomOAuthBinding {
  provider_id: number;
  provider_name: string;
  provider_slug: string;
  provider_icon: string;
  provider_user_id: string;
}

export interface UserDraft {
  id?: number;
  username: string;
  display_name: string;
  password: string; // 只写
  role: number;
  group: string;
  remark: string;
  /** 目标为管理员且已加载权限目录时提交完整矩阵；未改动时页面不传（避免无谓的安全验证） */
  admin_permissions?: AdminPermissionMatrix;
}

/* ---------------- Redemption ---------------- */
export type RedemptionStatus = 1 | 2 | 3; // 1 未使用 2 已禁用 3 已使用

export interface Redemption {
  id: number;
  name: string;
  /** 兑换码属于敏感数据：仅在生成当次完整展示，列表中掩码 */
  key_masked: string;
  status: RedemptionStatus;
  quota: number;
  created_time: number;
  redeemed_time: number;
  used_user_id: number;
  expired_time: number; // 0 = 永不过期
}

/* ---------------- Subscriptions ---------------- */
/** 与 rc.52 web/src/features/subscriptions/types.ts subscriptionPlanSchema 对齐 */
export type PlanDurationUnit = 'year' | 'month' | 'day' | 'hour' | 'custom';
export type PlanResetPeriod = 'never' | 'daily' | 'weekly' | 'monthly' | 'custom';

export interface SubscriptionPlan {
  id: number;
  title: string;
  subtitle: string;
  price_amount: number; // 0–9999（后端校验）
  currency: string; // 后端创建时固定写 USD
  duration_unit: PlanDurationUnit;
  duration_value: number;
  custom_seconds: number; // duration_unit=custom 时生效
  total_amount: number; // 套餐内额度（quota），0 = 不限
  quota_reset_period: PlanResetPeriod;
  quota_reset_custom_seconds: number; // quota_reset_period=custom 时生效
  enabled: boolean;
  sort_order: number;
  allow_balance_pay: boolean;
  allow_wallet_overflow: boolean;
  max_purchase_per_user: number; // 0 = 不限
  upgrade_group: string;
  downgrade_group: string;
  stripe_price_id: string;
  creem_product_id: string;
  waffo_pancake_product_id: string;
  /** 原版 DTO 不含以下字段：仅演示数据提供 */
  subscriber_count?: number;
  created_time?: number;
}

/** 套餐新建/编辑载荷（live 包装为 { plan: … }） */
export type PlanDraft = Omit<SubscriptionPlan, 'id' | 'subscriber_count' | 'created_time'> & { id?: number };

export interface UserSubscription {
  id: number;
  user_id: number;
  plan_id: number;
  status: 'active' | 'expired' | 'cancelled' | string;
  source?: string; // stripe / creem / waffo / balance / admin …
  amount_used: number;
  amount_total: number;
  start_time: number;
  end_time: number;
  next_reset_time?: number;
  /** 原版不返回，由页面/演示数据补充 */
  username?: string;
  plan_title?: string;
}

/** 原版 SubscriptionResetResult */
export interface SubscriptionResetResult {
  plan_id: number;
  matched_count: number;
  reset_count: number;
  user_count: number;
  advance_reset_time: boolean;
}

/* ---------------- Dashboard users ---------------- */
export interface UserUsageRow {
  user_id: number;
  username: string;
  group: string;
  request_count: number;
  quota: number;
  token_used: number;
  last_active: number;
}

export interface UserGrowthPoint {
  date: string; // YYYY-MM-DD
  new_users: number;
  active_users: number;
}

export interface UserAnalytics {
  rows: UserUsageRow[];
  growth: UserGrowthPoint[];
  totals: { users: number; active: number; requests: number; quota: number };
}

/** GET /api/data/users?start_timestamp&end_timestamp 的行（rc.52 model.GetQuotaDataGroupByUser：按 username + created_at 小时桶聚合） */
export interface UserQuotaData {
  username: string;
  created_at: number;
  count: number;
  quota: number;
  token_used: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
}

/* ---------------- System info（对齐 rc.52 features/system-info/types.ts）---------------- */
export type SystemInstanceStatus = 'online' | 'stale';

export interface SystemInstanceInfo {
  schema_version?: number;
  node?: { name?: string; source?: string; manually_configured?: boolean; should_configure_manually?: boolean };
  role?: { is_master?: boolean };
  runtime?: { version?: string; goos?: string; goarch?: string; started_at?: number };
  host?: { hostname?: string };
  resources?: {
    cpu?: { usage_percent?: number };
    memory?: { usage_percent?: number };
    storage?: { total_bytes?: number; used_bytes?: number; free_bytes?: number; used_percent?: number };
  };
  /** 该节点按同步主题最近一次加载的修订 */
  sync?: Record<string, { revision: number; applied_at: number; error?: string; errors?: Record<string, string> }>;
}

export interface SystemInstance {
  node_name: string;
  status: SystemInstanceStatus;
  stale_after_seconds: number;
  started_at: number;
  last_seen_at: number;
  info?: SystemInstanceInfo;
}

export interface NodeSyncTopicState {
  synced: boolean;
  applied_at: number;
  error: string;
  /** 单项加载失败（如某个插件），按 item key */
  errors: Record<string, string>;
}

export interface NodeSync {
  topics: { topic: string; revision: number; updated_at: number; updated_by: string }[];
  nodes: { node_name: string; online: boolean; topics: Record<string, NodeSyncTopicState> }[];
}

/** rc.52 system-settings/types.ts SystemTask */
export type SystemTaskStatus = 'pending' | 'running' | 'succeeded' | 'failed';

export interface SystemTask {
  id: number;
  task_id: string;
  type: string;
  status: SystemTaskStatus;
  active_key?: string;
  payload?: Record<string, unknown>;
  state?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: string;
  locked_by?: string;
  locked_until?: number;
  created_at: number;
  updated_at: number;
}

/* ---------------- Task plugins（对齐 rc.52 features/task-plugins/types.ts 的页面所需子集）---------------- */
/** 文本或按语言的文本表，如 { en: '...', zh: '...' } */
export type LocalizedText = string | Record<string, string>;

/** 插件包含的部分；旧服务端不返回时：缺 task 视为有 task，其余视为无 */
export interface TaskPluginParts {
  task?: boolean;
  provider?: boolean;
  login?: boolean;
  refresh?: boolean;
  /** 导出了请求处理阶段钩子 */
  transform?: boolean;
}

/** meta.configSchema 的单个字段（网关校验的子集） */
export interface RequestPluginConfigField {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  title: LocalizedText;
  description?: LocalizedText;
  default?: unknown;
  enum?: (string | number)[];
  enumTitles?: LocalizedText[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  /** password = 密钥类字段，只写不回显 */
  format?: 'textarea' | 'keywords' | 'regex' | 'json' | 'url' | 'password';
  items?: RequestPluginConfigField;
  minItems?: number;
  maxItems?: number;
  /** 仅当所列同级字段取值在给定集合内时显示 */
  visibleWhen?: Record<string, (string | number | boolean)[]>;
  properties?: Record<string, RequestPluginConfigField>;
  required?: string[];
}

export interface RequestPluginConfigSchema {
  type: 'object';
  properties: Record<string, RequestPluginConfigField>;
  required?: string[];
}

export interface TaskPluginMeta {
  key: string;
  name: string;
  name_i18n?: LocalizedText;
  version: string;
  apiVersion: number;
  author: { name: string; url?: string };
  description?: Record<string, string>;
  website?: string;
  baseUrl?: string;
  channelTypes?: number[] | null;
  models: string[] | null;
  fetchMode: string;
  configSchema?: RequestPluginConfigSchema;
  scope?: { models?: string[] | null; channelTypes?: number[] | null } | null;
}

export type TaskPluginRuntimeStatus = 'registered' | 'compile_failed' | 'disabled' | 'disabled_fallback' | 'not_registered';

/** GET /api/plugin/task 列表项 */
export interface TaskPluginListItem extends TaskPluginParts {
  meta: TaskPluginMeta;
  /** factory = 内置；override = 自定义；override_over_factory = 自定义覆盖内置 */
  source: 'factory' | 'override' | 'override_over_factory';
  enabled: boolean;
  active: boolean;
  source_hash: string;
  has_icon?: boolean;
  remark: string;
  runtime_status: TaskPluginRuntimeStatus;
  runtime_error?: string;
  factory_meta?: TaskPluginMeta;
  channel_count: number;
  in_flight_count: number;
  skipped_routes?: string[];
  transform_hooks?: string[] | null;
}

/** 一个已上传版本（GET /api/plugin/task/:key/versions） */
export interface TaskPluginRecord {
  id: number;
  key: string;
  api_version: number;
  version: string;
  source: string;
  source_hash: string;
  enabled: boolean;
  active: boolean;
  created_at: number;
  remark: string;
}

/** GET /api/plugin/task/:key[?version=] */
export interface TaskPluginDetail extends TaskPluginParts {
  plugin?: TaskPluginRecord;
  meta: TaskPluginMeta;
  /** 插件 JS 源码 */
  source: string;
  layer: 'factory' | 'override';
  has_icon?: boolean;
  skipped_routes?: string[];
  transform_hooks?: string[] | null;
}

/** 市场源：GET/PUT /api/plugin/task/marketplace/sources（PUT 为整表替换） */
export interface MarketplaceSource {
  name: string;
  index_url: string;
}

export interface MarketplaceIndexVersion {
  version: string;
  /** 相对索引地址解析 */
  path: string;
  sha256?: string;
  minApiVersion?: number;
  kind?: string;
  allowedHosts?: string[];
  baseUrl?: string;
  auth?: string;
  /** 该版本的使用说明 README.md */
  readme?: MarketplaceDocument;
  /** 该版本的更新日志 CHANGELOG.md */
  changelog?: MarketplaceDocument;
}

/** 版本旁列出的文档文件，与 path 一样相对索引地址解析 */
export interface MarketplaceDocumentFile { path: string; sha256?: string; sourceUrl?: string }
/** 英文文件及其翻译（键为规范语言标签，如 zh-CN） */
export interface MarketplaceDocument extends MarketplaceDocumentFile { translations?: Record<string, MarketplaceDocumentFile> }

/** POST /api/plugin/task/:key/dryrun（插件沙箱：服务端执行单个钩子） */
export interface TaskPluginDryRunRequest { hook: string; member?: string; args: unknown[] }

export interface MarketplacePlugin extends TaskPluginParts {
  key: string;
  name: string;
  description?: LocalizedText;
  author?: { login: string; url?: string };
  repo?: string;
  website?: string;
  recommended?: boolean;
  installs30d?: number;
  models?: string[];
  channelTypes?: number[];
  latest: string;
  versions: MarketplaceIndexVersion[];
}

/** 市场索引 JSON（由浏览器从 index_url 读取） */
export interface MarketplaceIndex {
  indexVersion: number;
  name: string;
  plugins: MarketplacePlugin[];
  revoked?: { sha256: string; key?: string; reason?: LocalizedText }[];
}

/** 安装/启用/激活后服务端返回的定价问题提示 */
export interface TaskPluginPricingNotice {
  pricing_issues?: { model: string; message?: string; [k: string]: unknown }[] | null;
}

/** GET /api/task_plugin_options（请求处理页只取 transform=true 的项） */
export interface TaskPluginOption extends TaskPluginParts {
  key: string;
  name: string;
  name_i18n?: LocalizedText | null;
  description?: Record<string, string> | null;
  models: string[];
  channelTypes?: number[] | null;
  optional?: boolean;
  transform_hooks?: string[] | null;
  scope?: { models?: string[] | null; channelTypes?: number[] | null } | null;
  configSchema?: RequestPluginConfigSchema;
  samples?: { name: LocalizedText; lang?: string; format: 'openai' | 'openai_responses' | 'claude' | 'gemini'; body: Record<string, unknown>; reply?: string }[] | null;
}

/** 插件运行记录：rc.52 后端无此接口，仅演示数据提供；live 模式诚实拒绝 */
export interface PluginRunRecord {
  id: number;
  plugin_key: string;
  status: 'success' | 'failed';
  started_at: number;
  duration_ms: number;
  message: string;
}

/* ---------------- Request processing（对齐 rc.52 RequestPluginInstance）---------------- */
/** 一个请求处理实例。global / groups 为自身作用范围；渠道通过 id 在渠道侧绑定实例。models 为空 = 所有模型。 */
export interface RequestInstance {
  id: string;
  name: string;
  /** 插件 key */
  plugin: string;
  enabled: boolean;
  global: boolean;
  groups: string[];
  models: string[];
  config: Record<string, unknown>;
  /** 管理员确认过的插件建议范围；设置时实例按插件声明的范围运行 */
  plugin_scope?: { models: string[]; channel_types: number[] } | null;
}

/** POST /api/request_plugin/dry_run 请求体 */
export interface DryRunInput {
  format: 'openai' | 'openai_responses' | 'claude' | 'gemini';
  path?: string;
  model: string;
  group?: string;
  channel_id?: number;
  body: unknown;
  /** 单独运行一个未保存的实例 */
  instance?: RequestInstance;
  reply?: string;
}

export interface DryRunStep {
  instance: string;
  name: string;
  plugin: string;
  stage: string;
  action: string;
  effects: number;
  findings?: { rule: string; category?: string; count: number }[] | null;
  duration_ms: number;
  error?: string;
}

export interface DryRunResult {
  /** 演示态或未真实执行时为 true */
  simulated: boolean;
  rejected: { code: string; message: string; instance: string } | null;
  failed: { instance: string; error: string } | null;
  steps: DryRunStep[] | null;
  body: unknown;
  headers?: { set?: Record<string, string> | null; remove?: string[] | null };
  reasoning_effort?: string;
  reasoning_effort_before?: string;
}

/* ---------------- Plugin OAuth ---------------- */
export interface PluginOAuthResult {
  ok: boolean;
  channel_id?: number;
  message: string;
}
