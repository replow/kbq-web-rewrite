/** 演示实现：系统信息 / 插件 / 请求处理（结构与语义对齐 rc.52；零网络，外部下载一律不执行）。 */
import type { AdminApi } from '../api';
import type {
  DryRunResult, DryRunStep, MarketplaceSource, PluginRunRecord, RequestInstance, RequestPluginConfigSchema, SystemInstance,
  SystemTask, TaskPluginListItem, TaskPluginRecord,
} from '../types';
import {
  DEMO_DOCUMENTS, DEMO_ENABLED_MODELS, type DemoIndex, demoSourceFor, SECRET_MARK, seedIndexes, seedInstances, seedPlugins, seedRequestInstances,
  seedRequestOptions, seedRuns, seedSources, seedTasks, seedTopics, seedVersions, type SyncTopic,
} from './seedSystem';
import { collection, fail, nowSec, paginate, run, SIMULATED_NOTE } from './store';

// 集合名带 v2：旧结构的本地演示数据不会被误读
export const instances = collection<SystemInstance>('sys_instances_v2', seedInstances);
export const topics = collection<SyncTopic>('sys_topics_v2', seedTopics);
export const tasks = collection<SystemTask>('sys_tasks_v2', seedTasks);
export const plugins = collection<TaskPluginListItem>('plugins_v3', seedPlugins);
export const versions = collection<TaskPluginRecord>('plugin_versions_v3', seedVersions);
export const pluginSwitch = collection<{ enabled: boolean }>('plugin_switch_v2', () => [{ enabled: true }]);
export const sources = collection<MarketplaceSource>('plugin_sources_v2', seedSources);
export const indexes = collection<DemoIndex>('plugin_indexes_v3', seedIndexes);
export const runs = collection<PluginRunRecord>('plugin_runs_v2', seedRuns);
export const requestInstances = collection<RequestInstance>('request_instances_v2', seedRequestInstances);

type SysKeys =
  | 'listInstances' | 'nodeSync' | 'cleanStaleInstances' | 'deleteStaleInstance' | 'taskHistory' | 'deleteTaskHistory'
  | 'getPluginsEnabled' | 'setPluginsEnabled' | 'listPlugins' | 'getPlugin' | 'pluginVersions' | 'uploadPlugin' | 'fetchPluginSource'
  | 'setPluginStatus' | 'activatePluginVersion' | 'deletePluginVersion' | 'listSources' | 'saveSources' | 'fetchMarketplaceIndex'
  | 'installMarketplace' | 'runHistory' | 'clearRunHistory' | 'listRequestPluginOptions' | 'enabledModels' | 'listRequestInstances'
  | 'saveRequestInstances' | 'dryRun' | 'fetchMarketplaceDocument' | 'dryRunPluginHook';

const NO_DOWNLOAD = `${SIMULATED_NOTE}，也不下载或执行任何外部插件代码`;

function mustPlugin(list: TaskPluginListItem[], key: string) {
  const p = list.find((x) => x.meta.key === key);
  if (!p) fail(`插件「${key}」不存在`);
  return p;
}

