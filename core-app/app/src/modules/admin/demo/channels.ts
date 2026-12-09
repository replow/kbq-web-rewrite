/** 演示实现：渠道 */
import type { AdminApi } from '../api';
import { LIVE_PROVIDERS } from '../api';
import type { Channel, ChannelDraft, MultiKeyItem, PriorityChange, PriorityOrder } from '../types';
import { DEMO_GROUPS, seedChannels } from './seedChannels';
import { collection, fail, hit, kw, nextId, nowSec, paginate, run, SIMULATED_NOTE } from './store';

export const channels = collection<Channel>('channels', seedChannels);

type ChannelApi = Pick<AdminApi,
  'providers' | 'groups' | 'listChannels' | 'saveChannel' | 'copyChannel' | 'deleteChannels' |
  'setChannelStatus' | 'setChannelTag' | 'testChannel' | 'updateChannelBalance' | 'setChannelPriority' |
  'getChannelPriorityOrder' | 'moveChannelPriority' |
  'fetchUpstreamModels' | 'startPluginLogin' | 'continuePluginLogin' | 'completePluginOAuth' |
  'setChannelModels' | 'updateAllChannelBalances' | 'balanceTask' | 'multiKeyStatus' | 'manageMultiKey' |
  'codexUsage' | 'codexResetCredits' | 'resetCodexUsage' | 'refreshCodexCredential' |
  'ollamaVersion' | 'ollamaPull' | 'ollamaDelete' | 'detectUpstreamUpdates' | 'applyUpstreamUpdates' |
  'detectAllUpstreamUpdates' | 'applyAllUpstreamUpdates' | 'inferenceStatus' | 'revealChannelKey'>;

/** 演示多 Key 状态：只记录序号与启停，不保存任何密钥内容 */
interface KeyState { id: number; keys: MultiKeyItem[] }
const keyStates = collection<KeyState>('channel_keys', () => []);
function keysOf(list: KeyState[], c: Channel): MultiKeyItem[] {
  let st = list.find((x) => x.id === c.id);
  if (!st) { st = { id: c.id, keys: [] }; list.push(st); }
  // 与渠道 key_count 对齐：新增的序号默认启用
  while (st.keys.length < c.key_count) st.keys.push({ index: st.keys.length, status: 1, key_preview: `演示密钥 #${st.keys.length + 1}（不含真实内容）` });
  if (st.keys.length > c.key_count) st.keys.length = c.key_count;
  return st.keys;
}
const UPSTREAM_NOTE = `${SIMULATED_NOTE}，未执行`;

/** 演示用优先级快照：revision = 优先级串的简单摘要，与原版一样用于检测并发修改 */
function priorityOrder(changes: PriorityChange[] = []): PriorityOrder {
  const items = channels.all().map((c) => ({ id: c.id, priority: c.priority })).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || b.id - a.id);
  const revision = items.map((i) => `${i.id}:${i.priority}`).join(',').split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(16);
  return { revision, items, changes };
}

const splitCsv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const uniqCsv = (s: string) => Array.from(new Set(splitCsv(s))).join(',');

function checkJson(label: string, v: string) {
  if (!v.trim()) return;
  try {
    const o = JSON.parse(v);
    if (o === null || typeof o !== 'object' || Array.isArray(o)) fail(`${label}必须是 JSON 对象`);
  } catch (e) {
    if (e instanceof Error && e.message.endsWith('JSON 对象')) throw e;
    fail(`${label}不是合法的 JSON`);
  }
}

function countKeys(key: string, type: number) {
  // Vertex / Bedrock 等 JSON 凭据整体算一个；其余按行拆分
  const t = key.trim();
  if (!t) return 0;
  if (t.startsWith('{') || t.startsWith('[') || type === 41 || type === 33) return 1;
  return t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length;
}

function validate(d: ChannelDraft, isNew: boolean) {
  if (!d.name.trim()) fail('渠道名称不能为空');
  if (d.name.trim().length > 64) fail('渠道名称不能超过 64 个字符');
  if (!LIVE_PROVIDERS.some((p) => p.id === d.type)) fail('请选择有效的渠道类型');
  if (!splitCsv(d.group).length) fail('至少选择一个分组');
  if (!splitCsv(d.models).length) fail('至少填写一个模型');
  if (!Number.isInteger(d.priority)) fail('优先级必须是整数');
  if (!Number.isInteger(d.weight) || d.weight < 0) fail('权重必须是非负整数');
  if (d.base_url.trim() && !/^https?:\/\/[^\s]+$/i.test(d.base_url.trim())) fail('代理地址必须以 http:// 或 https:// 开头');
  if (isNew && d.type !== 900 && !d.key.trim()) fail('新建渠道必须填写密钥');
  checkJson('模型重定向', d.model_mapping);
  checkJson('状态码复写', d.status_code_mapping);
  checkJson('参数覆盖', d.param_override);
  checkJson('请求头覆盖', d.header_override);
  if (d.advanced_custom !== undefined) {
    checkJson('高级自定义配置', d.advanced_custom);
    if (d.type === 58 && !d.advanced_custom.trim()) fail('高级自定义渠道至少需要一条路由');
  }
  if (![1, 2, 3].includes(d.status)) fail('无效的渠道状态');
}

