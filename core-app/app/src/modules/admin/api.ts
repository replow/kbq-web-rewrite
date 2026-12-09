/**
 * Opus-Admin：API 接口定义 + 真实（live）适配器。
 *
 * - AdminApi 是页面唯一依赖的抽象；demoData.ts 提供演示实现，本文件提供 live 实现。
 * - live 实现不自行处理鉴权：HttpFn 由主工程注入（Bearer、401 单飞刷新一次重放、{success,message,data} 解包）。
 *   为防主工程未解包，这里对包络做二次防御：success===false 一律抛错。
 * - 敏感操作按原版 scope 先通过 ProofFn 取一次性 X-Security-Proof（admin.user.create/update/manage/delete/2fa.disable/passkey.reset/binding.clear）；
 *   未注入 ProofFn 时直接抛错，绝不在没有 proof 的情况下发起请求（避免"看似确认、实则假成功"）。调额度原版不要求 proof。
 * - 用户/兑换码/订阅三块已与 rc.52 web/src/features/{users,redemption-codes,subscriptions}/api.ts 及 controller/subscription.go 核对；
 *   原版后端没有的接口（全局订阅列表、删除套餐）live 下返回 LIVE_MISSING_MSG。
 * - ENDPOINTS 中 verified=false 的条目来自契约笔记/路由审计的推断，尚未与 rc.52 后端逐个核对，见 MANIFEST.md。
 */
import type {
  AdminUser, Channel, ChannelDraft, ChannelTestResult, Deployment, DryRunInput, DryRunResult, MarketplaceIndex, MarketplaceIndexVersion, MarketplaceSource,
  MarketplacePlugin, ModelMeta, Paged, PluginOAuthResult, PluginRunRecord, Redemption, RequestInstance,
  SubscriptionPlan, NodeSync, SystemInstance, SystemTask, TaskPluginDetail, TaskPluginListItem, TaskPluginOption, TaskPluginPricingNotice, TaskPluginRecord, UserQuotaData, UserDraft,
  UserSubscription, Vendor, ProviderType, BindingType, PlanDraft, SubscriptionResetResult,
} from './types';
import type { CustomOAuthBinding, PermissionCatalog, TaskPluginDryRunRequest } from './types';
import type {
  DeploymentConfigInput, DeploymentCreateInput, DeploymentHardware, DeploymentLocation, DeploymentSettings, DeploymentStatus,
  ModelDeleteOptions, ModelDeleteResult, ModelSyncResult, PluginLoginInput, PluginLoginStart, PluginLoginStep, PriorityMove, PriorityOrder,
} from './types';
import { createOpsLive, type OpsApi } from './ops-live';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
export interface HttpOptions {
  params?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  /** 对应原站 singleUseAuthorization：带 proof 的请求前取新鲜 access token */
  singleUseAuthorization?: boolean;
}
export type HttpFn = (method: HttpMethod, url: string, opts?: HttpOptions) => Promise<unknown>;
/** 根据 scope 走 /api/verify/methods → /api/verify，返回一次性 proofToken；用户取消时 reject。
 *  context 对应原站 requestVerification 的 context（如 { user_id, action } / { binding_type }），可选。 */
export type ProofFn = (scope: string, context?: Record<string, unknown>) => Promise<string>;

/* ---------- 查询参数 ---------- */
export interface PageReq { page: number; pageSize: number }
export interface ChannelQuery extends PageReq {
  keyword?: string; status?: string; type?: string; group?: string; model?: string; tag?: string;
  sort?: 'priority' | 'id' | 'response_time' | 'balance';
}
export interface ModelQuery extends PageReq { keyword?: string; vendor?: string; status?: string; tag?: string }
export interface VendorQuery extends PageReq { keyword?: string; linked?: 'all' | 'linked' | 'unlinked' }
export interface DeploymentQuery extends PageReq { keyword?: string; status?: string }
export interface UserQuery extends PageReq { keyword?: string; role?: string; group?: string; status?: string }
export interface RedemptionQuery extends PageReq { keyword?: string; status?: string }
export interface UserSubQuery extends PageReq { keyword?: string; plan_id?: string; status?: string }
/** rc.52 GET /api/system-task/list?scope=history&limit&offset&type&status */
export interface TaskHistoryQuery extends PageReq { type?: string; status?: '' | SystemTask['status'] }
export interface RunHistoryQuery extends PageReq { plugin_key?: string; status?: string }

export type UserAction =
  | 'enable' | 'disable' | 'promote' | 'demote' | 'delete'
  | 'reset_2fa' | 'reset_passkey';
/** 原版 QuotaAdjustMode：override = 直接设定为该值 */
export type QuotaAdjustMode = 'add' | 'subtract' | 'override';
/** 原版后端没有的接口：live 下诚实拒绝，页面据此禁用对应入口 */
export const LIVE_MISSING_MSG = '原版后端无此接口';

