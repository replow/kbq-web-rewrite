import type { EndpointSpec } from './types';

/**
 * 密钥字段判定。
 * 原版后端 GET /api/option/ 会跳过以 Token / Secret / Key 结尾的键（不回显），
 * 这里在前端再做一层防御：即使后端误返回，也绝不渲染其值。
 */
const SECRET_SUFFIXES = ['Token', 'Secret', 'Key', '.client_secret', '.api_key', '_secret', '_token', 'ApiKey', 'Password', 'private_key', 'api_key'];

/** 以 Key 结尾但并不是密钥的公开键（例如 Turnstile 的 site key 是公开值） */
const PUBLIC_KEY_EXCEPTIONS = new Set(['TurnstileSiteKey']);

export function isSecretKey(key: string): boolean {
  if (PUBLIC_KEY_EXCEPTIONS.has(key)) return false;
  return SECRET_SUFFIXES.some((s) => key.endsWith(s));
}

/** 全模块显式声明的只写字段（用于 MANIFEST 与验收逐项核对） */
export const SECRET_KEYS = [
  'GitHubClientSecret',
  'discord.client_secret',
  'oidc.client_secret',
  'TelegramBotToken',
  'LinuxDOClientSecret',
  'WeChatServerToken',
  'TurnstileSecretKey',
  'EpayKey',
  'StripeApiSecret',
  'StripeWebhookSecret',
  'CreemApiKey',
  'CreemWebhookSecret',
  'WaffoApiKey',
  'WaffoWebhookSecret',
  // settings-a（auth / billing / models，按 rc.52 controller/option.go 敏感后缀核对）
  'telegram.client_secret',
  'payment_setting.epay_merchant_private_key',
  'WaffoPrivateKey',
  'WaffoSandboxApiKey',
  'WaffoSandboxPrivateKey',
  'WaffoPancakePrivateKey',
  'model_deployment.ionet.api_key',
  'SMTPToken',
  'WorkerValidKey',
  // settings-b（operations/email：Resend 渠道）
  'ResendApiKey',
] as const;

/** 统一路由前缀（与原版 /system-settings/<group>/<section> 一致） */
export const SETTINGS_BASE = '/system-settings';

/**
 * 本模块全部网络端点。verified=true 表示 CONTRACT-NOTES 中有源码证据；
 * false 表示按原版功能推断，需主工程联调确认后再打开 live 写入。
 */
