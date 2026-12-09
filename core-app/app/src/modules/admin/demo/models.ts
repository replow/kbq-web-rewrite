/** 演示实现：模型元数据 / 供应商 / 部署 */
import type { AdminApi } from '../api';
import type { Deployment, DeploymentHardware, MetadataSyncCandidate, ModelMeta, PrefillGroup, SquareOrder, Vendor } from '../types';
import { channels } from './channels';
import { seedDeployments, seedModels, seedVendors } from './seedModels';
import { collection, fail, hit, kw, nextId, nowSec, paginate, run, SIMULATED_NOTE } from './store';

export const models = collection<ModelMeta>('models', seedModels);
export const vendors = collection<Vendor>('vendors', seedVendors);
export const deployments = collection<Deployment>('deployments', seedDeployments);

type ModelApi = Pick<AdminApi,
  'listModels' | 'saveModel' | 'setModelStatus' | 'deleteModels' | 'syncModels' | 'missingModels' | 'listVendors' | 'saveVendor' |
  'deleteVendor' | 'reorderVendors' | 'deploymentSettings' | 'deploymentHardware' | 'deploymentLocations' |
  'listDeployments' | 'createDeployment' | 'renameDeployment' | 'extendDeployment' |
  'updateDeploymentConfig' | 'stopDeployment' | 'deleteDeployment' |
  'syncPreview' | 'syncApply' | 'squareUsage' | 'getSquareOrder' | 'saveSquareOrder' | 'listPrefillGroups' | 'savePrefillGroup' |
  'deletePrefillGroup' | 'previewVendorOperation' | 'applyVendorOperation' | 'deploymentDetail' | 'deploymentContainers' | 'deploymentLogs'>;

export const prefillGroups = collection<PrefillGroup>('prefill_groups', () => [
  { id: 1, name: '常用对话模型', type: 'model', items: ['gpt-4o', 'gpt-4o-mini', 'claude-3-5-sonnet'], description: '演示数据' },
  { id: 2, name: '视觉能力', type: 'tag', items: ['vision', 'multimodal'], description: '演示数据' },
]);
const squareOrders = collection<SquareOrder>('square_order', () => [{ mode: 'manual', metric: 'tokens', days: 7, models: [] }]);
/** 演示供应商操作预览版本：当前供应商与模型归属的摘要 */
function opVersion() {
  const s = JSON.stringify([vendors.all().map((v) => v.id), models.all().map((m) => [m.id, m.vendor_id])]);
  return s.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(16);
}

/** 演示硬件与位置（形状对齐 rc.52 hardware-types / available-replicas，数值为示例） */
const DEMO_HARDWARE: DeploymentHardware[] = [
  { id: '101', label: 'NVIDIA H100 80GB', max_gpus: 8 },
  { id: '102', label: 'NVIDIA A100 80GB', max_gpus: 8 },
  { id: '103', label: 'NVIDIA L40S', max_gpus: 4 },
  { id: '104', label: 'NVIDIA RTX 4090', max_gpus: 2 },
];
const DEMO_LOCATIONS = [
  { id: '1', name: 'us-east' }, { id: '2', name: 'us-west' }, { id: '3', name: 'eu-central' }, { id: '4', name: 'ap-southeast' },
];

const csv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** 按命名规则判断模型元数据是否覆盖某个模型名 */
function ruleMatch(m: ModelMeta, name: string) {
  switch (m.name_rule) {
    case 1: return name.startsWith(m.model_name);
    case 2: return name.includes(m.model_name);
    case 3: return name.endsWith(m.model_name);
    default: return name === m.model_name;
  }
}

function channelModelNames(): string[][] {
  return channels.all().map((c) => csv(c.models));
}

function withBound(list: ModelMeta[]): ModelMeta[] {
  const ch = channelModelNames();
  return list.map((m) => ({ ...m, bound_channels: ch.filter((names) => names.some((n) => ruleMatch(m, n))).length }));
}

function withCounts(list: Vendor[]): Vendor[] {
  const ms = models.all();
  return list.map((v) => ({ ...v, model_count: ms.filter((m) => m.vendor_id === v.id).length }));
}

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
function checkEnv(env: { key: string; value: string }[]) {
  const seen = new Set<string>();
  for (const e of env) {
    const k = e.key.trim();
    if (!k) continue;
    if (!ENV_KEY.test(k)) fail(`环境变量名「${k}」不合法（仅字母、数字、下划线，且不能以数字开头）`);
    if (seen.has(k)) fail(`环境变量「${k}」重复`);
    seen.add(k);
  }
  return Array.from(seen);
}