/** 解析 meta 中的 key / name / version（演示：只做文本匹配，不执行代码） */
function parseMeta(source: string) {
  const pick = (k: string) => source.match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`))?.[1];
  return { key: pick('key'), name: pick('name'), version: pick('version') };
}

/** 按 schema 校验实例配置；password 字段非空 → 只存标记 */
function normalizeConfig(schema: RequestPluginConfigSchema | undefined, input: Record<string, unknown>, name: string) {
  if (!schema) return {};
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(input)) if (!schema.properties[k]) fail(`实例「${name}」含未知配置项：${k}`);
  for (const [k, f] of Object.entries(schema.properties)) {
    const v = input[k];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    if (empty) { if (schema.required?.includes(k)) fail(`实例「${name}」缺少必填配置：${k}`); continue; }
    if (f.format === 'password') { out[k] = SECRET_MARK; continue; }
    if ((f.type === 'number' || f.type === 'integer')) {
      if (typeof v !== 'number' || !Number.isFinite(v) || (f.type === 'integer' && !Number.isInteger(v))) fail(`实例「${name}」配置 ${k} 必须是${f.type === 'integer' ? '整数' : '数字'}`);
      if (f.minimum !== undefined && v < f.minimum) fail(`实例「${name}」配置 ${k} 不能小于 ${f.minimum}`);
      if (f.maximum !== undefined && v > f.maximum) fail(`实例「${name}」配置 ${k} 不能大于 ${f.maximum}`);
    }
    if (f.enum && !f.enum.includes(v as string | number)) fail(`实例「${name}」配置 ${k} 取值无效`);
    if (f.type === 'object' && (typeof v !== 'object' || Array.isArray(v))) fail(`实例「${name}」配置 ${k} 必须是 JSON 对象`);
    if (f.type === 'array' && !Array.isArray(v)) fail(`实例「${name}」配置 ${k} 必须是列表`);
    out[k] = v;
  }
  return out;
}

const textOf = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

export const sysApi: Pick<AdminApi, SysKeys> = {
  /* ---------- 系统信息 ---------- */
  listInstances: () => run(() => {
    const now = nowSec();
    // 在线实例读取时刷新心跳；离线实例保持原样
    return instances.all().map((i, idx) => (i.status === 'stale' ? i : { ...i, last_seen_at: now - ((idx * 7 + 5) % 30) }));
  }),
  nodeSync: () => run(() => {
    const ts = topics.all();
    return {
      topics: ts,
      nodes: instances.all().map((i) => ({
        node_name: i.node_name, online: i.status === 'online',
        topics: Object.fromEntries(ts.map((t) => {
          const s = i.info?.sync?.[t.topic];
          return [t.topic, { synced: !!s && s.revision >= t.revision && !s.error, applied_at: s?.applied_at ?? 0, error: s?.error ?? '', errors: s?.errors ?? {} }];
        })),
      })),
    };
  }),
  cleanStaleInstances: () => run(() => instances.mutate((list) => {
    const before = list.length;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].status === 'stale') list.splice(i, 1);
    return before - list.length;
  })),
  deleteStaleInstance: (name) => run(() => instances.mutate((list) => {
    const i = list.findIndex((x) => x.node_name === name);
    if (i < 0) fail(`实例「${name}」不存在`);
    if (list[i].status !== 'stale') fail('只能删除离线实例');
    list.splice(i, 1);
    return 1;
  })),
  taskHistory: (q) => run(() => {
    const list = tasks.all()
      .filter((t) => t.status !== 'running' && t.status !== 'pending')
      .filter((t) => (!q.type || t.type === q.type) && (!q.status || t.status === q.status))
      .sort((a, b) => b.created_at - a.created_at || b.id - a.id);
    return paginate(list, q.page, q.pageSize);
  }),
  deleteTaskHistory: (f) => run(() => tasks.mutate((list) => {
    // 与原版一致：保留活动任务，以及每种类型最近一次运行
    const latest = new Map<string, number>();
    for (const t of list) if (!latest.has(t.type) || t.created_at > (list.find((x) => x.id === latest.get(t.type))?.created_at ?? 0)) latest.set(t.type, t.id);
    const before = list.length;
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i];
      if (t.status === 'running' || t.status === 'pending' || latest.get(t.type) === t.id) continue;
      if ((f.type && t.type !== f.type) || (f.status && t.status !== f.status)) continue;
      list.splice(i, 1);
    }
    return before - list.length;
  })),

  /* ---------- 插件 ---------- */
  getPluginsEnabled: () => run(() => pluginSwitch.all()[0]?.enabled ?? true),
  setPluginsEnabled: (enabled) => run(() => { pluginSwitch.mutate((l) => { l.splice(0, l.length, { enabled }); }); }),
  listPlugins: () => run(() => plugins.all().sort((a, b) => a.meta.name.localeCompare(b.meta.name, 'zh-CN'))),
  getPlugin: (key, version) => run(() => {
    const p = mustPlugin(plugins.all(), key);
    const rec = versions.all().find((v) => v.key === key && (version ? v.version === version : v.active));
    if (version && !rec) fail(`版本 ${version} 不存在`);
    return {
      plugin: rec, meta: version && rec ? { ...p.meta, version: rec.version } : p.meta, source: rec?.source ?? demoSourceFor(p.meta),
      layer: rec ? 'override' : 'factory', task: p.task, provider: p.provider, login: p.login, refresh: p.refresh, transform: p.transform,
      transform_hooks: p.transform_hooks,
    };
  }),
  pluginVersions: (key) => run(() => {
    mustPlugin(plugins.all(), key);
    return versions.all().filter((v) => v.key === key).sort((a, b) => b.created_at - a.created_at);
  }),
  uploadPlugin: (input) => run(() => {
    const src = input.source;
    if (!src.trim()) fail('插件源码为空');
    if (src.length > 1024 * 1024) fail('插件源码不能超过 1 MB');
    const m = parseMeta(src);
    if (!m.key || !m.version) fail('未能从源码中读取 meta.key / meta.version');
    return fail(`演示模式不安装上传的插件：已读取 ${m.key}@${m.version} 的元信息，但未保存也未执行。`);
  }),
  fetchPluginSource: (url) => run(() => fail(`${NO_DOWNLOAD}：未读取 ${url}`)),
  setPluginStatus: (key, enabled) => run(() => {
    plugins.mutate((list) => {
      const p = mustPlugin(list, key);
      if (p.runtime_status === 'compile_failed' && enabled) fail(`「${p.meta.name}」编译失败，无法启用：${p.runtime_error ?? ''}`);
      p.enabled = enabled;
      p.runtime_status = enabled ? 'registered' : 'disabled';
    });
    return null;
  }),
  activatePluginVersion: (key, version) => run(() => {
    versions.mutate((list) => {
      const own = list.filter((v) => v.key === key);
      const target = own.find((v) => v.version === version);
      if (!target) fail(`版本 ${version} 不存在`);
      own.forEach((v) => { v.active = v === target; });
    });
    plugins.mutate((list) => { const p = mustPlugin(list, key); p.meta = { ...p.meta, version }; });
    return null;
  }),
  deletePluginVersion: (key, version, force) => run(() => {
    const p = mustPlugin(plugins.all(), key);
    if (p.source === 'factory') fail('内置插件不能删除，可以停用');
    const own = versions.all().filter((v) => v.key === key);
    const target = own.find((v) => v.version === version);
    if (!target) fail(`版本 ${version} 不存在`);
    if (target.active && own.length === 1) {
      const used = requestInstances.all().filter((r) => r.plugin === key).length;
      if ((p.channel_count || used || p.in_flight_count) && !force) fail(`「${p.meta.name}」仍被 ${p.channel_count} 个渠道、${used} 个请求处理实例使用，进行中任务 ${p.in_flight_count} 个`);
    }
    versions.mutate((list) => {
      const i = list.findIndex((v) => v.key === key && v.version === version);
      list.splice(i, 1);
      const rest = list.filter((v) => v.key === key);
      if (target.active && rest.length) rest[0].active = true;
    });
    plugins.mutate((list) => {
      const rest = versions.all().filter((v) => v.key === key);
      const i = list.findIndex((x) => x.meta.key === key);
      if (!rest.length) {
        // 自定义覆盖内置：删除后回落到内置版本；纯自定义：插件消失
        if (list[i].source === 'override_over_factory' && list[i].factory_meta) list[i] = { ...list[i], source: 'factory', meta: list[i].factory_meta! };
        else list.splice(i, 1);
      } else if (target.active) list[i].meta = { ...list[i].meta, version: rest.find((v) => v.active)?.version ?? rest[0].version };
    });
    return null;
  }),
  listSources: () => run(() => sources.all()),
  saveSources: (list) => run(() => {
    const seen = new Set<string>();
    for (const s of list) {
      if (!s.name.trim()) fail('市场源名称不能为空');
      if (!/^https:\/\/\S+$/i.test(s.index_url.trim())) fail(`「${s.name}」的索引地址必须是 https://`);
      const u = s.index_url.trim().replace(/\/+$/, '');
      if (seen.has(u)) fail(`索引地址重复：${s.index_url}`);
      seen.add(u);
    }
    return sources.mutate((cur) => { cur.splice(0, cur.length, ...list.map((s) => ({ name: s.name.trim(), index_url: s.index_url.trim() }))); return cur; });
  }),
  fetchMarketplaceIndex: (url) => run(() => {
    const hit = indexes.all().find((i) => i.index_url === url);
    if (!hit) return fail(`${NO_DOWNLOAD}：没有该地址的本地示例索引（${url}）`);
    return hit.index;
  }),
  installMarketplace: ({ plugin }) => run(() => fail(`${NO_DOWNLOAD}：未安装「${plugin.name}」。`)),
  // 演示：README / CHANGELOG 来自本地示例文本（按地址查表），不访问网络；未收录的地址视为「该版本没有文档」
  fetchMarketplaceDocument: (url) => run(() => DEMO_DOCUMENTS[url] ?? null),
  // 原版沙箱在服务端执行插件钩子；演示模式不执行任何插件代码
  dryRunPluginHook: (key, req) => run(() => fail(`演示模式不执行插件代码：未运行「${key}」的 ${req.hook}${req.member ? `.${req.member}` : ''} 钩子。连接真实后端后由服务端沙箱执行。`)),
  runHistory: (q) => run(() => {
    const list = runs.all()
      .filter((r) => (!q.plugin_key || r.plugin_key === q.plugin_key) && (!q.status || r.status === q.status))
      .sort((a, b) => b.started_at - a.started_at);
    return paginate(list, q.page, q.pageSize);
  }),
  clearRunHistory: (days) => run(() => {
    if (!Number.isInteger(days) || days < 1 || days > 3650) fail('天数需为 1–3650 的整数');
    const cutoff = nowSec() - days * 86400;
    return runs.mutate((list) => {
      const before = list.length;
      for (let i = list.length - 1; i >= 0; i--) if (list[i].started_at < cutoff) list.splice(i, 1);
      return before - list.length;
    });
  }),

  /* ---------- 请求处理 ---------- */
  listRequestPluginOptions: () => run(() => {
    const on = new Set(plugins.all().filter((p) => p.enabled && p.transform).map((p) => p.meta.key));
    return seedRequestOptions().filter((o) => on.has(o.key));
  }),
  enabledModels: () => run(() => [...DEMO_ENABLED_MODELS]),
  listRequestInstances: () => run(() => requestInstances.all()),
  saveRequestInstances: (list) => run(() => {
    const options = new Map(seedRequestOptions().map((o) => [o.key, o]));
    const installed = new Set(plugins.all().map((p) => p.meta.key));
    const prev = new Map(requestInstances.all().map((r) => [r.id, r]));
    const names = new Set<string>();
    const next = list.map((r, idx) => {
      const name = r.name.trim();
      if (!name) fail('实例名称不能为空');
      if (name.length > 64) fail('实例名称不能超过 64 个字符');
      if (names.has(name)) fail(`实例名称重复：${name}`);
      names.add(name);
      if (!installed.has(r.plugin)) fail(`实例「${name}」使用的插件 ${r.plugin} 未安装`);
      if (!r.global && r.groups.some((g) => !g.trim())) fail(`实例「${name}」的分组无效`);
      if (r.id && !prev.has(r.id)) fail(`实例「${name}」不存在或已被删除，请刷新后重试`);
      const cfg = normalizeConfig(options.get(r.plugin)?.configSchema, r.config ?? {}, name);
      return { ...r, id: r.id || `rpi_${Date.now().toString(36)}${idx}`, name, groups: r.global ? [] : r.groups, config: cfg };
    });
    return requestInstances.mutate((cur) => { cur.splice(0, cur.length, ...next); return cur; });
  }),
  dryRun: (input) => run<DryRunResult>(() => {
    if (!input.model.trim()) fail('请填写模型');
    if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) fail('请求体必须是 JSON 对象');
    const enabledPlugins = new Set(plugins.all().filter((p) => p.enabled).map((p) => p.meta.key));
    const pool = input.instance ? [input.instance] : requestInstances.all();
    const matched = pool.filter((r) => r.enabled && (r.global || (!!input.group && r.groups.includes(input.group))) && (!r.models.length || r.models.includes(input.model)));
    let text = JSON.stringify(input.body);
    const set: Record<string, string> = {};
    const steps: DryRunStep[] = [];
    let rejected: DryRunResult['rejected'] = null;
    for (const r of matched) {
      const base = { instance: r.id, name: r.name, plugin: r.plugin, stage: 'request', duration_ms: 1 + (r.name.length % 4) };
      if (!enabledPlugins.has(r.plugin)) { steps.push({ ...base, action: 'skip', effects: 0, error: '插件已停用' }); continue; }
      if (r.plugin === 'sensitive-filter') {
        const words = [...((r.config.keywords as string[] | undefined) ?? []), '内部代号'];
        const hits = words.filter((w) => w && text.includes(w));
        if (hits.length && r.config.mode === 'block') { rejected = { code: 'sensitive_words', message: `命中敏感词 ${hits.length} 个`, instance: r.id }; steps.push({ ...base, action: 'reject', effects: hits.length, findings: [{ rule: 'keywords', count: hits.length }] }); break; }
        if (hits.length && r.config.mode === 'mask') hits.forEach((w) => { text = text.split(w).join('*'.repeat(w.length)); });
        steps.push({ ...base, action: hits.length ? (r.config.mode === 'mask' ? 'mask' : 'log') : 'pass', effects: hits.length, findings: hits.length ? [{ rule: 'keywords', count: hits.length }] : null });
      } else if (r.plugin === 'header-inject') {
        const h = (r.config.headers ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(h)) set[k] = textOf(v);
        if (r.config.trace_token) set['X-Trace-Token'] = '••••••';
        steps.push({ ...base, stage: 'upstream_request', action: 'set_headers', effects: Object.keys(set).length });
      } else {
        steps.push({ ...base, action: 'annotate', effects: 1 });
      }
    }
    return { simulated: true, rejected, failed: null, steps, body: JSON.parse(text), headers: Object.keys(set).length ? { set } : undefined };
  }),
};