function mustFind(list: Channel[], id: number) {
  const c = list.find((x) => x.id === id);
  if (!c) fail(`渠道 #${id} 不存在或已被删除`);
  return c;
}

function matchStatus(c: Channel, s?: string) {
  if (!s || s === 'all') return true;
  if (s === 'enabled') return c.status === 1;
  if (s === 'disabled') return c.status !== 1;
  return String(c.status) === s;
}

export const channelApi: ChannelApi = {
  providers: () => LIVE_PROVIDERS,

  groups: () => run(() => {
    const set = new Set(DEMO_GROUPS);
    channels.all().forEach((c) => splitCsv(c.group).forEach((g) => set.add(g)));
    return Array.from(set);
  }),

  listChannels: (q) => run(() => {
    const k = kw(q.keyword);
    let list = channels.all().filter((c) =>
      hit(k, c.id, c.name, c.base_url, c.remark, c.tag, c.models) &&
      matchStatus(c, q.status) &&
      (!q.type || q.type === 'all' || String(c.type) === q.type) &&
      (!q.group || q.group === 'all' || splitCsv(c.group).includes(q.group)) &&
      (!q.model || splitCsv(c.models).some((m) => m.toLowerCase().includes(q.model!.toLowerCase()))) &&
      (!q.tag || q.tag === 'all' || c.tag === q.tag));
    const sort = q.sort ?? 'priority';
    list = list.sort((a, b) => {
      if (sort === 'id') return b.id - a.id;
      if (sort === 'response_time') {
        // 未测试（0）排在最后
        const ra = a.response_time || Number.MAX_SAFE_INTEGER, rb = b.response_time || Number.MAX_SAFE_INTEGER;
        return ra - rb || a.id - b.id;
      }
      if (sort === 'balance') return b.balance - a.balance || a.id - b.id;
      return b.priority - a.priority || b.weight - a.weight || a.id - b.id;
    });
    return paginate(list, q.page, q.pageSize);
  }),

  saveChannel: (d) => run(() => {
    const isNew = !d.id;
    validate(d, isNew);
    return channels.mutate((list) => {
      const nameTaken = list.some((c) => c.name === d.name.trim() && c.id !== d.id);
      if (nameTaken) fail('已存在同名渠道');
      const add = countKeys(d.key, d.type);
      const base = {
        name: d.name.trim(), type: d.type, status: d.status, group: uniqCsv(d.group), models: uniqCsv(d.models),
        tag: d.tag.trim(), priority: d.priority, weight: d.weight, base_url: d.base_url.trim().replace(/\/+$/, ''),
        model_mapping: d.model_mapping, status_code_mapping: d.status_code_mapping, param_override: d.param_override,
        header_override: d.header_override, test_model: d.test_model.trim(), auto_ban: d.auto_ban, remark: d.remark,
        ...(d.pass_through_body !== undefined ? { pass_through_body: d.pass_through_body } : {}),
        ...(d.advanced_custom !== undefined ? { advanced_custom: d.advanced_custom.trim() ? JSON.stringify(JSON.parse(d.advanced_custom), null, 2) : undefined } : {}),
      };
      if (isNew) {
        const c: Channel = {
          id: nextId(list), ...base,
          key_configured: add > 0 || d.type === 900, key_count: add,
          multi_key_mode: add > 1 ? d.multi_key_mode : undefined,
          balance: 0, balance_updated_time: 0, response_time: 0, test_time: 0, used_quota: 0,
          created_time: nowSec(), plugin_key: d.type === 900 ? 'codex-login' : undefined,
        };
        list.push(c);
        return c;
      }
      const c = mustFind(list, d.id!);
      // 密钥留空 = 不修改；append 追加行数，replace 整体替换
      const keyCount = add === 0 ? c.key_count : d.key_input_mode === 'append' ? c.key_count + add : add;
      Object.assign(c, base, {
        key_count: keyCount,
        key_configured: keyCount > 0 || d.type === 900,
        multi_key_mode: keyCount > 1 ? d.multi_key_mode : undefined,
      });
      return c;
    });
  }),

  copyChannel: (id) => run(() => channels.mutate((list) => {
    const src = mustFind(list, id);
    const c: Channel = {
      ...src, id: nextId(list), name: `${src.name}_复制`, status: 2,
      balance: 0, balance_updated_time: 0, response_time: 0, test_time: 0, used_quota: 0, created_time: nowSec(),
    };
    list.push(c);
    return c;
  })),

  deleteChannels: (ids) => run(() => {
    if (!ids.length) fail('请先选择要删除的渠道');
    channels.mutate((list) => {
      ids.forEach((id) => mustFind(list, id));
      for (let i = list.length - 1; i >= 0; i--) if (ids.includes(list[i].id)) list.splice(i, 1);
    });
  }),

  setChannelStatus: (ids, enabled) => run(() => {
    if (!ids.length) fail('请先选择渠道');
    channels.mutate((list) => { ids.forEach((id) => { mustFind(list, id).status = enabled ? 1 : 2; }); });
  }),

  setChannelTag: (ids, tag) => run(() => {
    if (!ids.length) fail('请先选择渠道');
    if (tag.length > 32) fail('标签不能超过 32 个字符');
    channels.mutate((list) => { ids.forEach((id) => { mustFind(list, id).tag = tag.trim(); }); });
  }),

  testChannel: (id, model) => run(() => {
    const c = mustFind(channels.all(), id);
    const m = model || c.test_model || splitCsv(c.models)[0] || '';
    if (m && !splitCsv(c.models).includes(m)) fail(`模型 ${m} 不在该渠道的模型列表中`);
    return {
      ok: false,
      time_ms: 0,
      message: `${SIMULATED_NOTE}：未向「${c.name}」发送测试请求（模型 ${m || '未指定'}），响应时间保持原值。`,
      simulated: true,
    };
  }),

  updateChannelBalance: (id) => run(() => {
    const c = mustFind(channels.all(), id);
    // 不改动余额：返回仓库中的历史值并标记 simulated
    return { balance: c.balance, simulated: true };
  }),

  setChannelPriority: (id, priority) => run(() => {
    if (!Number.isInteger(priority)) fail('优先级必须是整数');
    channels.mutate((list) => { mustFind(list, id).priority = priority; });
  }),

  getChannelPriorityOrder: () => run(() => priorityOrder()),

  moveChannelPriority: (move) => run(() => {
    const cur = priorityOrder();
    if (move.revision !== cur.revision) fail('渠道优先级已被其他操作修改，请刷新后重试');
    if (move.id === undefined || move.target_id === undefined || !move.position) fail('缺少要移动的渠道或目标渠道');
    if (move.id === move.target_id) return cur;
    const changes: PriorityChange[] = [];
    const apply = () => channels.mutate((list) => {
      const c = mustFind(list, move.id!);
      const t = mustFind(list, move.target_id!);
      // 演示语义：同级 = 目标优先级；之前 = 目标 +1；之后 = 目标 −1（原版由后端重排整组优先级）
      const next = move.position === 'same' ? t.priority : move.position === 'before' ? t.priority + 1 : t.priority - 1;
      changes.push({ id: c.id, previous: c.priority, priority: next });
      c.priority = next;
    });
    if (!move.preview) apply();
    return priorityOrder(changes);
  }),

  fetchUpstreamModels: (input) => run<string[]>(() => {
    if (!LIVE_PROVIDERS.some((p) => p.id === input.type)) fail('请选择有效的渠道类型');
    return fail(`${SIMULATED_NOTE}，无法获取上游模型列表；请手动填写模型。`);
  }),

  startPluginLogin: (channelId) => run(() => {
    const c = mustFind(channels.all(), channelId);
    if (!c.plugin_key) fail('该渠道不是插件渠道，无需插件登录');
    return fail(`${SIMULATED_NOTE}，插件登录（OAuth 授权）不可用。`);
  }),

  continuePluginLogin: () => run(() => fail(`${SIMULATED_NOTE}，插件登录不可用。`)),

  completePluginOAuth: (key, params) => run(() => {
    if (!params.code && !params.state) return { ok: false, message: '回调缺少 code 或 state 参数' };
    return { ok: false, message: `${SIMULATED_NOTE}：插件「${key}」的授权码未被交换，渠道凭据未更新。` };
  }),

  /* ---------- 运维扩展：凡需连接上游的动作一律诚实拒绝，本地可完成的动作只改本地仓库 ---------- */
  setChannelModels: (id, ms) => run(() => {
    const names = Array.from(new Set(ms.map((x) => x.trim()).filter(Boolean)));
    if (!names.length) fail('至少保留一个模型');
    channels.mutate((list) => { mustFind(list, id).models = names.join(','); });
  }),

  updateAllChannelBalances: () => run(() => ({ started: false, simulated: true, message: `${SIMULATED_NOTE}：未创建余额更新任务，各渠道余额保持原值。` })),
  balanceTask: (taskId) => run(() => fail(`${SIMULATED_NOTE}：不存在任务 ${taskId}`)),

  multiKeyStatus: (channelId, q) => run(() => {
    const c = mustFind(channels.all(), channelId);
    if (c.key_count < 2) fail('该渠道不是多 Key 渠道');
    const all = keyStates.mutate((list) => keysOf(list, c));
    const filtered = q.status ? all.filter((k) => k.status === q.status) : all;
    const size = Math.max(1, q.pageSize);
    const pages = Math.max(1, Math.ceil(filtered.length / size));
    const page = Math.min(Math.max(1, q.page), pages);
    return {
      keys: filtered.slice((page - 1) * size, page * size), total: filtered.length, page, page_size: size, total_pages: pages,
      enabled_count: all.filter((k) => k.status === 1).length, manual_disabled_count: all.filter((k) => k.status === 2).length,
      auto_disabled_count: all.filter((k) => k.status === 3).length,
    };
  }),

  manageMultiKey: (channelId, action, keyIndex) => run(() => {
    const c = mustFind(channels.all(), channelId);
    let removed = 0;
    keyStates.mutate((list) => {
      const keys = keysOf(list, c);
      const at = (i?: number) => { const k = keys.find((x) => x.index === i); if (!k) fail(`密钥 #${(i ?? 0) + 1} 不存在`); return k; };
      const now = nowSec();
      if (action === 'enable_key') { const k = at(keyIndex); k.status = 1; delete k.disabled_time; delete k.reason; }
      if (action === 'disable_key') { const k = at(keyIndex); k.status = 2; k.disabled_time = now; k.reason = '管理员手动禁用'; }
      if (action === 'enable_all_keys') keys.forEach((k) => { k.status = 1; delete k.disabled_time; delete k.reason; });
      if (action === 'disable_all_keys') keys.forEach((k) => { k.status = 2; k.disabled_time = now; k.reason = '管理员手动禁用'; });
      if (action === 'delete_key' || action === 'delete_disabled_keys') {
        const keep = action === 'delete_key' ? keys.filter((k) => k.index !== at(keyIndex).index) : keys.filter((k) => k.status === 1);
        if (!keep.length) fail('不能删除全部密钥，渠道至少保留一个密钥');
        removed = keys.length - keep.length;
        keys.splice(0, keys.length, ...keep.map((k, i) => ({ ...k, index: i, key_preview: `演示密钥 #${i + 1}（不含真实内容）` })));
      }
    });
    if (removed) channels.mutate((list) => { const ch = mustFind(list, channelId); ch.key_count -= removed; if (ch.key_count < 2) ch.multi_key_mode = undefined; });
    return removed ? `已删除 ${removed} 个密钥` : null;
  }),

  codexUsage: () => run(() => fail(`${SIMULATED_NOTE}：无法查询 Codex 账号用量`)),
  codexResetCredits: () => run(() => fail(`${SIMULATED_NOTE}：无法查询 Codex 重置额度`)),
  resetCodexUsage: () => run(() => fail(`${UPSTREAM_NOTE}重置，未消耗任何重置额度`)),
  refreshCodexCredential: () => run(() => fail(`${UPSTREAM_NOTE}凭据刷新`)),
  ollamaVersion: () => run(() => fail(`${SIMULATED_NOTE}：无法读取 Ollama 版本`)),
  ollamaPull: (_id, model) => run(() => fail(`${UPSTREAM_NOTE}拉取「${model}」`)),
  ollamaDelete: (_id, model) => run(() => fail(`${UPSTREAM_NOTE}删除「${model}」`)),
  detectUpstreamUpdates: () => run(() => fail(`${SIMULATED_NOTE}：无法检测上游模型变化`)),
  applyUpstreamUpdates: () => run(() => fail(`${UPSTREAM_NOTE}上游模型更新`)),
  detectAllUpstreamUpdates: () => run(() => fail(`${SIMULATED_NOTE}：未启动批量检测任务`)),
  applyAllUpstreamUpdates: () => run(() => fail(`${UPSTREAM_NOTE}批量应用`)),
  inferenceStatus: () => run(() => fail(`${SIMULATED_NOTE}：无法读取推理服务状态`)),
  revealChannelKey: () => run(() => fail('演示渠道不保存密钥明文（只记录密钥数量），没有可查看的密钥。')),
};