/** 渠道/模型运维扩展（gap-channels）：接口与 live 实现见 ./ops-live.ts */
export interface AdminApi extends OpsApi {
  readonly mode: 'demo' | 'live';
  /* dashboard */
  /** GET /api/data/users?start_timestamp&end_timestamp（unix 秒；rc.52 dashboard/api.ts getUserQuotaDataByUsers） */
  userAnalytics(q: { start_timestamp: number; end_timestamp: number }): Promise<UserQuotaData[]>;
  /* channels */
  providers(): ProviderType[];
  groups(): Promise<string[]>;
  listChannels(q: ChannelQuery): Promise<Paged<Channel>>;
  saveChannel(d: ChannelDraft): Promise<Channel>;
  copyChannel(id: number): Promise<Channel>;
  deleteChannels(ids: number[]): Promise<void>;
  setChannelStatus(ids: number[], enabled: boolean): Promise<void>;
  setChannelTag(ids: number[], tag: string): Promise<void>;
  /** rc.52 GET /api/channel/test/:id?model；上游失败返回 ok:false（不抛错） */
  testChannel(id: number, model?: string): Promise<ChannelTestResult>;
  updateChannelBalance(id: number): Promise<{ balance: number; simulated: boolean }>;
  /** 直接设定单个渠道优先级：rc.52 PUT /api/channel/ {id, priority} */
  setChannelPriority(id: number, priority: number): Promise<void>;
  /** rc.52 GET /api/channel/priority/order */
  getChannelPriorityOrder(): Promise<PriorityOrder>;
  /** rc.52 POST /api/channel/priority/reorder（PriorityMove，相对 target 前/后/同级） */
  moveChannelPriority(move: PriorityMove): Promise<PriorityOrder>;
  /** 有 id 且未填新密钥：GET /api/channel/fetch_models/:id；否则 POST /api/channel/fetch_models {base_url,type,key,channel_id} */
  fetchUpstreamModels(input: { id?: number; type: number; base_url: string; key?: string }): Promise<string[]>;
  /** rc.52 POST /api/channel/:id/plugin_login {key_index}|{add:true} → {flow, step} */
  startPluginLogin(channelId: number, opts?: { keyIndex?: number | null; add?: boolean }): Promise<PluginLoginStart>;
  /** rc.52 POST /api/channel/:id/plugin_login/continue {flow, input} → step */
  continuePluginLogin(channelId: number, flow: string, input: PluginLoginInput): Promise<PluginLoginStep>;
  /** rc.52 POST /api/channel/plugin_login/callback {plugin, params}（params = 回调页全部 query） */
  completePluginOAuth(key: string, params: Record<string, string>): Promise<PluginOAuthResult>;
  /* models */
  listModels(q: ModelQuery): Promise<Paged<ModelMeta>>;
  saveModel(m: Partial<ModelMeta> & { model_name: string }): Promise<ModelMeta>;
  /** rc.52 PUT /api/models/?status_only=true {id, status} */
  setModelStatus(id: number, status: 0 | 1): Promise<void>;
  /** rc.52 POST /api/models/delete {model_ids, remove_from_channels, remove_pricing} */
  deleteModels(ids: number[], opts?: ModelDeleteOptions): Promise<ModelDeleteResult>;
  /** live：GET sync_upstream/preview → 选择 create（overwrite 时另含 update）候选 → POST sync_upstream */
  syncModels(opts: { overwrite: boolean }): Promise<ModelSyncResult>;
  missingModels(): Promise<string[]>;
  listVendors(q: VendorQuery): Promise<Paged<Vendor>>;
  saveVendor(v: Partial<Vendor> & { name: string }): Promise<Vendor>;
  deleteVendor(id: number): Promise<void>;
  /** 原版无供应商排序接口：live 拒绝（LIVE_MISSING_MSG） */
  reorderVendors(ids: number[]): Promise<void>;
  /** rc.52 GET /api/deployments/settings */
  deploymentSettings(): Promise<DeploymentSettings>;
  /** rc.52 GET /api/deployments/hardware-types */
  deploymentHardware(): Promise<DeploymentHardware[]>;
  /** rc.52 GET /api/deployments/available-replicas?hardware_id&gpu_count（原版从可用副本中取位置） */
  deploymentLocations(hardwareId: string, gpuCount: number): Promise<DeploymentLocation[]>;
  listDeployments(q: DeploymentQuery): Promise<Paged<Deployment>>;
  createDeployment(d: DeploymentCreateInput): Promise<void>;
  renameDeployment(id: string, name: string): Promise<void>;
  extendDeployment(id: string, hours: number): Promise<void>;
  updateDeploymentConfig(id: string, cfg: DeploymentConfigInput): Promise<void>;
  /** 原版无停止接口：live 拒绝（LIVE_MISSING_MSG），页面在 live 下禁用 */
  stopDeployment(id: string): Promise<void>;
  deleteDeployment(id: string): Promise<void>;
  /* users */
  listUsers(q: UserQuery): Promise<Paged<AdminUser>>;
  /** 新建：仅 role≥10 时需 admin.user.create proof；编辑：仅改密码时需 admin.user.update proof */
  saveUser(d: UserDraft): Promise<void>;
  manageUser(id: number, action: UserAction): Promise<void>;
  /** 清除单项内置第三方绑定（admin.user.binding.clear proof） */
  clearUserBinding(id: number, type: BindingType): Promise<void>;
  /** 原子调整额度：POST /api/user/manage {action:'add_quota', mode, value}，原版不要求 proof */
  adjustQuota(id: number, mode: QuotaAdjustMode, value: number): Promise<void>;
  /** GET /api/user/:id（含 admin_permissions） */
  getUser(id: number): Promise<AdminUser>;
  /** GET /api/authz/catalog：权限目录（资源、动作与角色基线） */
  permissionCatalog(): Promise<PermissionCatalog>;
  /** GET /api/user/:id/oauth/bindings：自定义 OAuth 绑定 */
  userOAuthBindings(id: number): Promise<CustomOAuthBinding[]>;
  /** DELETE /api/user/:id/oauth/bindings/:provider_id（admin.user.binding.clear proof，context 含 provider_id） */
  unbindUserOAuth(id: number, providerId: number): Promise<void>;
  /* redemption */
  listRedemptions(q: RedemptionQuery): Promise<Paged<Redemption>>;
  createRedemptions(d: { name: string; quota: number; count: number; expired_time: number }): Promise<string[]>;
  updateRedemption(d: { id: number; name: string; quota: number; expired_time: number }): Promise<void>;
  setRedemptionStatus(ids: number[], enabled: boolean): Promise<void>;
  /** 单个走 DELETE /api/redemption/:id/，多个走 POST /api/redemption/batch；返回删除数 */
  deleteRedemptions(ids: number[]): Promise<number>;
  deleteInvalidRedemptions(): Promise<number>;
  /* subscriptions */
  listPlans(): Promise<SubscriptionPlan[]>;
  savePlan(p: PlanDraft): Promise<void>;
  togglePlan(id: number, enabled: boolean): Promise<void>;
  /** 原版后端无此接口：live 下拒绝 */
  deletePlan(id: number): Promise<void>;
  resetPlanSubscriptions(id: number, advanceResetTime: boolean): Promise<SubscriptionResetResult>;
  /** 全局订阅列表：原版后端无此接口，live 下拒绝；按用户查询请用 userSubscriptions */
  listUserSubscriptions(q: UserSubQuery): Promise<Paged<UserSubscription>>;
  userSubscriptions(userId: number): Promise<UserSubscription[]>;
  /** 作废（invalidate）；返回后端的分组变更提示（若有） */
  cancelUserSubscription(id: number): Promise<string | null>;
  grantSubscription(d: { user_id: number; plan_id: number }): Promise<string | null>;
  /** DELETE /api/subscription/admin/user_subscriptions/:id（硬删除，原版不要求 proof） */
  deleteUserSubscription(id: number): Promise<void>;
  /** POST /api/subscription/admin/users/:id/subscriptions/reset { plan_id, advance_reset_time } */
  resetUserSubscriptions(userId: number, planId: number, advanceResetTime: boolean): Promise<SubscriptionResetResult>;
  /* system info（rc.52 features/system-info/api.ts + system-settings listSystemTasks） */
  listInstances(): Promise<SystemInstance[]>;
  /** GET /api/system-info/sync：各同步主题的最新修订与各节点加载状态（只读，不触发同步） */
  nodeSync(): Promise<NodeSync>;
  /** 返回 deleted_count */
  cleanStaleInstances(): Promise<number>;
  deleteStaleInstance(nodeName: string): Promise<number>;
  taskHistory(q: TaskHistoryQuery): Promise<Paged<SystemTask>>;
  /** 按当前筛选删除已完成任务（保留活动任务与每类最近一次），返回 deleted_count */
  deleteTaskHistory(f: { type?: string; status?: string }): Promise<number>;
  /* task plugins（rc.52 features/task-plugins/api.ts） */
  /** option TaskPluginEnabled：关闭后插件任务与渠道停止，请求处理继续运行 */
  getPluginsEnabled(): Promise<boolean>;
  setPluginsEnabled(enabled: boolean): Promise<void>;
  listPlugins(): Promise<TaskPluginListItem[]>;
  getPlugin(key: string, version?: string): Promise<TaskPluginDetail>;
  pluginVersions(key: string): Promise<TaskPluginRecord[]>;
  /** POST /api/plugin/task { source, remark, icon? }：上传 JS 源码 */
  uploadPlugin(input: { source: string; remark: string; icon?: string }): Promise<TaskPluginDetail>;
  /** 浏览器读取外部 https 地址上的插件源码文本（演示态诚实拒绝） */
  fetchPluginSource(url: string): Promise<string>;
  setPluginStatus(key: string, enabled: boolean, opts?: { cascade?: boolean; force?: boolean }): Promise<TaskPluginPricingNotice | null>;
  activatePluginVersion(key: string, version: string): Promise<TaskPluginPricingNotice | null>;
  deletePluginVersion(key: string, version: string, force?: boolean): Promise<TaskPluginPricingNotice | null>;
  listSources(): Promise<MarketplaceSource[]>;
  /** PUT 整表替换 */
  saveSources(list: MarketplaceSource[]): Promise<MarketplaceSource[]>;
  /** 浏览器读取市场索引 JSON（演示态返回本地示例） */
  fetchMarketplaceIndex(indexUrl: string): Promise<MarketplaceIndex>;
  /** 下载所选版本源码（校验 sha256）后 POST /api/plugin/task，安装即启用；同 key 已安装时即为更新 */
  installMarketplace(input: { indexUrl: string; plugin: MarketplacePlugin; version: MarketplaceIndexVersion; remark?: string }): Promise<TaskPluginDetail>;
  /** 浏览器读取市场文档（README / CHANGELOG），不带凭据、不跟随重定向；404 → null */
  fetchMarketplaceDocument(url: string): Promise<string | null>;
  /** POST /api/plugin/task/:key/dryrun：服务端沙箱执行单个钩子 */
  dryRunPluginHook(key: string, req: TaskPluginDryRunRequest): Promise<unknown>;
  /** rc.52 无插件运行记录接口：live 模式恒拒绝；仅演示态提供 */
  runHistory(q: RunHistoryQuery): Promise<Paged<PluginRunRecord>>;
  clearRunHistory(beforeDays: number): Promise<number>;
  /* request processing（rc.52 整表保存语义：数组顺序 = 运行顺序） */
  /** GET /api/task_plugin_options，过滤 transform=true */
  listRequestPluginOptions(): Promise<TaskPluginOption[]>;
  /** GET /api/channel/models_enabled */
  enabledModels(): Promise<string[]>;
  listRequestInstances(): Promise<RequestInstance[]>;
  /** PUT /api/request_plugin/instances { instances }，返回保存后的完整列表 */
  saveRequestInstances(list: RequestInstance[]): Promise<RequestInstance[]>;
  dryRun(input: DryRunInput): Promise<DryRunResult>;
}

