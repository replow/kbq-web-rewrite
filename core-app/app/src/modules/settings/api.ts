import { ENDPOINTS, isSecretKey } from './schema';
import {
  SettingsApiError,
  type AffinityCacheStats,
  type ApiEnvelope,
  type CustomOAuthProvider,
  type FetchUpstreamRatiosRequest,
  type OidcDiscovery,
  type OptionMap,
  type OptionsSnapshot,
  type PasskeyDomainChange,
  type PasskeyDomainsRequest,
  type PasskeyDomainsResult,
  type PaymentComplianceInfo,
  type SecretState,
  type LogCleanupTask,
  type ModelPricingChange,
  type ModelPricingIssue,
  type ModelPricingSnapshot,
  type PancakeCreds,
  type PancakePairResult,
  type PancakeStore,
  type PerformanceStats,
  type ServerLogCleanupResult,
  type ServerLogInfo,
  type UpdateCheckOptions,
  type UpdateCheckResult,
  type UpstreamChannel,
  type UpstreamRatiosResult,
} from './types';

/**
 * 设置模块的数据适配器接口。
 * live 与 demo 是两个**物理隔离**的实现：demo 实现不持有任何 fetch 引用。
 */
export interface SettingsAdapter {
  readonly mode: 'demo' | 'live';
  loadOptions(): Promise<OptionsSnapshot>;
  /** 单键写入；value 必须是字符串 */
  putOption(key: string, value: string): Promise<void>;
  /** 两段式：先 preview:true 预览；需确认时返回 ok:false + removal_confirmation，再带上它提交 preview:false */
  putPasskeyDomains(body: PasskeyDomainsRequest): Promise<PasskeyDomainsResult>;
  /** 原版 body 固定 { confirmed: true } */
  submitPaymentCompliance(): Promise<PaymentComplianceInfo>;
  listCustomOAuth(): Promise<CustomOAuthProvider[]>;
  /** id<=0 → POST 新建；否则 PUT /:id 更新。client_secret 留空 = 不修改 */
  saveCustomOAuth(p: CustomOAuthProvider): Promise<CustomOAuthProvider>;
  deleteCustomOAuth(id: number): Promise<void>;
  /** 由后端代取 well-known（POST /api/custom-oauth-provider/discovery） */
  discoverOidc(wellKnownUrl: string): Promise<OidcDiscovery>;
  listRatioSyncChannels(): Promise<UpstreamChannel[]>;
  fetchUpstreamRatios(req: FetchUpstreamRatiosRequest): Promise<UpstreamRatiosResult>;
  /** GET /api/option/channel_affinity_cache */
  affinityCacheStats(): Promise<AffinityCacheStats>;
  /** DELETE /api/option/channel_affinity_cache?all=true | ?rule_name= */
  clearAffinityCache(ruleName?: string): Promise<void>;
  /** 原版无此端点：live 与 demo 都诚实拒绝 */
  sendTestEmail(to: string): Promise<string>;
  /** POST /api/system-task/log-cleanup?target_timestamp= → 后台任务 */
  cleanupLogs(beforeUnix: number): Promise<LogCleanupTask>;
  /** GET /api/system-task/:task_id */
  getSystemTask(taskId: string): Promise<LogCleanupTask>;
  /** GET /api/system-task/current?type=log_cleanup */
  currentLogCleanupTask(): Promise<LogCleanupTask | null>;
  /** GET /api/performance/logs */
  getServerLogInfo(): Promise<ServerLogInfo>;
  /** DELETE /api/performance/logs?mode=by_count|by_days&value= */
  clearServerLogFiles(mode: 'by_count' | 'by_days', value: number): Promise<ServerLogCleanupResult>;
  /** GET /api/performance/stats */
  diskCacheStats(): Promise<PerformanceStats>;
  /** DELETE /api/performance/disk_cache */
  clearDiskCache(): Promise<void>;
  /** POST /api/performance/reset_stats */
  resetPerfStats(): Promise<void>;
  /** POST /api/performance/gc */
  forceGC(): Promise<void>;
  /** 浏览器读取上游发行列表并与当前版本比较 */
  checkUpdate(currentVersion: string, opts?: UpdateCheckOptions): Promise<UpdateCheckResult>;
  /** GET /api/option/model_pricing：版本化定价快照 */
  getModelPricing(): Promise<ModelPricingSnapshot>;
  /** PATCH /api/option/model_pricing；版本冲突抛 code='conflict' */
  saveModelPricing(changes: ModelPricingChange[]): Promise<string[]>;
  /** GET /api/option/model_pricing/issues */
  getModelPricingIssues(): Promise<ModelPricingIssue[]>;
  /** GET /api/channel/models_enabled */
  listEnabledModels(): Promise<string[]>;
  /** GET /api/option/waffo-pancake/catalog（同时用于校验凭据） */
  pancakeCatalog(creds: PancakeCreds): Promise<PancakeStore[]>;
  /** POST /api/option/waffo-pancake/pair：在商户下新建店铺 + 商品 */
  pancakeCreatePair(creds: PancakeCreds, returnUrl: string): Promise<PancakePairResult>;
  /** POST /api/option/waffo-pancake/save：一次写入 5 个 Pancake 选项 */
  pancakeSave(creds: PancakeCreds, returnUrl: string, storeId: string, productId: string): Promise<{ store_id: string; product_id: string }>;
  /**
   * POST /api/deployments/settings/test-connection，body {api_key?}（controller/deployment.go TestIoNetConnection）。
   * apiKey 留空 = 后端使用已保存的 model_deployment.ionet.api_key；成功 data {hardware_count,total_available}。
   */
  testIoNetConnection(apiKey?: string): Promise<IoNetConnectionResult>;
}

