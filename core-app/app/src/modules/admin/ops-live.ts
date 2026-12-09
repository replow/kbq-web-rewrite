/**
 * 渠道 / 模型运维扩展接口（gap-channels）。
 * - OpsApi 由 AdminApi 继承；live 实现见 createOpsLive，演示实现在 demo/channels.ts、demo/models.ts。
 * - 端点均已对照 rc.52 web/src/features/{channels,models}/{api,vendor-api}.ts、hooks/use-channel-upstream-updates.ts
 *   与 router/{channel-router,api-router}.go 核对路径与方法（未与真实后端联调）。
 */
import type {
  BalanceAllStart, BalanceTask, CodexResult, DeploymentContainer, InferenceStatus, MetadataSyncPreview, MetadataSyncResult,
  MetadataSyncSelection, ModelSquareUsage, MultiKeyAction, MultiKeyStatus, PrefillGroup, PrefillType, SquareOrder,
  UpstreamApplyAllResult, UpstreamApplyResult, UpstreamDiff, VendorOperation, VendorOperationPreview, VendorOperationResult,
} from './types';
import type { HttpMethod, HttpOptions } from './api';

export interface OpsApi {
  /* ---- channels ---- */
  /** PUT /api/channel/ {id, models}（Ollama 模型应用到渠道） */
  setChannelModels(id: number, models: string[]): Promise<void>;
  /** GET /api/channel/update_balance：排队一个「更新全部余额」系统任务 */
  updateAllChannelBalances(): Promise<BalanceAllStart>;
  /** GET /api/channel/update_balance/task/:task_id */
  balanceTask(taskId: string): Promise<BalanceTask>;
  /** POST /api/channel/multi_key/manage {action:'get_key_status'} */
  multiKeyStatus(channelId: number, q: { page: number; pageSize: number; status?: 1 | 2 | 3 }): Promise<MultiKeyStatus>;
  /** POST /api/channel/multi_key/manage；返回服务端消息 */
  manageMultiKey(channelId: number, action: MultiKeyAction, keyIndex?: number): Promise<string | null>;
  /** GET /api/channel/:id/codex/usage */
  codexUsage(channelId: number): Promise<CodexResult>;
  /** GET /api/channel/:id/codex/usage/reset-credits */
  codexResetCredits(channelId: number): Promise<CodexResult>;
  /** POST /api/channel/:id/codex/usage/reset（消耗一次重置额度） */
  resetCodexUsage(channelId: number): Promise<CodexResult>;
  /** POST /api/channel/:id/codex/refresh */
  refreshCodexCredential(channelId: number): Promise<Record<string, unknown>>;
  /** GET /api/channel/ollama/version/:id */
  ollamaVersion(channelId: number): Promise<string>;
  /** POST /api/channel/ollama/pull {channel_id, model_name}（非流式版本） */
  ollamaPull(channelId: number, model: string): Promise<string>;
  /** DELETE /api/channel/ollama/delete（请求体 {channel_id, model_name}） */
  ollamaDelete(channelId: number, model: string): Promise<void>;
  /** POST /api/channel/upstream_updates/detect {id} */
  detectUpstreamUpdates(channelId: number): Promise<UpstreamDiff>;
  /** POST /api/channel/upstream_updates/apply {id, add_models, ignore_models:[], remove_models} */
  applyUpstreamUpdates(channelId: number, add: string[], remove: string[]): Promise<UpstreamApplyResult>;
  /** POST /api/channel/upstream_updates/detect_all：启动后台任务 */
  detectAllUpstreamUpdates(): Promise<string | null>;
  /** POST /api/channel/upstream_updates/apply_all */
  applyAllUpstreamUpdates(): Promise<UpstreamApplyAllResult>;
  /** GET /api/channel/:id/{vllm|sglang}/status */
  inferenceStatus(channelId: number, provider: 'vllm' | 'sglang'): Promise<InferenceStatus>;
  /** POST /api/channel/:id/key（需 X-Security-Proof，scope channel.key.read） */
  revealChannelKey(channelId: number): Promise<string>;
  /* ---- models ---- */
  /** GET /api/models/sync_upstream/preview?locale=zh-CN */
  syncPreview(): Promise<MetadataSyncPreview>;
  /** POST /api/models/sync_upstream {locale, source_version, selections} */
  syncApply(source: { locale: string; version: string }, selections: MetadataSyncSelection[]): Promise<MetadataSyncResult>;
  /** GET /api/models/square_usage?days */
  squareUsage(days: number): Promise<ModelSquareUsage[]>;
  /** GET /api/option/ 读取 model_square_setting.*（超管） */
  getSquareOrder(): Promise<SquareOrder>;
  /** PUT /api/option/ 逐键写入变化项（超管） */
  saveSquareOrder(next: SquareOrder, prev: SquareOrder): Promise<void>;
  /** GET /api/prefill_group/?type */
  listPrefillGroups(type?: PrefillType): Promise<PrefillGroup[]>;
  /** POST / PUT /api/prefill_group/ */
  savePrefillGroup(g: Omit<PrefillGroup, 'id'> & { id?: number }): Promise<void>;
  /** DELETE /api/prefill_group/:id */
  deletePrefillGroup(id: number): Promise<void>;
  /** POST /api/vendors/operations/preview（只读预览） */
  previewVendorOperation(op: VendorOperation): Promise<VendorOperationPreview>;
  /** POST /api/vendors/operations（带 expected_version） */
  applyVendorOperation(op: VendorOperation): Promise<VendorOperationResult>;
  /** GET /api/deployments/:id */
  deploymentDetail(id: string): Promise<Record<string, unknown>>;
  /** GET /api/deployments/:id/containers */
  deploymentContainers(id: string): Promise<DeploymentContainer[]>;
  /** GET /api/deployments/:id/logs?container_id&stream&limit */
  deploymentLogs(id: string, q: { container_id: string; stream: 'stdout' | 'stderr' | 'all'; limit: number }): Promise<string>;
}