/* ---------- 端点表（live）---------- */
export const ENDPOINTS = {
  dataUsers: { path: '/api/data/users', verified: true },
  /* 渠道 / 模型 / 供应商 / 部署：已与 rc.52 web/src/features/{channels,models}/api.ts 逐条核对（尚未连真实后端联调） */
  channelList: { path: '/api/channel/', verified: true },
  channelItem: { path: '/api/channel/:id', verified: true },
  channelSearch: { path: '/api/channel/search', verified: true },
  channelBatch: { path: '/api/channel/batch', verified: true },
  channelStatusBatch: { path: '/api/channel/status/batch', verified: true },
  channelTest: { path: '/api/channel/test/:id', verified: true },
  channelBalance: { path: '/api/channel/update_balance/:id', verified: true },
  channelPriorityOrder: { path: '/api/channel/priority/order', verified: true },
  channelReorder: { path: '/api/channel/priority/reorder', verified: true },
  channelFetchModels: { path: '/api/channel/fetch_models', verified: true },
  channelFetchModelsById: { path: '/api/channel/fetch_models/:id', verified: true },
  channelCopy: { path: '/api/channel/copy/:id', verified: true },
  channelTag: { path: '/api/channel/batch/tag', verified: true },
  channelPluginLogin: { path: '/api/channel/:id/plugin_login', verified: true },
  channelPluginLoginContinue: { path: '/api/channel/:id/plugin_login/continue', verified: true },
  channelPluginCallback: { path: '/api/channel/plugin_login/callback', verified: true },
  group: { path: '/api/group/', verified: true },
  models: { path: '/api/models/', verified: true },
  modelsSearch: { path: '/api/models/search', verified: true },
  modelsDelete: { path: '/api/models/delete', verified: true },
  modelsSync: { path: '/api/models/sync_upstream', verified: true },
  modelsSyncPreview: { path: '/api/models/sync_upstream/preview', verified: true },
  modelsMissing: { path: '/api/models/missing', verified: true },
  vendors: { path: '/api/vendors/', verified: true },
  vendorsSearch: { path: '/api/vendors/search', verified: true },
  deployments: { path: '/api/deployments/', verified: true },
  deploymentsSearch: { path: '/api/deployments/search', verified: true },
  deploymentsSettings: { path: '/api/deployments/settings', verified: true },
  deploymentsHardware: { path: '/api/deployments/hardware-types', verified: true },
  deploymentsReplicas: { path: '/api/deployments/available-replicas', verified: true },
  user: { path: '/api/user/', verified: true },
  userSearch: { path: '/api/user/search', verified: true },
  userManage: { path: '/api/user/manage', verified: true },
  userDelete: { path: '/api/user/:id/', verified: true },
  userReset2fa: { path: '/api/user/:id/2fa', verified: true },
  userResetPasskey: { path: '/api/user/:id/reset_passkey', verified: true },
  userBinding: { path: '/api/user/:id/bindings/:type', verified: true },
  redemption: { path: '/api/redemption/', verified: true },
  redemptionItem: { path: '/api/redemption/:id/', verified: true },
  redemptionBatch: { path: '/api/redemption/batch', verified: true },
  redemptionInvalid: { path: '/api/redemption/invalid', verified: true },
  redemptionSearch: { path: '/api/redemption/search', verified: true },
  subscriptionPlans: { path: '/api/subscription/admin/plans', verified: true },
  subscriptionPlan: { path: '/api/subscription/admin/plans/:id', verified: true },
  subscriptionPlanReset: { path: '/api/subscription/admin/plans/:id/subscriptions/reset', verified: true },
  subscriptionUserSubs: { path: '/api/subscription/admin/users/:id/subscriptions', verified: true },
  subscriptionInvalidate: { path: '/api/subscription/admin/user_subscriptions/:id/invalidate', verified: true },
  subscriptionUserSub: { path: '/api/subscription/admin/user_subscriptions/:id', verified: true },
  subscriptionUserSubsReset: { path: '/api/subscription/admin/users/:id/subscriptions/reset', verified: true },
  userItem: { path: '/api/user/:id', verified: true },
  userOAuthBindings: { path: '/api/user/:id/oauth/bindings', verified: true },
  authzCatalog: { path: '/api/authz/catalog', verified: true },
  /* 以下系统/插件/请求处理端点已与 rc.52 web/src 前端源码逐条核对（尚未连真实后端联调） */
  instances: { path: '/api/system-info/instances', verified: true },
  staleInstances: { path: '/api/system-info/stale-instances', verified: true },
  nodeSync: { path: '/api/system-info/sync', verified: true },
  systemTaskList: { path: '/api/system-task/list', verified: true },
  systemTaskHistory: { path: '/api/system-task/history', verified: true },
  option: { path: '/api/option/', verified: true },
  pluginTask: { path: '/api/plugin/task', verified: true },
  pluginSources: { path: '/api/plugin/task/marketplace/sources', verified: true },
  pluginDryRun: { path: '/api/plugin/task/:key/dryrun', verified: true },
  taskPluginOptions: { path: '/api/task_plugin_options', verified: true },
  modelsEnabled: { path: '/api/channel/models_enabled', verified: true },
  requestPluginInstances: { path: '/api/request_plugin/instances', verified: true },
  requestPluginDryRun: { path: '/api/request_plugin/dry_run', verified: true },
} as const;

/* ---------- live 实现 ---------- */
export class AdminApiError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = 'AdminApiError'; }
}

const p = (tpl: string, id: string | number) => tpl.replace(':id', encodeURIComponent(String(id)));

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === 'object' && 'success' in (raw as Record<string, unknown>)) {
    const env = raw as { success: boolean; message?: string; data?: unknown };
    if (!env.success) throw new AdminApiError(env.message || '服务端返回失败');
    return env.data as T;
  }
  return raw as T;
}

function normPage<T>(raw: unknown, q: PageReq): Paged<T> {
  const d = raw as Partial<Paged<T>> | T[] | null;
  if (Array.isArray(d)) return { items: d, total: d.length, page: q.page, page_size: q.pageSize };
  return {
    items: d?.items ?? [],
    total: d?.total ?? 0,
    page: d?.page ?? q.page,
    page_size: d?.page_size ?? q.pageSize,
  };
}

const NOT_CONNECTED = '真实 API 未接入：主工程尚未向 AdminProvider 注入 http 适配器。';
const NOT_VERIFIED_PROOF = '该操作需要安全验证（X-Security-Proof），主工程尚未注入验证流程，已阻止请求。';

/** 原版后端不存在的接口：live 下诚实拒绝，不发请求 */
const missing = (what: string): Promise<never> => Promise.reject(new AdminApiError(`${what}：${LIVE_MISSING_MSG}，live 模式不可用。`));

/** 订阅变更接口在分组变化时返回 { message }，其余返回 null */
const notice = (d: unknown): string | null =>
  d && typeof d === 'object' && typeof (d as { message?: unknown }).message === 'string' ? (d as { message: string }).message : null;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const numv = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 原版 User → AdminUser：created_at/last_login_at 归一化；DeletedAt 非空视为 -1；2FA/Passkey 原版列表不返回 */
function normUser(u: Record<string, unknown>): AdminUser {
  const deleted = u.DeletedAt !== null && u.DeletedAt !== undefined;
  return {
    id: numv(u.id), username: str(u.username), display_name: str(u.display_name), email: str(u.email),
    role: numv(u.role, 1), status: deleted ? -1 : (numv(u.status, 1) as AdminUser['status']), group: str(u.group),
    quota: numv(u.quota), used_quota: numv(u.used_quota), request_count: numv(u.request_count),
    aff_code: str(u.aff_code), inviter_id: numv(u.inviter_id), remark: str(u.remark),
    has_2fa: u.has_2fa === true, passkey_count: numv(u.passkey_count),
    github_id: str(u.github_id), discord_id: str(u.discord_id), oidc_id: str(u.oidc_id), wechat_id: str(u.wechat_id),
    telegram_id: str(u.telegram_id), linux_do_id: str(u.linux_do_id),
    created_time: numv(u.created_at ?? u.created_time), last_login_time: numv(u.last_login_at ?? u.last_login_time),
  };
}