export interface IoNetConnectionResult {
  hardware_count: number;
  total_available: number;
}

/** 主工程可注入的传输层（带 Authorization / 401 单飞刷新 / X-Security-Proof） */
export type Transport = <T>(method: string, path: string, body?: unknown) => Promise<ApiEnvelope<T>>;

let injectedTransport: Transport | null = null;

/**
 * 主工程在 lib/api.ts 完成后调用此函数注入统一请求层。
 * 未注入时使用同源 fetch + credentials 兜底（无 access token，后端会 401）。
 */
export function configureSettingsTransport(t: Transport): void {
  injectedTransport = t;
}

async function fallbackFetch<T>(method: string, path: string, body?: unknown): Promise<ApiEnvelope<T>> {
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: {
      'Cache-Control': 'no-cache, no-store',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: ApiEnvelope<T> | null = null;
  try {
    json = (await res.json()) as ApiEnvelope<T>;
  } catch {
    json = null;
  }
  // 与 Core lib/api 一致：非 2xx 但带 success 字段的包络（如 passkey 409）原样返回，由调用方判定
  if (!res.ok && !(json && typeof json.success === 'boolean')) {
    throw new SettingsApiError(json?.message || `请求失败（HTTP ${res.status}）`, res.status);
  }
  if (!json) throw new SettingsApiError('响应不是有效 JSON', res.status);
  return json;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const t = injectedTransport ?? fallbackFetch;
  let env: ApiEnvelope<T>;
  try {
    env = await t<T>(method, path, body);
  } catch (e) {
    if (e instanceof SettingsApiError) throw e;
    const status = (e as { response?: { status?: number } })?.response?.status;
    throw new SettingsApiError(e instanceof Error ? e.message : '网络错误', status);
  }
  // HTTP 200 但 success:false 也是失败（CONTRACT-NOTES §1.1）
  if (!env || env.success !== true) {
    throw new SettingsApiError(env?.message || '服务器返回失败', 200);
  }
  return env.data;
}

/** 返回完整包络（不因 success:false 抛错），仅用于需要读取失败体的端点 */
async function rawCall<T>(method: string, path: string, body?: unknown): Promise<ApiEnvelope<T>> {
  const t = injectedTransport ?? fallbackFetch;
  try {
    const env = await t<T>(method, path, body);
    if (!env || typeof env.success !== 'boolean') throw new SettingsApiError('响应不是有效的接口包络');
    return env;
  } catch (e) {
    if (e instanceof SettingsApiError) throw e;
    throw new SettingsApiError(e instanceof Error ? e.message : '网络错误');
  }
}

/**
 * 支付类端点（topup_waffo_pancake.go）的包络是 { message: 'success' | 'error', data }，没有 success 字段。
 * 只有 message === 'success' 视为成功；失败时 data 可能是字符串原因或带 error 字段的对象。
 */
async function paymentCall<T>(method: string, path: string, body?: unknown): Promise<T> {
  const t = injectedTransport ?? fallbackFetch;
  let env: { message?: string; data?: unknown; success?: boolean };
  try {
    env = (await t<unknown>(method, path, body)) as unknown as typeof env;
  } catch (e) {
    if (e instanceof SettingsApiError) throw e;
    throw new SettingsApiError(e instanceof Error ? e.message : '网络错误');
  }
  if (env && (env.message === 'success' || env.success === true) && env.data && typeof env.data === 'object') return env.data as T;
  const d = env?.data;
  const reason =
    typeof d === 'string' ? d : d && typeof d === 'object' && typeof (d as { error?: unknown }).error === 'string' ? (d as { error: string }).error : env?.message;
  const err = new SettingsApiError(reason && reason !== 'error' ? reason : '支付接口返回失败', 200, 'payment-failed');
  (err as SettingsApiError & { detail?: unknown }).detail = d;
  throw err;
}

const isDomainChange = (d: unknown): d is PasskeyDomainChange =>
  !!d && typeof d === 'object' && typeof (d as PasskeyDomainChange).rp_id === 'string';

/** 将后端 option 列表规范化：密钥键永不进入 options，只记录"已配置/未配置" */
export function normalizeOptions(list: { key: string; value: string }[], declaredSecrets: readonly string[]): OptionsSnapshot {
  const options: OptionMap = {};
  const secrets: Record<string, SecretState> = {};
  for (const s of declaredSecrets) secrets[s] = 'unknown';
  for (const item of list) {
    if (!item || typeof item.key !== 'string') continue;
    if (isSecretKey(item.key)) {
      const v = item.value ?? '';
      // 后端可能给空串或掩码；非空即视为已配置，但绝不保存值本身
      secrets[item.key] = v.length > 0 ? 'configured' : 'empty';
      continue;
    }
    options[item.key] = item.value == null ? '' : String(item.value);
  }
  return { options, secrets };
}

export function createLiveAdapter(declaredSecrets: readonly string[]): SettingsAdapter {
  return {
    mode: 'live',
    async loadOptions() {
      const list = await call<{ key: string; value: string }[]>('GET', ENDPOINTS.listOptions.path);
      return normalizeOptions(Array.isArray(list) ? list : [], declaredSecrets);
    },
    async putOption(key, value) {
      await call<unknown>('PUT', ENDPOINTS.putOption.path, { key, value });
    },
    async putPasskeyDomains(body) {
      const env = await rawCall<PasskeyDomainChange>('PUT', ENDPOINTS.passkeyDomains.path, body);
      if (env.success && isDomainChange(env.data)) return { ok: true, change: env.data };
      // 409 PASSKEY_RP_ID_REMOVAL_CONFIRMATION_REQUIRED：data 为影响预览
      if (!env.success && isDomainChange(env.data)) return { ok: false, change: env.data, message: env.message || '需要确认域名变更' };
      throw new SettingsApiError(env.message || 'Passkey 域名更新失败', 200);
    },
    async submitPaymentCompliance() {
      return call<PaymentComplianceInfo>('POST', ENDPOINTS.paymentCompliance.path, { confirmed: true });
    },
    async listCustomOAuth() {
      const d = await call<CustomOAuthProvider[] | null>('GET', ENDPOINTS.customOAuthList.path);
      const items = Array.isArray(d) ? d : [];
      // 防御：丢弃任何 client_secret 值，只保留“是否非空”
      return items.map((p) => ({ ...p, has_secret: Boolean(p.has_secret || p.client_secret), client_secret: '' }));
    },
    async saveCustomOAuth(p) {
      const body: Partial<CustomOAuthProvider> = { ...p };
      if (!body.client_secret) delete body.client_secret; // 留空 = 不修改
      delete body.has_secret;
      let d: CustomOAuthProvider | null;
      if (p.id > 0) {
        d = await call<CustomOAuthProvider>('PUT', ENDPOINTS.customOAuthUpdate.path.replace(':id', String(p.id)), body);
      } else {
        delete body.id;
        d = await call<CustomOAuthProvider>('POST', ENDPOINTS.customOAuthSave.path, body);
      }
      return { ...p, ...(d ?? {}), client_secret: '', has_secret: Boolean(p.client_secret) || Boolean(p.has_secret) };
    },
    async deleteCustomOAuth(id) {
      await call<unknown>('DELETE', ENDPOINTS.customOAuthDelete.path.replace(':id', String(id)));
    },
    async discoverOidc(url) {
      const d = await call<{ well_known_url?: string; discovery?: OidcDiscovery } | null>('POST', ENDPOINTS.customOAuthDiscovery.path, {
        well_known_url: url,
      });
      return d?.discovery ?? {};
    },
    async listRatioSyncChannels() {
      const d = await call<UpstreamChannel[] | null>('GET', ENDPOINTS.ratioSyncChannels.path);
      return Array.isArray(d) ? d : [];
    },
    async fetchUpstreamRatios(req) {
      const d = await call<UpstreamRatiosResult | null>('POST', ENDPOINTS.ratioSyncFetch.path, req);
      return { differences: d?.differences ?? {}, prices: d?.prices ?? {}, test_results: d?.test_results ?? [] };
    },
    async affinityCacheStats() {
      const d = await call<AffinityCacheStats>('GET', ENDPOINTS.affinityCache.path);
      return {
        enabled: Boolean(d?.enabled),
        total: Number(d?.total ?? 0),
        unknown: Number(d?.unknown ?? 0),
        by_rule_name: d?.by_rule_name ?? {},
        cache_capacity: Number(d?.cache_capacity ?? 0),
        cache_algo: d?.cache_algo ?? '',
      };
    },
    async clearAffinityCache(ruleName) {
      const q = ruleName ? `rule_name=${encodeURIComponent(ruleName)}` : 'all=true';
      await call<unknown>('DELETE', `${ENDPOINTS.affinityCacheClear.path}?${q}`);
    },
    async sendTestEmail() {
      // 原版 rc.52 后端没有"测试发信"端点（router/api-router.go 无对应路由），不伪造请求
      throw new SettingsApiError('当前后端版本未提供测试发信接口。可通过「忘记密码」或邮箱验证流程实际验证 SMTP 配置。', undefined, 'unsupported');
    },
    async cleanupLogs(beforeUnix) {
      return call<LogCleanupTask>('POST', `${ENDPOINTS.logCleanup.path}?target_timestamp=${Math.floor(beforeUnix)}`);
    },
    async getSystemTask(taskId) {
      return call<LogCleanupTask>('GET', ENDPOINTS.systemTask.path.replace(':id', encodeURIComponent(taskId)));
    },
    async currentLogCleanupTask() {
      const d = await call<LogCleanupTask | null>('GET', `${ENDPOINTS.systemTaskCurrent.path}?type=log_cleanup`);
      return d ?? null;
    },
    async getServerLogInfo() {
      return call<ServerLogInfo>('GET', ENDPOINTS.serverLogFiles.path);
    },
    async clearServerLogFiles(mode, value) {
      const d = await call<ServerLogCleanupResult>('DELETE', `${ENDPOINTS.serverLogClear.path}?mode=${mode}&value=${Math.floor(value)}`);
      return { deleted_count: Number(d?.deleted_count ?? 0), freed_bytes: Number(d?.freed_bytes ?? 0) };
    },
    async diskCacheStats() {
      return call<PerformanceStats>('GET', ENDPOINTS.perfStats.path);
    },
    async clearDiskCache() {
      await call<unknown>('DELETE', ENDPOINTS.perfCacheClear.path);
    },
    async resetPerfStats() {
      await call<unknown>('POST', ENDPOINTS.perfResetStats.path);
    },
    async forceGC() {
      await call<unknown>('POST', ENDPOINTS.perfGc.path);
    },
    async checkUpdate(currentVersion, opts) {
      // 与原版一致：由浏览器直接读取上游发行列表；失败如实抛错，绝不假装"已是最新"
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      let res: Response;
      try {
        res = await fetch(ENDPOINTS.updateCheck.path, { credentials: 'omit', headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal });
      } catch {
        throw new SettingsApiError(ctrl.signal.aborted ? '检查更新超时（10 秒）' : '无法访问更新源（网络不可达或被拦截）');
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 403 || res.status === 429) throw new SettingsApiError('更新源限流，请稍后再试', res.status);
      if (!res.ok) throw new SettingsApiError(`更新源返回 HTTP ${res.status}`, res.status);
      let list: unknown;
      try {
        list = await res.json();
      } catch {
        throw new SettingsApiError('更新源返回的数据无法解析');
      }
      if (!Array.isArray(list)) throw new SettingsApiError('更新源返回的数据格式异常');
      type Rel = { tag_name: string; draft?: boolean; body?: string | null; published_at?: string | null; prerelease?: boolean; html_url?: string };
      let found: Rel | null = null;
      for (const raw of list as unknown[]) {
        const r = raw as Partial<Rel> | null;
        if (!r || typeof r.tag_name !== 'string' || r.draft === true || !parseVersion(r.tag_name)) continue;
        // 「仅正式版」通道：跳过 prerelease 标记或 alpha/beta/rc 标签
        if (opts?.includePrerelease === false && (r.prerelease === true || (parseVersion(r.tag_name)?.stage ?? 3) < 3)) continue;
        if (!found || (compareVersions(r.tag_name, found.tag_name) ?? 0) > 0) found = r as Rel;
      }
      if (!found) throw new SettingsApiError('更新源中没有可识别的发行版本');
      const best: Rel = found;
      const cmp = compareVersions(best.tag_name, currentVersion);
      if (cmp === null) throw new SettingsApiError(`无法比较当前版本「${currentVersion || '未知'}」与最新版本「${best.tag_name}」`);
      return {
        current: currentVersion,
        latest: best.tag_name,
        has_update: cmp > 0,
        prerelease: Boolean(best.prerelease),
        changelog: best.body ?? '',
        published_at: best.published_at ?? '',
        release_url: typeof best.html_url === 'string' ? best.html_url : '',
      };
    },
    async getModelPricing() {
      const d = await call<ModelPricingSnapshot | null>('GET', ENDPOINTS.modelPricingGet.path);
      if (!d || !Array.isArray(d.entries) || !d.options || typeof d.empty_version !== 'string') {
        throw new SettingsApiError('定价快照格式异常（缺少 entries / options / empty_version）');
      }
      return { entries: d.entries, options: d.options, empty_version: d.empty_version };
    },
    async saveModelPricing(changes) {
      if (!changes.length) return [];
      const env = await rawCall<{ updated_models?: string[] }>('PATCH', ENDPOINTS.modelPricing.path, { changes });
      if (env.success) return env.data?.updated_models ?? changes.map((c) => c.model_name);
      const msg = env.message || '保存模型定价失败';
      // 后端 ErrModelPricingConflict：HTTP 409 "model pricing changed; reload before saving[: 模型名]"
      if (/model pricing changed/i.test(msg)) throw new SettingsApiError(`价格已被其他会话修改，请重新加载后再保存（${msg}）`, 409, 'conflict');
      throw new SettingsApiError(msg, 400);
    },
    async getModelPricingIssues() {
      const d = await call<ModelPricingIssue[] | null>('GET', ENDPOINTS.modelPricingIssues.path);
      return Array.isArray(d) ? d : [];
    },
    async listEnabledModels() {
      const d = await call<string[] | null>('GET', ENDPOINTS.enabledModels.path);
      return Array.isArray(d) ? d.filter((x) => typeof x === 'string') : [];
    },
    async pancakeCatalog(creds) {
      // 与原版一致：凭据走查询参数；都留空时后端使用已保存凭据（本页只在用户新输入时才带私钥）
      const q = new URLSearchParams();
      if (creds.merchantId) q.set('merchant_id', creds.merchantId);
      if (creds.privateKey) q.set('private_key', creds.privateKey);
      const qs = q.toString();
      const d = await paymentCall<{ stores?: PancakeStore[] }>('GET', `${ENDPOINTS.pancakeCatalog.path}${qs ? `?${qs}` : ''}`);
      return Array.isArray(d.stores) ? d.stores.map((s) => ({ ...s, onetimeProducts: Array.isArray(s.onetimeProducts) ? s.onetimeProducts : [] })) : [];
    },
    async pancakeCreatePair(creds, returnUrl) {
      return paymentCall<PancakePairResult>('POST', ENDPOINTS.pancakePair.path, {
        merchant_id: creds.merchantId,
        private_key: creds.privateKey,
        return_url: returnUrl,
      });
    },
    async pancakeSave(creds, returnUrl, storeId, productId) {
      return paymentCall<{ store_id: string; product_id: string }>('POST', ENDPOINTS.pancakeSave.path, {
        merchant_id: creds.merchantId,
        private_key: creds.privateKey,
        return_url: returnUrl,
        store_id: storeId,
        product_id: productId,
      });
    },
    async testIoNetConnection(apiKey) {
      // 与原版 testDeploymentConnectionWithKey 一致：只有非空时才带 api_key，否则发送 {}
      const key = typeof apiKey === 'string' ? apiKey.trim() : '';
      const d = await call<Partial<IoNetConnectionResult> | null>('POST', ENDPOINTS.ioNetTestConnection.path, key ? { api_key: key } : {});
      return { hardware_count: Number(d?.hardware_count ?? 0), total_available: Number(d?.total_available ?? 0) };
    },
  };
}

/* ---------------- 版本比较（与原版 system-update/releases.ts 规则一致） ---------------- */
const STAGES: Record<string, number> = { alpha: 0, beta: 1, rc: 2, stable: 3, patch: 4 };
function parseVersion(v: string | null | undefined): { core: number[]; stage: number; seq: number; rev: number } | null {
  const m = v?.trim().match(/^v?(\d+(?:\.\d+){2,})(?:-(alpha|beta|rc|patch)(?:\.(\d+))?(?:-i18nfix\.(\d+))?)?(?:\+[\da-zA-Z.-]+)?$/);
  if (!m || (m[4] && m[2] !== 'rc')) return null;
  const core = m[1].split('.').map(Number);
  if (core.every((x) => x === 0)) return null;
  return { core, stage: STAGES[m[2] ?? 'stable'], seq: Number(m[3] ?? 0), rev: Number(m[4] ?? 0) };
}
export function compareVersions(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 | null {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.core.length, y.core.length); i++) {
    const p = x.core[i] ?? 0;
    const q = y.core[i] ?? 0;
    if (p !== q) return p < q ? -1 : 1;
  }
  for (const k of ['stage', 'seq', 'rev'] as const) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  return 0;
}