type Call = <T>(method: HttpMethod, url: string, opts?: HttpOptions) => Promise<T>;
type Raw = (method: HttpMethod, url: string, opts?: HttpOptions) => Promise<Record<string, unknown>>;
type WithProof = <T>(scope: string, method: HttpMethod, url: string, opts?: HttpOptions, ctx?: Record<string, unknown>) => Promise<T>;

export class OpsError extends Error {
  constructor(message: string) { super(message); this.name = 'AdminApiError'; }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const enc = encodeURIComponent;
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const SQUARE_KEYS = {
  mode: 'model_square_setting.sort_mode',
  metric: 'model_square_setting.sort_metric',
  days: 'model_square_setting.sort_days',
  models: 'model_square_setting.sort_models',
} as const;
export const DEFAULT_SQUARE_ORDER: SquareOrder = { mode: 'manual', metric: 'tokens', days: 7, models: [] };

export function parseSquareOrder(opts: { key: string; value: string }[]): SquareOrder {
  const get = (k: string) => opts.find((o) => o.key === k)?.value;
  const mode = get(SQUARE_KEYS.mode);
  const metric = get(SQUARE_KEYS.metric);
  const days = Number(get(SQUARE_KEYS.days));
  let models: string[] = [];
  try { models = strs(JSON.parse(get(SQUARE_KEYS.models) || '[]')); } catch { models = []; }
  return {
    mode: mode === 'usage' || mode === 'mixed' ? mode : 'manual',
    metric: metric === 'requests' ? 'requests' : 'tokens',
    days: [1, 7, 30].includes(days) ? days : 7,
    models,
  };
}

export function normPrefill(g: Record<string, unknown>): PrefillGroup {
  let items: string[] = [];
  if (Array.isArray(g.items)) items = strs(g.items);
  else if (typeof g.items === 'string') {
    try { const v = JSON.parse(g.items); items = Array.isArray(v) ? strs(v) : g.items.split(',').map((x) => x.trim()).filter(Boolean); }
    catch { items = g.items.split(',').map((x) => x.trim()).filter(Boolean); }
  }
  const t = str(g.type);
  return { id: num(g.id), name: str(g.name), type: t === 'tag' || t === 'endpoint' ? t : 'model', items, description: str(g.description) };
}

export function createOpsLive(call: Call, raw: Raw, withProof: WithProof): OpsApi {
  /** 把结果放在包络顶层的接口：success:false 视为失败 */
  const top = async (method: HttpMethod, url: string, opts?: HttpOptions, fallback = '操作失败') => {
    const r = await raw(method, url, opts);
    if (r.success !== true) throw new OpsError(str(r.message) || fallback);
    return r;
  };
  const codex = async (method: HttpMethod, url: string, fallback: string): Promise<CodexResult> => {
    const r = await top(method, url, method === 'POST' ? { body: {} } : undefined, fallback);
    return { upstream_status: typeof r.upstream_status === 'number' ? r.upstream_status : undefined, data: obj(r.data), message: str(r.message) || undefined };
  };
  const manage = (body: Record<string, unknown>) => top('POST', '/api/channel/multi_key/manage', { body }, '多 Key 操作失败');

  return {
    setChannelModels: (id, models) => call('PUT', '/api/channel/', { body: { id, models: models.join(',') } }),
    updateAllChannelBalances: async () => {
      const r = await top('GET', '/api/channel/update_balance', undefined, '更新全部余额失败');
      const d = obj(r.data);
      return { started: d.started !== false, task_id: str(d.task_id) || undefined, status: str(d.status) || undefined, simulated: false, message: str(r.message) || undefined };
    },
    balanceTask: async (taskId) => {
      const d = obj(await call<unknown>('GET', `/api/channel/update_balance/task/${enc(taskId)}`));
      const st = obj(d.state);
      const s = str(d.status);
      return {
        task_id: str(d.task_id) || taskId, status: s === 'running' || s === 'succeeded' || s === 'failed' ? s : 'pending',
        total: typeof st.total === 'number' ? st.total : undefined, processed: typeof st.processed === 'number' ? st.processed : undefined, error: str(d.error) || undefined,
      };
    },
    multiKeyStatus: async (channelId, q) => {
      const r = await manage({ channel_id: channelId, action: 'get_key_status', page: q.page, page_size: q.pageSize, status: q.status });
      const d = obj(r.data);
      return {
        keys: (Array.isArray(d.keys) ? d.keys : []).map((k) => {
          const o = obj(k); const s = num(o.status, 1);
          return { index: num(o.index), status: (s === 2 || s === 3 ? s : 1) as 1 | 2 | 3, disabled_time: num(o.disabled_time) || undefined, reason: str(o.reason) || undefined, key_preview: str(o.key_preview) || undefined };
        }),
        total: num(d.total), page: num(d.page, q.page), page_size: num(d.page_size, q.pageSize), total_pages: num(d.total_pages, 1),
        enabled_count: num(d.enabled_count), manual_disabled_count: num(d.manual_disabled_count), auto_disabled_count: num(d.auto_disabled_count),
      };
    },
    manageMultiKey: async (channelId, action, keyIndex) => str((await manage({ channel_id: channelId, action, key_index: keyIndex })).message) || null,
    codexUsage: (id) => codex('GET', `/api/channel/${id}/codex/usage`, '获取 Codex 用量失败'),
    codexResetCredits: (id) => codex('GET', `/api/channel/${id}/codex/usage/reset-credits`, '获取重置额度失败'),
    resetCodexUsage: (id) => codex('POST', `/api/channel/${id}/codex/usage/reset`, '重置用量失败'),
    refreshCodexCredential: async (id) => obj((await top('POST', `/api/channel/${id}/codex/refresh`, { body: {} }, '刷新凭据失败')).data),
    ollamaVersion: async (id) => str(obj(await call<unknown>('GET', `/api/channel/ollama/version/${id}`)).version),
    ollamaPull: async (id, model) => str((await top('POST', '/api/channel/ollama/pull', { body: { channel_id: id, model_name: model } }, '拉取模型失败')).message) || '拉取完成',
    // 原版以 DELETE + JSON 请求体调用（coreHttp 对带 body 的 DELETE 使用 deleteBody 发送）
    ollamaDelete: async (id, model) => { await top('DELETE', '/api/channel/ollama/delete', { body: { channel_id: id, model_name: model } }, '删除模型失败') },
    detectUpstreamUpdates: async (id) => {
      const d = obj(await call<unknown>('POST', '/api/channel/upstream_updates/detect', { body: { id } }));
      return { add_models: strs(d.add_models), remove_models: strs(d.remove_models) };
    },
    applyUpstreamUpdates: async (id, add, remove) => {
      const d = obj(await call<unknown>('POST', '/api/channel/upstream_updates/apply', { body: { id, add_models: add, ignore_models: [], remove_models: remove } }));
      return { added_models: strs(d.added_models), removed_models: strs(d.removed_models), remaining_models: strs(d.remaining_models), remaining_remove_models: strs(d.remaining_remove_models) };
    },
    detectAllUpstreamUpdates: async () => str((await top('POST', '/api/channel/upstream_updates/detect_all', { body: {} }, '批量检测失败')).message) || null,
    applyAllUpstreamUpdates: async () => {
      const d = obj(await call<unknown>('POST', '/api/channel/upstream_updates/apply_all', { body: {} }));
      return { processed_channels: num(d.processed_channels), added_models: num(d.added_models), removed_models: num(d.removed_models), failed_channel_ids: Array.isArray(d.failed_channel_ids) ? d.failed_channel_ids.map(Number) : [] };
    },
    inferenceStatus: async (id, provider) => {
      const d = obj(await call<unknown>('GET', `/api/channel/${id}/${provider}/status`));
      return {
        sampled_at: num(d.sampled_at, Date.now()), endpoints: obj(d.endpoints) as InferenceStatus['endpoints'], version: str(d.version),
        models: (Array.isArray(d.models) ? d.models : []).map((m) => { const o = obj(m); return { id: str(o.id), root: str(o.root), max_model_len: typeof o.max_model_len === 'number' ? o.max_model_len : null }; }),
        metrics: (Array.isArray(d.metrics) ? d.metrics : []).map((m) => { const o = obj(m); return { name: str(o.name), labels: obj(o.labels) as Record<string, string>, value: num(o.value, NaN) }; }),
        raw_metrics: str(d.raw_metrics),
      };
    },
    revealChannelKey: async (id) => str(obj(await withProof<unknown>('channel.key.read', 'POST', `/api/channel/${id}/key`, {}, { channel_id: id })).key),

    syncPreview: async () => {
      const d = obj(await call<unknown>('GET', '/api/models/sync_upstream/preview', { params: { locale: 'zh-CN' } }));
      const src = obj(d.source);
      return {
        source: { locale: str(src.locale) || 'zh-CN', version: str(src.version), models_url: str(src.models_url) || undefined, vendors_url: str(src.vendors_url) || undefined },
        candidates: (Array.isArray(d.candidates) ? d.candidates : []) as MetadataSyncPreview['candidates'],
        simulated: false,
      };
    },
    syncApply: async (source, selections) => {
      const d = obj(await call<unknown>('POST', '/api/models/sync_upstream', { body: { locale: source.locale, source_version: source.version, selections } }));
      return { created_models: strs(d.created_models), updated_models: Array.isArray(d.updated_models) ? d.updated_models.length : 0, created_vendors: strs(d.created_vendors), simulated: false };
    },
    squareUsage: async (days) => {
      const d = await call<unknown>('GET', '/api/models/square_usage', { params: { days } });
      return (Array.isArray(d) ? d : []).map((m) => { const o = obj(m); return { model_name: str(o.model_name), icon: str(o.icon) || undefined, vendor_name: str(o.vendor_name) || undefined, requests: num(o.requests), tokens: num(o.tokens) }; });
    },
    getSquareOrder: async () => parseSquareOrder(((await call<{ key: string; value: string }[] | null>('GET', '/api/option/')) ?? []).filter((o) => typeof o?.key === 'string')),
    saveSquareOrder: async (next, prev) => {
      const pairs: [string, unknown, unknown][] = [
        [SQUARE_KEYS.mode, next.mode, prev.mode], [SQUARE_KEYS.metric, next.metric, prev.metric],
        [SQUARE_KEYS.days, next.days, prev.days], [SQUARE_KEYS.models, JSON.stringify(next.models), JSON.stringify(prev.models)],
      ];
      for (const [key, value, old] of pairs) if (value !== old) await call('PUT', '/api/option/', { body: { key, value } });
    },
    listPrefillGroups: async (type) => {
      const d = await call<unknown>('GET', '/api/prefill_group/', { params: type ? { type } : undefined });
      return (Array.isArray(d) ? d : []).map((g) => normPrefill(obj(g)));
    },
    savePrefillGroup: async (g) => {
      const body = { name: g.name, type: g.type, items: g.items, description: g.description };
      await call(g.id ? 'PUT' : 'POST', '/api/prefill_group/', { body: g.id ? { id: g.id, ...body } : body });
    },
    deletePrefillGroup: async (id) => { await call('DELETE', `/api/prefill_group/${id}`); },
    previewVendorOperation: async (op) => {
      const d = obj(await call<unknown>('POST', '/api/vendors/operations/preview', { body: op }));
      const v = (x: unknown) => { const o = obj(x); return { id: num(o.id), name: str(o.name) }; };
      return {
        action: op.action, sources: (Array.isArray(d.sources) ? d.sources : []).map(v), target: d.target ? v(d.target) : null,
        models: (Array.isArray(d.models) ? d.models : []).map((m) => { const o = obj(m); return { id: num(o.id), model_name: str(o.model_name), vendor_name: str(o.vendor_name) }; }),
        version: str(d.version),
      };
    },
    applyVendorOperation: async (op) => {
      const d = obj(await call<unknown>('POST', '/api/vendors/operations', { body: op }));
      return { updated_models: Array.isArray(d.updated_models) ? d.updated_models.map(Number) : [], deleted_vendors: Array.isArray(d.deleted_vendors) ? d.deleted_vendors.map(Number) : [] };
    },
    deploymentDetail: async (id) => obj(await call<unknown>('GET', `/api/deployments/${enc(id)}`)),
    deploymentContainers: async (id) => {
      const d = obj(await call<unknown>('GET', `/api/deployments/${enc(id)}/containers`));
      return (Array.isArray(d.containers) ? d.containers : []).map((c) => { const o = obj(c); return { container_id: str(o.container_id), status: str(o.status) || undefined, public_url: str(o.public_url) || undefined }; }).filter((c) => c.container_id);
    },
    deploymentLogs: async (id, q) => {
      const d = await call<unknown>('GET', `/api/deployments/${enc(id)}/logs`, { params: { container_id: q.container_id, stream: q.stream, limit: q.limit } });
      return typeof d === 'string' ? d : '';
    },
  };
}