export const ENDPOINTS: Record<string, EndpointSpec> = {
  listOptions: { method: 'GET', path: '/api/option/', verified: true },
  putOption: { method: 'PUT', path: '/api/option/', verified: true, note: 'body {key,value}，一次一个键' },
  passkeyDomains: { method: 'PUT', path: '/api/option/passkey/domains', verified: true, note: 'body {rp_id,legacy_rp_ids,origins(逗号分隔),preview,removal_confirmation?}；409 + data=PasskeyDomainChange 需确认（controller/option.go UpdatePasskeyDomains）' },
  paymentCompliance: { method: 'POST', path: '/api/option/payment_compliance', verified: true, note: 'body {confirmed:true}' },
  customOAuthList: { method: 'GET', path: '/api/custom-oauth-provider/', verified: true, note: 'rc.52 auth/custom-oauth/api.ts' },
  customOAuthSave: { method: 'POST', path: '/api/custom-oauth-provider/', verified: true, note: '新建' },
  customOAuthUpdate: { method: 'PUT', path: '/api/custom-oauth-provider/:id', verified: true, note: '更新' },
  customOAuthDelete: { method: 'DELETE', path: '/api/custom-oauth-provider/:id', verified: true },
  customOAuthDiscovery: { method: 'POST', path: '/api/custom-oauth-provider/discovery', verified: true, note: 'body {well_known_url}，后端代取' },
  ratioSyncChannels: { method: 'GET', path: '/api/ratio_sync/channels', verified: true, note: 'rc.52 system-settings/api.ts' },
  ratioSyncFetch: { method: 'POST', path: '/api/ratio_sync/fetch', verified: true, note: 'body {upstreams:[{id,name,base_url,endpoint}],timeout,include_unchanged}' },
  ioNetTestConnection: { method: 'POST', path: '/api/deployments/settings/test-connection', verified: true, note: 'body {api_key?}（空 = 用已保存 Key）→ data {hardware_count,total_available}；adapter.testIoNetConnection' },
  modelPricingGet: { method: 'GET', path: '/api/option/model_pricing', verified: true, note: 'data={entries:[{model_name,version,configured,effective,plugin_variants?}],options,empty_version}（model/model_pricing_config.go GetModelPricingSnapshot）' },
  modelPricing: { method: 'PATCH', path: '/api/option/model_pricing', verified: true, note: 'body {changes:[{model_name,expected_version,pricing,reset?}]}；版本不符 → HTTP 409 "model pricing changed; reload before saving"' },
  modelPricingIssues: { method: 'GET', path: '/api/option/model_pricing/issues', verified: true, note: 'data=[{model_name,plugin_key,plugin_name,reason}]' },
  enabledModels: { method: 'GET', path: '/api/channel/models_enabled', verified: true, note: 'data=string[]（channels/api.ts getEnabledModels）；用于「未定价模型」页签' },
  pancakeCatalog: { method: 'GET', path: '/api/option/waffo-pancake/catalog', verified: true, note: '?merchant_id=&private_key=（都空 = 用已保存凭据）；响应 {message:"success",data:{stores}}，无 success 字段' },
  pancakePair: { method: 'POST', path: '/api/option/waffo-pancake/pair', verified: true, note: 'body {merchant_id,private_key,return_url}；失败 {message:"error",data:{error,orphan_store?,store_id?}}' },
  pancakeSave: { method: 'POST', path: '/api/option/waffo-pancake/save', verified: true, note: 'body {merchant_id,private_key,return_url,store_id,product_id}；唯一写入 Pancake 选项的端点' },
  affinityCache: { method: 'GET', path: '/api/option/channel_affinity_cache', verified: true, note: 'router/api-router.go:226；data=CacheStats' },
  affinityCacheClear: { method: 'DELETE', path: '/api/option/channel_affinity_cache', verified: true, note: '?all=true 或 ?rule_name=（channel-affinity/api.ts）' },
  testEmail: { method: 'POST', path: '（rc.52 无此端点）', verified: true, note: '原版无测试发信接口；adapter 诚实拒绝' },
  logCleanup: { method: 'POST', path: '/api/system-task/log-cleanup', verified: true, note: '?target_timestamp=<unix>，返回后台任务' },
  systemTask: { method: 'GET', path: '/api/system-task/:id', verified: true },
  systemTaskCurrent: { method: 'GET', path: '/api/system-task/current', verified: true, note: '?type=log_cleanup' },
  serverLogFiles: { method: 'GET', path: '/api/performance/logs', verified: true, note: 'data=ServerLogInfo' },
  serverLogClear: { method: 'DELETE', path: '/api/performance/logs', verified: true, note: '?mode=by_count|by_days&value=N' },
  perfStats: { method: 'GET', path: '/api/performance/stats', verified: true },
  perfCacheClear: { method: 'DELETE', path: '/api/performance/disk_cache', verified: true },
  perfResetStats: { method: 'POST', path: '/api/performance/reset_stats', verified: true },
  perfGc: { method: 'POST', path: '/api/performance/gc', verified: true },
  requestPolicy: { method: 'PATCH', path: '/api/option/request_policy', verified: true, note: '原版 routing/health 批量保存 body {options}；本模块改用 PUT /api/option/ 逐键写（后端 UpdateOption 同样接受这些键）' },
  updateCheck: { method: 'GET', path: 'https://api.github.com/repos/QuantumNous/new-api/releases?per_page=100', verified: true, note: '原版 system-update/api.ts 由浏览器直连上游发行列表，无后端端点' },
};