/** 原版 Redemption 含完整 key：适配层立即掩码，明文不进入页面状态 */
function normRedemption(r: Record<string, unknown>): Redemption {
  const key = str(r.key);
  return {
    id: numv(r.id), name: str(r.name), key_masked: key ? `${key.slice(0, 4)}${'•'.repeat(8)}${key.slice(-4)}` : str(r.key_masked),
    status: numv(r.status, 1) as Redemption['status'], quota: numv(r.quota), created_time: numv(r.created_time),
    redeemed_time: numv(r.redeemed_time), used_user_id: numv(r.used_user_id), expired_time: numv(r.expired_time),
  };
}

export function createLiveApi(http?: HttpFn, proof?: ProofFn): AdminApi {
  const call = async <T>(method: HttpMethod, url: string, opts?: HttpOptions): Promise<T> => {
    if (!http) throw new AdminApiError(NOT_CONNECTED);
    return unwrap<T>(await http(method, url, opts));
  };
  /** 不解包的原始响应（渠道测试/余额等把结果放在包络顶层的接口用） */
  const raw = async (method: HttpMethod, url: string, opts?: HttpOptions): Promise<Record<string, unknown>> => {
    if (!http) throw new AdminApiError(NOT_CONNECTED);
    const r = await http(method, url, opts);
    return r && typeof r === 'object' ? (r as Record<string, unknown>) : {};
  };
  const withProof = async <T>(scope: string, method: HttpMethod, url: string, opts: HttpOptions = {}, ctx?: Record<string, unknown>): Promise<T> => {
    if (!proof) throw new AdminApiError(NOT_VERIFIED_PROOF);
    const token = await proof(scope, ctx);
    return call<T>(method, url, { ...opts, singleUseAuthorization: true, headers: { ...(opts.headers ?? {}), 'X-Security-Proof': token } });
  };
  const page = (q: PageReq) => ({ p: q.page, page_size: q.pageSize });

  return {
    mode: 'live',
    userAnalytics: async (q) => {
      const d = await call<UserQuotaData[] | null>('GET', ENDPOINTS.dataUsers.path, { params: { start_timestamp: Math.floor(q.start_timestamp), end_timestamp: Math.floor(q.end_timestamp) } });
      return Array.isArray(d) ? d : [];
    },
    providers: () => LIVE_PROVIDERS,
    groups: async () => {
      const d = await call<string[] | Record<string, unknown>>('GET', ENDPOINTS.group.path);
      return Array.isArray(d) ? d : Object.keys(d ?? {});
    },
    listChannels: async (q) => {
      // 原版：status 为 enabled|disabled；排序 sort_by + sort_order；搜索走 /search。原版无 tag 过滤参数，tag 按页内结果过滤
      const filtered = q.keyword || q.status || q.type || q.group || q.model;
      const url = filtered ? ENDPOINTS.channelSearch.path : ENDPOINTS.channelList.path;
      const status = !q.status ? undefined : q.status === '1' || q.status === 'enabled' ? 'enabled' : 'disabled';
      const sort = q.sort ?? 'priority';
      const r = normPage<Record<string, unknown>>(await call('GET', url, { params: {
        ...page(q), keyword: q.keyword, status, type: q.type, group: q.group, model: q.model,
        sort_by: sort, sort_order: sort === 'response_time' ? 'asc' : 'desc',
      } }), q);
      let items = r.items.map(normChannel);
      if (q.status === '2' || q.status === '3') items = items.filter((c) => String(c.status) === q.status);
      if (q.tag) items = items.filter((c) => c.tag === q.tag);
      return { ...r, items };
    },
    saveChannel: async (d) => {
      const keyLines = d.key.split('\n').map((x) => x.trim()).filter(Boolean);
      const channel: Record<string, unknown> = {
        name: d.name, type: d.type, base_url: d.base_url, models: d.models, group: d.group, tag: d.tag, priority: d.priority,
        weight: d.weight, model_mapping: d.model_mapping, status_code_mapping: d.status_code_mapping, param_override: d.param_override,
        header_override: d.header_override, test_model: d.test_model, auto_ban: d.auto_ban ? 1 : 0, remark: d.remark, status: d.status,
      };
      // setting / settings 为 JSON 列：在原文基础上合并修改项，避免覆盖未在本页编辑的字段（对齐原版 buildSettingJSON / buildSettingsJSON）
      if (d.pass_through_body !== undefined) channel.setting = JSON.stringify({ ...parseJsonObj(d.setting_raw), pass_through_body_enabled: d.pass_through_body });
      if (d.advanced_custom !== undefined) {
        const s = parseJsonObj(d.settings_raw);
        const ac = parseJsonObj(d.advanced_custom);
        if (d.advanced_custom.trim()) s.advanced_custom = ac; else delete s.advanced_custom;
        channel.settings = JSON.stringify(s);
      }
      if (d.id) {
        // 原版 PUT /api/channel/ {id, ...}；密钥留空 = 不提交
        if (keyLines.length) { channel.key = keyLines.join('\n'); channel.key_mode = d.key_input_mode; }
        const saved = await call<Record<string, unknown> | null>('PUT', ENDPOINTS.channelList.path, { body: { id: d.id, ...channel } });
        return saved && typeof saved === 'object' ? normChannel(saved) : normChannel({ id: d.id, ...channel });
      }
      // 原版 AddChannelRequest：{ mode: single | multi_to_single, multi_key_mode, channel }
      channel.key = keyLines.join('\n');
      const multi = keyLines.length > 1;
      const r = await call<{ ids?: number[] } | null>('POST', ENDPOINTS.channelList.path, { body: { mode: multi ? 'multi_to_single' : 'single', ...(multi ? { multi_key_mode: d.multi_key_mode } : {}), channel } });
      return normChannel({ id: r?.ids?.[0] ?? 0, ...channel, key: '' });
    },
    copyChannel: async (id) => {
      const r = await call<{ id: number }>('POST', p(ENDPOINTS.channelCopy.path, id));
      return normChannel(await call<Record<string, unknown>>('GET', p(ENDPOINTS.channelItem.path, r.id)));
    },
    deleteChannels: (ids) => call('POST', ENDPOINTS.channelBatch.path, { body: { ids } }),
    setChannelStatus: (ids, enabled) => call('POST', ENDPOINTS.channelStatusBatch.path, { body: { ids, status: enabled ? 1 : 2 } }),
    setChannelTag: (ids, tag) => call('POST', ENDPOINTS.channelTag.path, { body: { ids, tag: tag.trim() ? tag.trim() : null } }),
    testChannel: async (id, model) => {
      // 原版响应 { success, message, time(秒), data?: { response_time, error } }，time 在顶层，不能经 unwrap
      const r = await raw('GET', p(ENDPOINTS.channelTest.path, id), { params: { model: model || undefined } });
      const ok = r.success === true;
      const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
      const ms = typeof r.time === 'number' ? Math.round(r.time * 1000) : numv(d.response_time);
      return { ok, time_ms: ms, message: str(r.message) || str(d.error), simulated: false };
    },
    updateChannelBalance: async (id) => {
      // 原版响应 { success, message, balance } —— balance 在顶层
      const r = await raw('GET', p(ENDPOINTS.channelBalance.path, id));
      if (r.success !== true) throw new AdminApiError(str(r.message) || '余额查询失败');
      return { balance: numv(r.balance), simulated: false };
    },
    setChannelPriority: (id, priority) => call('PUT', ENDPOINTS.channelList.path, { body: { id, priority } }),
    getChannelPriorityOrder: () => call('GET', ENDPOINTS.channelPriorityOrder.path),
    moveChannelPriority: (move) => call('POST', ENDPOINTS.channelReorder.path, { body: move }),
    fetchUpstreamModels: async (input) => {
      const key = input.key?.trim();
      const list = input.id && !key
        ? await call<string[] | null>('GET', p(ENDPOINTS.channelFetchModelsById.path, input.id))
        : await call<string[] | null>('POST', ENDPOINTS.channelFetchModels.path, { body: { base_url: input.base_url, type: input.type, key, channel_id: input.id } });
      return Array.isArray(list) ? list : [];
    },
    startPluginLogin: (id, opts) =>
      call('POST', p(ENDPOINTS.channelPluginLogin.path, id), { body: opts?.add ? { add: true } : { key_index: opts?.keyIndex ?? null } }),
    continuePluginLogin: async (id, flow, input) =>
      (await call<{ step: PluginLoginStep }>('POST', p(ENDPOINTS.channelPluginLoginContinue.path, id), { body: { flow, input } })).step,
    completePluginOAuth: async (key, params) => {
      const r = await call<{ channel_id: number; step: PluginLoginStep }>('POST', ENDPOINTS.channelPluginCallback.path, { body: { plugin: key, params } });
      const done = r?.step?.type === 'done';
      return { ok: done, channel_id: r?.channel_id, message: done ? '插件登录完成，渠道凭据已更新' : '插件登录尚未完成，请回到渠道页继续' };
    },
    listModels: async (q) => {
      const filtered = q.keyword || q.vendor || q.status;
      const url = filtered ? ENDPOINTS.modelsSearch.path : ENDPOINTS.models.path;
      const r = normPage<Record<string, unknown>>(await call('GET', url, { params: { ...page(q), keyword: q.keyword, vendor: q.vendor, status: q.status } }), q);
      let items = r.items.map(normModel);
      // 原版无 tag 过滤参数：页内过滤
      if (q.tag) items = items.filter((m) => m.tags.toLowerCase().includes(q.tag!.toLowerCase()));
      return { ...r, items };
    },
    saveModel: async (m) => {
      // 只提交原版 Model 字段；context_length / max_output / price_override 为 KBQ 扩展，不提交
      const body: Record<string, unknown> = {
        model_name: m.model_name, description: m.description, icon: m.icon, tags: m.tags, endpoints: m.endpoints,
        vendor_id: m.vendor_id ?? undefined, name_rule: m.name_rule, status: m.status,
        sync_official: m.sync_official === undefined ? undefined : m.sync_official ? 1 : 0,
      };
      if (m.id) body.id = m.id;
      const r = await call<Record<string, unknown> | null>(m.id ? 'PUT' : 'POST', ENDPOINTS.models.path, { body });
      return normModel(r && typeof r === 'object' ? r : body);
    },
    setModelStatus: (id, status) => call('PUT', ENDPOINTS.models.path, { params: { status_only: true }, body: { id, status } }),
    deleteModels: async (ids, o) => {
      const r = await call<ModelDeleteResult | null>('POST', ENDPOINTS.modelsDelete.path, { body: { model_ids: ids, remove_from_channels: !!o?.remove_from_channels, remove_pricing: !!o?.remove_pricing } });
      return { deleted_count: r?.deleted_count ?? ids.length, updated_channels: r?.updated_channels ?? 0 };
    },
    syncModels: async (o) => {
      type Cand = { model_name: string; kind: string; record_version: string; fields: { field: string }[] };
      const pv = await call<{ source: { version: string; locale: string }; candidates: Cand[] }>('GET', ENDPOINTS.modelsSyncPreview.path, { params: { locale: 'zh-CN' } });
      const cands = pv?.candidates ?? [];
      const selections = cands
        .filter((c) => c.kind === 'create' || (o.overwrite && c.kind === 'update'))
        .map((c) => ({ model_name: c.model_name, record_version: c.record_version, create: c.kind === 'create', fields: c.fields.map((f) => f.field) }));
      if (!selections.length) return { created: 0, updated: 0, skipped: cands.length, created_vendors: 0, simulated: false };
      const r = await call<{ created_models?: string[]; updated_models?: unknown[]; created_vendors?: string[] }>('POST', ENDPOINTS.modelsSync.path, {
        body: { locale: pv.source?.locale || 'zh-CN', source_version: pv.source?.version ?? '', selections },
      });
      const created = r?.created_models?.length ?? 0, updated = r?.updated_models?.length ?? 0;
      return { created, updated, skipped: Math.max(0, cands.length - created - updated), created_vendors: r?.created_vendors?.length ?? 0, simulated: false };
    },
    missingModels: async () => { const d = await call<string[] | null>('GET', ENDPOINTS.modelsMissing.path); return Array.isArray(d) ? d : []; },
    listVendors: async (q) => {
      const linked = q.linked && q.linked !== 'all' ? q.linked : undefined;
      const url = q.keyword || linked ? ENDPOINTS.vendorsSearch.path : ENDPOINTS.vendors.path;
      const r = normPage<Record<string, unknown>>(await call('GET', url, { params: { ...page(q), keyword: q.keyword, association: linked } }), q);
      return { ...r, items: r.items.map((v, i) => normVendor(v, (q.page - 1) * q.pageSize + i + 1)) };
    },
    saveVendor: async (v) => {
      const body: Record<string, unknown> = { name: v.name, description: v.description, icon: v.icon, status: v.status };
      if (v.version) body.version = v.version;
      if (v.id) body.id = v.id;
      const r = await call<Record<string, unknown> | null>(v.id ? 'PUT' : 'POST', ENDPOINTS.vendors.path, { body });
      return normVendor(r && typeof r === 'object' ? r : body, v.sort ?? 0);
    },
    deleteVendor: (id) => call('DELETE', `${ENDPOINTS.vendors.path}${id}`),
    reorderVendors: () => missing('供应商排序'),
    deploymentSettings: async () => {
      const r = await raw('GET', ENDPOINTS.deploymentsSettings.path);
      if (r.success !== true) return { enabled: false, message: str(r.message) || '部署服务不可用' };
      const d = (r.data && typeof r.data === 'object' ? r.data : {}) as Record<string, unknown>;
      return { enabled: d.enabled === true, message: str(r.message) || undefined };
    },
    deploymentHardware: async () => {
      const d = await call<{ hardware_types?: Record<string, unknown>[] } | null>('GET', ENDPOINTS.deploymentsHardware.path);
      return (d?.hardware_types ?? []).map((h) => ({
        id: String(h.id), label: `${h.brand_name ? `${str(h.brand_name)} ` : ''}${str(h.name) || String(h.id)}`, max_gpus: numv(h.max_gpus, 1) || 1,
      }));
    },
    deploymentLocations: async (hardwareId, gpuCount) => {
      const d = await call<{ replicas?: Record<string, unknown>[] } | null>('GET', ENDPOINTS.deploymentsReplicas.path, { params: { hardware_id: hardwareId, gpu_count: gpuCount } });
      const map = new Map<string, string>();
      for (const r of d?.replicas ?? []) {
        const loc = (r.location && typeof r.location === 'object' ? r.location : {}) as Record<string, unknown>;
        const id = r.location_id ?? loc.id;
        if (id === null || id === undefined) continue;
        if (!map.has(String(id))) map.set(String(id), str(r.location_name) || str(loc.name) || str(r.name) || String(id));
      }
      return [...map].map(([id, name]) => ({ id, name }));
    },
    listDeployments: async (q) => {
      const url = q.keyword ? ENDPOINTS.deploymentsSearch.path : ENDPOINTS.deployments.path;
      const r = normPage<Record<string, unknown>>(await call('GET', url, { params: { ...page(q), keyword: q.keyword, status: q.status } }), q);
      return { ...r, items: r.items.map(normDeployment) };
    },
    createDeployment: async (d) => {
      const rec = (rows: { key: string; value: string }[]) => rows.length ? Object.fromEntries(rows.map((x) => [x.key, x.value])) : undefined;
      await call('POST', ENDPOINTS.deployments.path, { body: {
        resource_private_name: d.name, duration_hours: d.hours, gpus_per_container: d.gpu_count, hardware_id: Number(d.hardware_id),
        location_ids: d.location_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0),
        container_config: { replica_count: d.replicas, traffic_port: d.traffic_port, env_variables: rec(d.env), secret_env_variables: rec(d.secret_env) },
        registry_config: { image_url: d.image_url, ...(d.registry_username ? { registry_username: d.registry_username } : {}), ...(d.registry_secret ? { registry_secret: d.registry_secret } : {}) },
      } });
    },
    renameDeployment: (id, name) => call('PUT', `${ENDPOINTS.deployments.path}${encodeURIComponent(id)}/name`, { body: { name } }),
    extendDeployment: (id, hours) => call('POST', `${ENDPOINTS.deployments.path}${encodeURIComponent(id)}/extend`, { body: { duration_hours: hours } }),
    updateDeploymentConfig: (id, cfg) => {
      const rec = (rows: { key: string; value: string }[]) => rows.length ? Object.fromEntries(rows.map((x) => [x.key, x.value])) : undefined;
      return call('PUT', `${ENDPOINTS.deployments.path}${encodeURIComponent(id)}`, { body: {
        env_variables: rec(cfg.env), secret_env_variables: rec(cfg.secret_env),
        ...(cfg.image_url ? { image_url: cfg.image_url } : {}), ...(cfg.traffic_port ? { traffic_port: cfg.traffic_port } : {}),
      } });
    },
    stopDeployment: () => missing('停止部署'),
    deleteDeployment: (id) => call('DELETE', `${ENDPOINTS.deployments.path}${encodeURIComponent(id)}`),
    listUsers: async (q) => {
      const filtered = q.keyword || q.role || q.group || q.status;
      // 原版 searchUsers 总是带 keyword/group，role/status 有值才带
      const params = filtered
        ? { ...page(q), keyword: q.keyword ?? '', group: q.group ?? '', role: q.role || undefined, status: q.status || undefined }
        : page(q);
      const r = normPage<Record<string, unknown>>(await call('GET', filtered ? ENDPOINTS.userSearch.path : ENDPOINTS.user.path, { params }), q);
      return { ...r, items: r.items.map(normUser) };
    },
    saveUser: (d) => {
      // 对齐原版 transformFormDataToPayload：新建只发 username/display_name/password/role；编辑发 id/username/display_name/password?/group/remark
      const display_name = d.display_name || d.username;
      if (d.id) {
        const body: Record<string, unknown> = { id: d.id, username: d.username, display_name, group: d.group, remark: d.remark || undefined };
        // 原版：改密码或改权限矩阵需要 admin.user.update proof；矩阵未变时页面不传 admin_permissions
        if (d.admin_permissions) body.admin_permissions = d.admin_permissions;
        if (d.password || d.admin_permissions) {
          if (d.password) body.password = d.password;
          return withProof('admin.user.update', 'PUT', ENDPOINTS.user.path, { body }, { user_id: d.id });
        }
        return call('PUT', ENDPOINTS.user.path, { body });
      }
      const body: Record<string, unknown> = { username: d.username, display_name, password: d.password || undefined, role: d.role || 1 };
      if ((d.role || 1) >= 10 && d.admin_permissions) body.admin_permissions = d.admin_permissions;
      return (d.role || 1) >= 10
        ? withProof('admin.user.create', 'POST', ENDPOINTS.user.path, { body }, { role: d.role })
        : call('POST', ENDPOINTS.user.path, { body });
    },
    manageUser: (id, action) => {
      if (action === 'delete') return withProof('admin.user.delete', 'DELETE', p(ENDPOINTS.userDelete.path, id), {}, { user_id: id });
      if (action === 'reset_2fa') return withProof('admin.user.2fa.disable', 'DELETE', p(ENDPOINTS.userReset2fa.path, id), {}, { user_id: id });
      if (action === 'reset_passkey') return withProof('admin.user.passkey.reset', 'DELETE', p(ENDPOINTS.userResetPasskey.path, id), {}, { user_id: id });
      return withProof('admin.user.manage', 'POST', ENDPOINTS.userManage.path, { body: { id, action } }, { user_id: id, action });
    },
    clearUserBinding: (id, type) => withProof('admin.user.binding.clear', 'DELETE',
      p(ENDPOINTS.userBinding.path, id).replace(':type', encodeURIComponent(type)), {}, { user_id: id, binding_type: type }),
    adjustQuota: (id, mode, value) => call('POST', ENDPOINTS.userManage.path, { body: { id, action: 'add_quota', mode, value: mode === 'override' ? value : Math.abs(value) } }),
    getUser: async (id) => {
      const u = await call<Record<string, unknown>>('GET', p(ENDPOINTS.userItem.path, id));
      const perms = u?.admin_permissions;
      return { ...normUser(u ?? {}), admin_permissions: perms && typeof perms === 'object' ? (perms as AdminUser['admin_permissions']) : undefined };
    },
    permissionCatalog: async () => {
      const d = await call<Partial<PermissionCatalog> | null>('GET', ENDPOINTS.authzCatalog.path);
      return { resources: d?.resources ?? [], roles: d?.roles ?? [] };
    },
    userOAuthBindings: async (id) => (await call<CustomOAuthBinding[] | null>('GET', p(ENDPOINTS.userOAuthBindings.path, id))) ?? [],
    unbindUserOAuth: (id, providerId) => withProof('admin.user.binding.clear', 'DELETE',
      `${p(ENDPOINTS.userOAuthBindings.path, id)}/${encodeURIComponent(String(providerId))}`, {}, { user_id: id, provider_id: providerId }),
    listRedemptions: async (q) => {
      const filtered = q.keyword || q.status;
      const params = filtered ? { ...page(q), keyword: q.keyword ?? '', status: q.status || undefined } : page(q);
      const r = normPage<Record<string, unknown>>(await call('GET', filtered ? ENDPOINTS.redemptionSearch.path : ENDPOINTS.redemption.path, { params }), q);
      return { ...r, items: r.items.map(normRedemption) };
    },
    createRedemptions: (d) => call('POST', ENDPOINTS.redemption.path, { body: d }),
    updateRedemption: (d) => call('PUT', ENDPOINTS.redemption.path, { body: d }),
    setRedemptionStatus: async (ids, enabled) => {
      for (const id of ids) await call('PUT', ENDPOINTS.redemption.path, { params: { status_only: true }, body: { id, status: enabled ? 1 : 2 } });
    },
    deleteRedemptions: async (ids) => {
      if (ids.length === 1) { await call('DELETE', p(ENDPOINTS.redemptionItem.path, ids[0])); return 1; }
      const n = await call<number | null>('POST', ENDPOINTS.redemptionBatch.path, { body: { ids } });
      return typeof n === 'number' ? n : ids.length;
    },
    deleteInvalidRedemptions: async () => { const n = await call<number | null>('DELETE', ENDPOINTS.redemptionInvalid.path); return typeof n === 'number' ? n : 0; },
    listPlans: async () => {
      const d = await call<({ plan: SubscriptionPlan } | SubscriptionPlan)[] | null>('GET', ENDPOINTS.subscriptionPlans.path);
      return (d ?? []).map((x) => ('plan' in x ? x.plan : x));
    },
    savePlan: async (pl) => {
      const { id, ...plan } = pl;
      if (id) await call('PUT', p(ENDPOINTS.subscriptionPlan.path, id), { body: { plan: { ...plan, id } } });
      else await call('POST', ENDPOINTS.subscriptionPlans.path, { body: { plan } });
    },
    togglePlan: (id, enabled) => call('PATCH', p(ENDPOINTS.subscriptionPlan.path, id), { body: { enabled } }),
    deletePlan: () => missing('删除套餐'),
    resetPlanSubscriptions: (id, advanceResetTime) => call('POST', p(ENDPOINTS.subscriptionPlanReset.path, id), { body: { advance_reset_time: advanceResetTime } }),
    listUserSubscriptions: () => missing('全局用户订阅列表（请按用户 ID 查询）'),
    userSubscriptions: async (userId) => {
      const d = await call<({ subscription: UserSubscription } | UserSubscription)[] | null>('GET', p(ENDPOINTS.subscriptionUserSubs.path, userId));
      return (d ?? []).map((x) => ('subscription' in x ? x.subscription : x));
    },
    cancelUserSubscription: async (id) => notice(await call('POST', p(ENDPOINTS.subscriptionInvalidate.path, id))),
    grantSubscription: async (d) => notice(await call('POST', p(ENDPOINTS.subscriptionUserSubs.path, d.user_id), { body: { plan_id: d.plan_id } })),
    deleteUserSubscription: async (id) => { await call('DELETE', p(ENDPOINTS.subscriptionUserSub.path, id)); },
    resetUserSubscriptions: async (userId, planId, advanceResetTime) => {
      const r = await call<Partial<SubscriptionResetResult> | null>('POST', p(ENDPOINTS.subscriptionUserSubsReset.path, userId), { body: { plan_id: planId, advance_reset_time: advanceResetTime } });
      return { plan_id: r?.plan_id ?? planId, matched_count: r?.matched_count ?? 0, reset_count: r?.reset_count ?? 0, user_count: r?.user_count ?? 0, advance_reset_time: r?.advance_reset_time ?? advanceResetTime };
    },
    ...createSysLive(call, http),
    ...createOpsLive(call, raw, withProof),
  };
}