function mustDep(list: Deployment[], id: string) {
  const d = list.find((x) => x.id === id);
  if (!d) fail('部署不存在或已被删除');
  return d;
}

export const modelApi: ModelApi = {
  listModels: (q) => run(() => {
    const k = kw(q.keyword);
    const vlist = vendors.all();
    const list = withBound(models.all()).filter((m) => {
      const vname = vlist.find((v) => v.id === m.vendor_id)?.name;
      return hit(k, m.model_name, m.description, m.tags, vname) &&
        (!q.vendor || q.vendor === 'all' || (q.vendor === 'none' ? m.vendor_id === null : String(m.vendor_id) === q.vendor)) &&
        (!q.status || q.status === 'all' || String(m.status) === q.status) &&
        (!q.tag || m.tags.toLowerCase().includes(q.tag.toLowerCase()));
    }).sort((a, b) => b.updated_time - a.updated_time || a.id - b.id);
    return paginate(list, q.page, q.pageSize);
  }),

  saveModel: (m) => run(() => {
    const name = m.model_name.trim();
    if (!name) fail('模型名称不能为空');
    if (name.length > 128) fail('模型名称不能超过 128 个字符');
    if (m.vendor_id !== undefined && m.vendor_id !== null && !vendors.all().some((v) => v.id === m.vendor_id)) fail('所选供应商不存在');
    if (m.context_length !== undefined && (m.context_length < 0 || !Number.isFinite(m.context_length))) fail('上下文长度必须是非负数');
    if (m.max_output !== undefined && (m.max_output < 0 || !Number.isFinite(m.max_output))) fail('最大输出必须是非负数');
    if (m.price_override) {
      const p = m.price_override;
      if ([p.input, p.output, p.cache ?? 0].some((x) => !Number.isFinite(x) || x < 0)) fail('价格必须是非负数');
    }
    if (m.name_rule !== undefined && ![0, 1, 2, 3].includes(m.name_rule)) fail('无效的命名规则');
    const saved = models.mutate((list) => {
      const dup = list.find((x) => x.model_name === name && (x.name_rule ?? 0) === (m.name_rule ?? 0) && x.id !== m.id);
      if (dup) fail(`模型「${name}」已存在`);
      const now = nowSec();
      if (m.id) {
        const cur = list.find((x) => x.id === m.id);
        if (!cur) fail('模型不存在或已被删除');
        Object.assign(cur, { ...m, model_name: name, id: cur.id, created_time: cur.created_time, updated_time: now });
        return cur;
      }
      const created: ModelMeta = {
        id: nextId(list), model_name: name, description: m.description ?? '', icon: m.icon ?? '', tags: m.tags ?? '',
        vendor_id: m.vendor_id ?? null, context_length: m.context_length ?? 0, max_output: m.max_output ?? 0,
        status: m.status ?? 1, price_override: m.price_override ?? null, name_rule: m.name_rule ?? 0,
        sync_official: m.sync_official ?? false, bound_channels: 0, enable_groups: m.enable_groups ?? ['default'],
        created_time: now, updated_time: now,
      };
      list.push(created);
      return created;
    });
    return withBound([saved])[0];
  }),

  setModelStatus: (id, status) => run(() => {
    models.mutate((list) => {
      const cur = list.find((x) => x.id === id);
      if (!cur) fail('模型不存在或已被删除');
      cur.status = status;
      cur.updated_time = nowSec();
    });
  }),

  deleteModels: (ids, opts) => run(() => {
    if (!ids.length) fail('请先选择要删除的模型');
    let deleted = 0;
    models.mutate((list) => {
      for (let i = list.length - 1; i >= 0; i--) if (ids.includes(list[i].id)) { list.splice(i, 1); deleted++; }
    });
    // 演示态不改动渠道与定价：如实返回 0 个受影响渠道
    void opts;
    return { deleted_count: deleted, updated_channels: 0 };
  }),

  syncModels: (opts) => run(() => {
    // 不连接官方元数据源：不创建、不覆盖任何记录，仅如实统计会参与同步的条目数
    const eligible = models.all().filter((m) => m.sync_official).length;
    void opts;
    return { created: 0, updated: 0, skipped: eligible, created_vendors: 0, simulated: true };
  }),

  missingModels: () => run(() => {
    const ms = models.all();
    const used = new Set(channelModelNames().flat());
    return Array.from(used).filter((n) => !ms.some((m) => ruleMatch(m, n))).sort();
  }),

  listVendors: (q) => run(() => {
    const k = kw(q.keyword);
    const list = withCounts(vendors.all())
      .filter((v) => hit(k, v.name, v.description) &&
        (!q.linked || q.linked === 'all' || (q.linked === 'linked' ? v.model_count > 0 : v.model_count === 0)))
      .sort((a, b) => a.sort - b.sort || a.id - b.id);
    return paginate(list, q.page, q.pageSize);
  }),

  saveVendor: (v) => run(() => {
    const name = v.name.trim();
    if (!name) fail('供应商名称不能为空');
    if (name.length > 64) fail('供应商名称不能超过 64 个字符');
    const saved = vendors.mutate((list) => {
      if (list.some((x) => x.name === name && x.id !== v.id)) fail(`供应商「${name}」已存在`);
      if (v.id) {
        const cur = list.find((x) => x.id === v.id);
        if (!cur) fail('供应商不存在或已被删除');
        Object.assign(cur, { ...v, name, id: cur.id, created_time: cur.created_time });
        return cur;
      }
      const created: Vendor = {
        id: nextId(list), name, description: v.description ?? '', icon: v.icon ?? '', status: v.status ?? 1,
        sort: list.reduce((m, x) => Math.max(m, x.sort), 0) + 1, model_count: 0, created_time: nowSec(),
      };
      list.push(created);
      return created;
    });
    return withCounts([saved])[0];
  }),

  deleteVendor: (id) => run(() => {
    vendors.mutate((list) => {
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) fail('供应商不存在或已被删除');
      list.splice(i, 1);
    });
    // 关联模型解除供应商归属（模型本身保留）
    models.mutate((list) => { list.forEach((m) => { if (m.vendor_id === id) m.vendor_id = null; }); });
  }),

  reorderVendors: (ids) => run(() => {
    vendors.mutate((list) => {
      if (ids.length !== list.length || !list.every((v) => ids.includes(v.id))) fail('排序列表与当前供应商不一致，请刷新后重试');
      list.forEach((v) => { v.sort = ids.indexOf(v.id) + 1; });
    });
  }),

  listDeployments: (q) => run(() => {
    const k = kw(q.keyword);
    const now = nowSec();
    const list = deployments.all()
      .map((d) => (d.status === 'running' && d.expires_at < now ? { ...d, status: 'expired' as const, endpoint: '' } : d))
      .filter((d) => hit(k, d.id, d.name, d.model, d.hardware, d.region) && (!q.status || q.status === 'all' || d.status === q.status))
      .sort((a, b) => b.created_time - a.created_time);
    return paginate(list, q.page, q.pageSize);
  }),

  deploymentSettings: () => run(() => ({ enabled: true, message: `${SIMULATED_NOTE}：部署服务为演示启用状态` })),

  deploymentHardware: () => run(() => DEMO_HARDWARE.map((h) => ({ ...h }))),

  deploymentLocations: (hardwareId, gpuCount) => run(() => {
    const hw = DEMO_HARDWARE.find((h) => h.id === hardwareId);
    if (!hw) fail('请选择有效的硬件');
    if (gpuCount > hw.max_gpus) return [];
    // 示例：高端卡只在部分位置有货
    return hw.max_gpus >= 8 ? DEMO_LOCATIONS.slice(0, 3) : DEMO_LOCATIONS.slice();
  }),

  createDeployment: (d) => run(() => {
    if (!d.name.trim()) fail('部署名称不能为空');
    if (!d.image_url.trim()) fail('请填写镜像地址');
    const hw = DEMO_HARDWARE.find((h) => h.id === d.hardware_id);
    if (!hw) fail('请选择硬件');
    if (!d.location_ids.length) fail('请至少选择一个部署位置');
    if (!Number.isInteger(d.gpu_count) || d.gpu_count < 1 || d.gpu_count > hw.max_gpus) fail(`GPU 数量需为 1–${hw.max_gpus}`);
    if (!Number.isInteger(d.replicas) || d.replicas < 1 || d.replicas > 10) fail('副本数需为 1–10');
    if (!Number.isInteger(d.hours) || d.hours < 1 || d.hours > 720) fail('时长需为 1–720 小时');
    if (!Number.isInteger(d.traffic_port) || d.traffic_port < 1 || d.traffic_port > 65535) fail('端口需为 1–65535');
    const env_keys = checkEnv([...d.env, ...d.secret_env]);
    const now = nowSec();
    const region = d.location_ids.map((id) => DEMO_LOCATIONS.find((l) => l.id === id)?.name ?? id).join(', ');
    // 仅在本地记录一条 pending 部署：演示模式不调用算力平台，因此它永远不会变为 running
    deployments.mutate((list) => {
      if (list.some((x) => x.name === d.name.trim())) fail('名称已被占用');
      list.push({
        id: `dep-demo-${now.toString(16).slice(-6)}${list.length}`, name: d.name.trim(), model: d.image_url.trim(),
        provider: 'io.net', hardware: hw.label, gpu_count: d.gpu_count, replicas: d.replicas, region,
        status: 'pending', status_text: 'deployment requested', endpoint: '', hourly_cost: Math.round(d.gpu_count * d.replicas * 1.45 * 100) / 100,
        expires_at: now + d.hours * 3600, created_time: now, env_keys,
      });
    });
  }),

  renameDeployment: (id, name) => run(() => {
    if (!name.trim()) fail('部署名称不能为空');
    deployments.mutate((list) => { mustDep(list, id).name = name.trim(); });
  }),

  extendDeployment: (id, hours) => run(() => {
    if (!Number.isInteger(hours) || hours < 1 || hours > 720) fail('延长时长需为 1–720 小时');
    deployments.mutate((list) => {
      const d = mustDep(list, id);
      if (d.status === 'stopped' || d.status === 'failed') fail('已停止或失败的部署不能续期');
      const now = nowSec();
      d.expires_at = Math.max(d.expires_at, now) + hours * 3600;
      if (d.status === 'expired') d.status = 'pending';
    });
  }),

  updateDeploymentConfig: (id, cfg) => run(() => {
    if (cfg.traffic_port !== undefined && (!Number.isInteger(cfg.traffic_port) || cfg.traffic_port < 1 || cfg.traffic_port > 65535)) fail('端口需为 1–65535');
    const keys = checkEnv([...cfg.env, ...cfg.secret_env]);
    deployments.mutate((list) => {
      const d = mustDep(list, id);
      if (d.status !== 'running' && d.status !== 'pending') fail('仅运行中或排队中的部署可以修改配置');
      if (cfg.image_url?.trim()) d.model = cfg.image_url.trim();
      // 只写字段：仅记录新提交的变量名，未提交的已有变量保持不变
      d.env_keys = Array.from(new Set([...d.env_keys, ...keys]));
    });
  }),

  stopDeployment: (id) => run(() => {
    deployments.mutate((list) => {
      const d = mustDep(list, id);
      if (d.status === 'stopped' || d.status === 'expired') fail('该部署已停止');
      d.status = 'stopped';
      d.endpoint = '';
    });
  }),

  deleteDeployment: (id) => run(() => {
    deployments.mutate((list) => {
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) fail('部署不存在或已被删除');
      if (list[i].status === 'running') fail('请先停止运行中的部署再删除');
      list.splice(i, 1);
    });
  }),

  /* ---------- 运维扩展 ---------- */
  syncPreview: () => run(() => {
    // 不连接官方元数据源：候选项由本地数据生成，字段值一律带「示例」标记，界面以 simulated 标注
    const ms = models.all();
    const used = Array.from(new Set(channelModelNames().flat())).filter((n) => !ms.some((m) => ruleMatch(m, n))).sort();
    const cands: MetadataSyncCandidate[] = [
      ...used.slice(0, 6).map((n) => ({
        model_name: n, kind: 'create' as const, record_version: '', scope: 'catalog' as const,
        fields: [{ field: 'description' as const, local: '', upstream: `（示例）${n} 的官方描述` }, { field: 'tags' as const, local: '', upstream: '示例' }],
      })),
      ...ms.filter((m) => m.sync_official).slice(0, 4).map((m) => ({
        model_name: m.model_name, kind: 'update' as const, record_version: String(m.updated_time), scope: 'site' as const,
        fields: [{ field: 'description' as const, local: m.description, upstream: `（示例）${m.model_name} 的官方描述` }],
      })),
      ...ms.filter((m) => !m.sync_official).slice(0, 2).map((m) => ({ model_name: m.model_name, kind: 'unchanged' as const, record_version: String(m.updated_time), fields: [] })),
    ];
    return { source: { locale: 'zh-CN', version: 'demo' }, candidates: cands, simulated: true };
  }),
  syncApply: (_src, selections) => run(() => {
    if (!selections.length) fail('请至少选择一个模型');
    return { created_models: [], updated_models: 0, created_vendors: [], simulated: true };
  }),
  squareUsage: () => run(() => models.all().filter((m) => m.status === 1).map((m) => ({
    model_name: m.model_name, icon: m.icon || undefined, vendor_name: vendors.all().find((v) => v.id === m.vendor_id)?.name,
    // 演示无真实调用：用量为 0，排序退回按名称
    requests: 0, tokens: 0,
  }))),
  getSquareOrder: () => run(() => squareOrders.all()[0]),
  saveSquareOrder: (next) => run(() => {
    if (![1, 7, 30].includes(next.days)) fail('统计周期只能是 1、7 或 30 天');
    squareOrders.mutate((list) => { list.splice(0, list.length, { ...next, models: Array.from(new Set(next.models)) }); });
  }),
  listPrefillGroups: (type) => run(() => prefillGroups.all().filter((g) => !type || g.type === type).sort((a, b) => a.id - b.id)),
  savePrefillGroup: (g) => run(() => {
    const name = g.name.trim();
    if (!name) fail('请填写分组名称');
    if (!g.items.length) fail('请至少填写一个条目');
    prefillGroups.mutate((list) => {
      if (list.some((x) => x.name === name && x.id !== g.id)) fail('已存在同名预填分组');
      if (g.id) { const cur = list.find((x) => x.id === g.id); if (!cur) fail('预填分组不存在或已被删除'); Object.assign(cur, { ...g, name }); }
      else list.push({ ...g, name, id: nextId(list) });
    });
  }),
  deletePrefillGroup: (id) => run(() => {
    prefillGroups.mutate((list) => { const i = list.findIndex((x) => x.id === id); if (i < 0) fail('预填分组不存在或已被删除'); list.splice(i, 1); });
  }),
  previewVendorOperation: (op) => run(() => {
    const vs = vendors.all(), ms = models.all();
    const name = (id?: number | null) => vs.find((v) => v.id === id)?.name ?? '';
    const target = op.action === 'delete' ? null : op.target_vendor_id ? vs.find((v) => v.id === op.target_vendor_id) : null;
    if (op.action !== 'delete' && op.target_vendor_id && !target) fail('目标供应商不存在');
    if (op.action === 'merge' && !op.target_vendor_id) fail('请选择保留的供应商');
    const sources = (op.vendor_ids ?? []).map((id) => { const v = vs.find((x) => x.id === id); if (!v) fail('来源供应商不存在'); return { id: v.id, name: v.name }; });
    const affected = op.action === 'assign' ? ms.filter((m) => op.model_ids?.includes(m.id)) : ms.filter((m) => m.vendor_id !== null && op.vendor_ids?.includes(m.vendor_id));
    if (op.action === 'delete' && affected.length) fail(`所选供应商仍有 ${affected.length} 个关联模型，请先转移或清除归属`);
    return {
      action: op.action, sources, target: target ? { id: target.id, name: target.name } : null,
      models: affected.map((m) => ({ id: m.id, model_name: m.model_name, vendor_name: name(m.vendor_id) })), version: opVersion(),
    };
  }),
  applyVendorOperation: (op) => run(() => {
    if (op.expected_version !== opVersion()) fail('供应商数据已变化，请重新预览后再应用');
    const updated: number[] = [];
    models.mutate((list) => list.forEach((m) => {
      const hitIt = op.action === 'assign' ? op.model_ids?.includes(m.id) : op.action === 'merge' && m.vendor_id !== null && op.vendor_ids?.includes(m.vendor_id);
      if (hitIt) { m.vendor_id = op.target_vendor_id ? op.target_vendor_id : null; m.updated_time = nowSec(); updated.push(m.id); }
    }));
    const deleted = op.action === 'assign' ? [] : (op.vendor_ids ?? []).filter((id) => id !== op.target_vendor_id);
    if (deleted.length) vendors.mutate((list) => { for (let i = list.length - 1; i >= 0; i--) if (deleted.includes(list[i].id)) list.splice(i, 1); });
    return { updated_models: updated, deleted_vendors: deleted };
  }),
  deploymentDetail: (id) => run(() => {
    const d = mustDep(deployments.all(), id);
    return { id: d.id, status: d.status_text ?? d.status, brand_name: '', hardware_name: d.hardware, total_gpus: d.gpu_count * d.replicas, locations: d.region.split(',').map((x) => ({ name: x.trim() })), note: DEPLOYMENT_NOTE };
  }),
  // 演示不调用算力平台：没有容器，也没有日志
  deploymentContainers: (id) => run(() => { mustDep(deployments.all(), id); return []; }),
  deploymentLogs: () => run(() => fail(`${SIMULATED_NOTE}：演示部署没有真实容器，无日志可读取`)),
};

export const DEPLOYMENT_NOTE = `${SIMULATED_NOTE}：演示部署只写入本地记录，不会真正分配 GPU，新建的部署保持「排队中」。`;