/* ---------- live：系统信息 / 插件 / 请求处理（对齐 rc.52 web/src/features/{system-info,task-plugins,request-processing}） ---------- */
type CallFn = <T>(method: HttpMethod, url: string, opts?: HttpOptions) => Promise<T>;
type SysLiveKeys =
  | 'listInstances' | 'nodeSync' | 'cleanStaleInstances' | 'deleteStaleInstance' | 'taskHistory' | 'deleteTaskHistory'
  | 'getPluginsEnabled' | 'setPluginsEnabled' | 'listPlugins' | 'getPlugin' | 'pluginVersions' | 'uploadPlugin' | 'fetchPluginSource'
  | 'setPluginStatus' | 'activatePluginVersion' | 'deletePluginVersion' | 'listSources' | 'saveSources' | 'fetchMarketplaceIndex'
  | 'installMarketplace' | 'runHistory' | 'clearRunHistory' | 'listRequestPluginOptions' | 'enabledModels' | 'listRequestInstances'
  | 'saveRequestInstances' | 'dryRun' | 'fetchMarketplaceDocument' | 'dryRunPluginHook';

/** 浏览器直接读取外部 https 资源（原版市场与 URL 导入同样在浏览器侧读取）；不带凭据 */
async function fetchExternal(url: string): Promise<Response> {
  let u: URL;
  try { u = new URL(url); } catch { throw new AdminApiError('地址格式不正确'); }
  if (u.protocol !== 'https:') throw new AdminApiError('只允许读取 https:// 地址');
  let r: Response;
  try { r = await fetch(u.href, { credentials: 'omit', cache: 'no-store', redirect: 'follow' }); }
  catch { throw new AdminApiError(`无法读取 ${u.host}：网络错误或对方未允许跨域访问`); }
  if (!r.ok) throw new AdminApiError(`读取 ${u.host} 失败：HTTP ${r.status}`);
  return r;
}

async function sha256Hex(text: string): Promise<string | null> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

const enc = encodeURIComponent;
const RUNS_UNSUPPORTED = '插件运行记录：当前后端版本（rc.52）未提供该接口，live 模式不可用。';

function createSysLive(call: CallFn, http?: HttpFn): Pick<AdminApi, SysLiveKeys> {
  const plugin = (key: string) => `${ENDPOINTS.pluginTask.path}/${enc(key)}`;
  return {
    listInstances: async () => (await call<SystemInstance[] | null>('GET', ENDPOINTS.instances.path)) ?? [],
    nodeSync: async () => {
      const d = await call<Partial<NodeSync> | null>('GET', ENDPOINTS.nodeSync.path);
      return { topics: d?.topics ?? [], nodes: d?.nodes ?? [] };
    },
    cleanStaleInstances: async () => (await call<{ deleted_count?: number } | null>('DELETE', ENDPOINTS.staleInstances.path))?.deleted_count ?? 0,
    deleteStaleInstance: async (name) => (await call<{ deleted_count?: number } | null>('DELETE', `${ENDPOINTS.instances.path}/${enc(name)}`))?.deleted_count ?? 0,
    taskHistory: async (q) => {
      if (!http) throw new AdminApiError(NOT_CONNECTED);
      // total 位于包络顶层（与 data 并列），因此不经 call() 解包
      const raw = (await http('GET', ENDPOINTS.systemTaskList.path, {
        params: { scope: 'history', limit: q.pageSize, offset: (q.page - 1) * q.pageSize, type: q.type || undefined, status: q.status || undefined },
      })) as { success?: boolean; total?: number } | null;
      const items = unwrap<SystemTask[] | null>(raw);
      if (!Array.isArray(items)) throw new AdminApiError('无法加载系统任务');
      return { items, total: typeof raw?.total === 'number' ? raw.total : items.length, page: q.page, page_size: q.pageSize };
    },
    deleteTaskHistory: async (f) => (await call<{ deleted_count?: number } | null>('DELETE', ENDPOINTS.systemTaskHistory.path, { params: { type: f.type || undefined, status: f.status || undefined } }))?.deleted_count ?? 0,

    getPluginsEnabled: async () => {
      const opts = await call<{ key: string; value: string }[] | null>('GET', ENDPOINTS.option.path);
      return (opts ?? []).find((o) => o.key === 'TaskPluginEnabled')?.value === 'true';
    },
    setPluginsEnabled: async (enabled) => { await call('PUT', ENDPOINTS.option.path, { body: { key: 'TaskPluginEnabled', value: String(enabled) } }); },
    listPlugins: async () => (await call<TaskPluginListItem[] | null>('GET', ENDPOINTS.pluginTask.path)) ?? [],
    getPlugin: (key, version) => call('GET', plugin(key), { params: version ? { version } : undefined }),
    pluginVersions: async (key) => (await call<TaskPluginRecord[] | null>('GET', `${plugin(key)}/versions`)) ?? [],
    uploadPlugin: (i) => call('POST', ENDPOINTS.pluginTask.path, { body: { source: i.source, remark: i.remark, icon: i.icon || undefined } }),
    fetchPluginSource: async (url) => (await fetchExternal(url)).text(),
    setPluginStatus: (key, enabled, opts) => call('POST', `${plugin(key)}/status`, { body: { enabled }, params: opts ? { cascade: opts.cascade, force: opts.force } : undefined }),
    activatePluginVersion: (key, version) => call('POST', `${plugin(key)}/activate`, { body: { version } }),
    deletePluginVersion: (key, version, force) => call('DELETE', `${plugin(key)}/versions/${enc(version)}`, { params: force ? { force: true } : undefined }),
    listSources: async () => (await call<MarketplaceSource[] | null>('GET', ENDPOINTS.pluginSources.path)) ?? [],
    saveSources: async (list) => (await call<MarketplaceSource[] | null>('PUT', ENDPOINTS.pluginSources.path, { body: list })) ?? [],
    fetchMarketplaceIndex: async (indexUrl) => {
      let j: unknown;
      try { j = await (await fetchExternal(indexUrl)).json(); } catch (e) { throw e instanceof AdminApiError ? e : new AdminApiError('市场索引不是合法的 JSON'); }
      const idx = j as Partial<MarketplaceIndex> | null;
      if (!idx || !Array.isArray(idx.plugins)) throw new AdminApiError('市场索引格式不正确：缺少 plugins');
      return { indexVersion: idx.indexVersion ?? 1, name: idx.name ?? '', plugins: idx.plugins, revoked: idx.revoked };
    },
    installMarketplace: async ({ indexUrl, plugin: mp, version, remark }) => {
      const srcUrl = new URL(version.path, indexUrl).href;
      const source = await (await fetchExternal(srcUrl)).text();
      if (version.sha256) {
        const h = await sha256Hex(source);
        if (h && h.toLowerCase() !== version.sha256.toLowerCase()) throw new AdminApiError(`「${mp.name}」源码校验失败：sha256 与索引不一致，已中止安装`);
      }
      // 不发送 force：路由冲突必须被拒绝，由管理员在插件页处理（与原版一致）
      return call('POST', ENDPOINTS.pluginTask.path, { body: { source, sourceSha256: version.sha256, enabled: true, remark: remark ?? '', marketplaceIndexUrl: indexUrl } });
    },
    runHistory: () => Promise.reject(new AdminApiError(RUNS_UNSUPPORTED)),
    clearRunHistory: () => Promise.reject(new AdminApiError(RUNS_UNSUPPORTED)),

    listRequestPluginOptions: async () => ((await call<TaskPluginOption[] | null>('GET', ENDPOINTS.taskPluginOptions.path)) ?? []).filter((o) => o.transform),
    enabledModels: async () => (await call<string[] | null>('GET', ENDPOINTS.modelsEnabled.path)) ?? [],
    listRequestInstances: async () => (await call<{ instances: RequestInstance[] | null } | null>('GET', ENDPOINTS.requestPluginInstances.path))?.instances ?? [],
    saveRequestInstances: async (instances) => (await call<{ instances: RequestInstance[] | null } | null>('PUT', ENDPOINTS.requestPluginInstances.path, { body: { instances } }))?.instances ?? [],
    dryRun: async (input) => ({ ...(await call<Omit<DryRunResult, 'simulated'>>('POST', ENDPOINTS.requestPluginDryRun.path, { body: input })), simulated: false }),
    fetchMarketplaceDocument: async (url) => {
      // 对齐原版 downloadPluginDocument：不带 cookie、不跟随重定向、无 referrer，256 KB 上限，404 视为无文档
      let u: URL;
      try { u = new URL(url); } catch { throw new AdminApiError('文档地址格式不正确'); }
      if (u.protocol !== 'https:') throw new AdminApiError('只允许读取 https:// 文档');
      let r: Response;
      try { r = await fetch(u.href, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' }); }
      catch { throw new AdminApiError(`无法读取 ${u.host} 上的文档：网络错误或对方未允许跨域访问`); }
      if (r.status === 404) return null;
      if (!r.ok) throw new AdminApiError(`读取文档失败：HTTP ${r.status}`);
      const buf = await r.arrayBuffer();
      if (buf.byteLength > 256 * 1024) throw new AdminApiError('文档超过 256 KB，已拒绝显示');
      try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { throw new AdminApiError('文档不是合法的 UTF-8 文本'); }
    },
    dryRunPluginHook: (key, req) => call('POST', `${plugin(key)}/dryrun`, { body: req }),
  };
}

/** 渠道供应商类型（与原站 channel type 常量对齐的子集；完整列表待与 /api/status 或常量文件核对） */
export const LIVE_PROVIDERS: ProviderType[] = [
  { id: 1, name: 'OpenAI', category: 'builtin', defaultBaseUrl: 'https://api.openai.com' },
  { id: 14, name: 'Anthropic Claude', category: 'builtin', defaultBaseUrl: 'https://api.anthropic.com' },
  { id: 24, name: 'Google Gemini', category: 'builtin', defaultBaseUrl: 'https://generativelanguage.googleapis.com' },
  { id: 43, name: 'DeepSeek', category: 'builtin', defaultBaseUrl: 'https://api.deepseek.com' },
  { id: 3, name: 'Azure OpenAI', category: 'builtin' },
  { id: 33, name: 'AWS Bedrock', category: 'builtin' },
  { id: 41, name: 'Vertex AI', category: 'builtin' },
  { id: 48, name: 'xAI Grok', category: 'builtin', defaultBaseUrl: 'https://api.x.ai' },
  { id: 45, name: '火山方舟', category: 'builtin' },
  { id: 17, name: '阿里通义', category: 'builtin' },
  { id: 4, name: 'Ollama', category: 'builtin', defaultBaseUrl: 'http://localhost:11434' },
  { id: 20, name: 'OpenRouter', category: 'gateway', defaultBaseUrl: 'https://openrouter.ai/api' },
  { id: 8, name: '自定义 OpenAI 兼容', category: 'custom' },
  { id: 58, name: '高级自定义', category: 'custom' },
  { id: 57, name: 'Codex', category: 'builtin' },
  { id: 62, name: 'vLLM', category: 'builtin' },
  { id: 63, name: 'SGLang', category: 'builtin' },
  { id: 900, name: 'Codex（插件）', category: 'plugin' },
];

/* ---------- 渠道 / 模型 / 供应商 / 部署：rc.52 原始结构 → 页面类型（admin-ops） ---------- */
function parseJsonObj(s: unknown): Record<string, unknown> {
  if (typeof s !== 'string' || !s.trim()) return {};
  try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/** 原版 Channel：status 0/2 手动禁用、3 自动禁用；auto_ban 为数字；多密钥信息在 channel_info；插件 key 在 settings.task_plugin_key */
function normChannel(c: Record<string, unknown>): Channel {
  const info = (c.channel_info && typeof c.channel_info === 'object' ? c.channel_info : {}) as Record<string, unknown>;
  const multi = info.is_multi_key === true;
  const st = numv(c.status, 1);
  // rc.52 ChannelSettings.task_plugin_key 位于 setting 列；兼容旧实现同时读 settings
  const pluginKey = str(parseJsonObj(c.setting).task_plugin_key) || str(parseJsonObj(c.settings).task_plugin_key) || str(c.plugin_key);
  return {
    id: numv(c.id), name: str(c.name), type: numv(c.type, 1), status: (st === 1 ? 1 : st === 3 ? 3 : 2) as Channel['status'],
    group: str(c.group) || 'default', models: str(c.models), tag: str(c.tag), priority: numv(c.priority), weight: numv(c.weight),
    base_url: str(c.base_url), key_configured: true, key_count: multi ? numv(info.multi_key_size, 1) : 1,
    multi_key_mode: multi ? (info.multi_key_mode === 'polling' ? 'polling' : 'random') : undefined,
    model_mapping: str(c.model_mapping), status_code_mapping: str(c.status_code_mapping), param_override: str(c.param_override),
    header_override: str(c.header_override), test_model: str(c.test_model),
    auto_ban: typeof c.auto_ban === 'boolean' ? c.auto_ban : numv(c.auto_ban, 1) === 1, remark: str(c.remark),
    balance: numv(c.balance), balance_updated_time: numv(c.balance_updated_time), response_time: numv(c.response_time),
    test_time: numv(c.test_time), used_quota: numv(c.used_quota), created_time: numv(c.created_time), plugin_key: pluginKey || undefined,
    setting_raw: str(c.setting) || undefined, settings_raw: str(c.settings) || undefined,
    pass_through_body: parseJsonObj(c.setting).pass_through_body_enabled === true,
    advanced_custom: (() => { const ac = parseJsonObj(c.settings).advanced_custom; return ac && typeof ac === 'object' ? JSON.stringify(ac, null, 2) : undefined; })(),
  };
}

function normModel(m: Record<string, unknown>): ModelMeta {
  const vid = m.vendor_id;
  return {
    id: numv(m.id), model_name: str(m.model_name), description: str(m.description), icon: str(m.icon), tags: str(m.tags),
    vendor_id: typeof vid === 'number' && vid > 0 ? vid : null, endpoints: str(m.endpoints) || undefined,
    context_length: 0, max_output: 0, price_override: null,
    status: numv(m.status, 1) === 1 ? 1 : 0, name_rule: (Math.min(3, Math.max(0, numv(m.name_rule))) as ModelMeta['name_rule']),
    sync_official: m.sync_official === true || m.sync_official === 1,
    bound_channels: Array.isArray(m.bound_channels) ? m.bound_channels.length : numv(m.configured_channel_count ?? m.bound_channels),
    enable_groups: Array.isArray(m.enable_groups) ? (m.enable_groups as unknown[]).map(String) : [],
    created_time: numv(m.created_time), updated_time: numv(m.updated_time),
  };
}

function normVendor(v: Record<string, unknown>, sort: number): Vendor {
  return {
    id: numv(v.id), name: str(v.name), description: str(v.description), icon: str(v.icon), status: numv(v.status, 1) === 1 ? 1 : 0,
    sort, model_count: numv(v.model_count), created_time: numv(v.created_time),
    version: str(v.version) || undefined, updated_time: numv(v.updated_time) || undefined,
  };
}

/** 原版部署状态为服务商原始文本，归一化为 5 类；原文保存在 status_text */
function normDepStatus(s: string): DeploymentStatus {
  const t = s.toLowerCase();
  if (t.includes('fail') || t.includes('error')) return 'failed';
  if (t.includes('running') || t === 'active' || t === 'deployed') return 'running';
  if (t.includes('destroy') || t.includes('terminat') || t.includes('stop')) return 'stopped';
  if (t.includes('complete') || t.includes('expire')) return 'expired';
  return 'pending';
}

function toSec(v: unknown): number {
  if (typeof v === 'number') return v > 1e12 ? Math.floor(v / 1000) : v;
  if (typeof v === 'string' && v) { const t = Date.parse(v); return Number.isFinite(t) ? Math.floor(t / 1000) : 0; }
  return 0;
}

function normDeployment(d: Record<string, unknown>): Deployment {
  const status = str(d.status);
  const hw = typeof d.hardware_info === 'string' ? d.hardware_info : '';
  return {
    id: String(d.id ?? ''), name: str(d.deployment_name) || str(d.container_name) || str(d.name) || String(d.id ?? ''),
    model: str(d.image_url), provider: str(d.provider) || 'io.net',
    hardware: [str(d.brand_name), str(d.hardware_name)].filter(Boolean).join(' ') || hw,
    gpu_count: numv(d.hardware_quantity, 1), replicas: numv(d.replica_count, 0), region: str(d.location_name) || str(d.location),
    status: normDepStatus(status), status_text: status || undefined, endpoint: str(d.endpoint) || str(d.public_url),
    hourly_cost: numv(d.hourly_cost), expires_at: toSec(d.expires_at), time_remaining: str(d.time_remaining) || undefined,
    completed_percent: typeof d.completed_percent === 'number' ? d.completed_percent : undefined,
    created_time: toSec(d.created_at ?? d.created_time), env_keys: [],
  };
}
