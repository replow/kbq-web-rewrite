/** 系统实例 / 同步主题 / 系统任务 / 插件 / 市场 / 运行记录 / 请求处理实例 种子数据（演示）。
 *  结构对齐 rc.52 web/src/features/{system-info,task-plugins} 类型。
 *  密钥约定：请求处理实例 config 中 format=password 的字段只存 '__configured__' 标记，从不保存明文。 */
import type {
  MarketplaceIndex, MarketplaceSource, PluginRunRecord, RequestInstance, RequestPluginConfigSchema, SystemInstance, SystemTask,
  TaskPluginListItem, TaskPluginMeta, TaskPluginOption, TaskPluginRecord,
} from '../types';
import { nowSec, rng } from './store';

const DAY = 86400;
export const SECRET_MARK = '__configured__';

/* ---------------- 同步主题 ---------------- */
export interface SyncTopic { topic: string; revision: number; updated_at: number; updated_by: string }
export function seedTopics(): SyncTopic[] {
  const now = nowSec();
  return [
    { topic: 'options', revision: 214, updated_at: now - 3600, updated_by: 'root' },
    { topic: 'channels', revision: 88, updated_at: now - 900, updated_by: 'root' },
    { topic: 'plugins', revision: 17, updated_at: now - 2 * DAY, updated_by: 'root' },
    { topic: 'models', revision: 41, updated_at: now - 5 * 3600, updated_by: 'root' },
    { topic: 'authz', revision: 9, updated_at: now - 6 * DAY, updated_by: 'root' },
  ];
}

const syncOf = (topics: SyncTopic[], lag: Record<string, number> = {}, errors: Record<string, string> = {}) =>
  Object.fromEntries(topics.map((t) => [t.topic, {
    revision: t.revision - (lag[t.topic] ?? 0), applied_at: t.updated_at + 2,
    ...(errors[t.topic] ? { error: errors[t.topic] } : {}),
  }]));

export function seedInstances(): SystemInstance[] {
  const now = nowSec();
  const topics = seedTopics();
  const base = (name: string, host: string, master: boolean, started: number, ver: string, cpu: number, mem: number, used: number) => ({
    node_name: name, stale_after_seconds: 90, started_at: started,
    info: {
      schema_version: 1,
      node: { name, source: 'env', manually_configured: true },
      role: { is_master: master },
      runtime: { version: ver, goos: 'linux', goarch: 'amd64', started_at: started },
      host: { hostname: host },
      resources: {
        cpu: { usage_percent: cpu }, memory: { usage_percent: mem },
        storage: { total_bytes: 40 * 2 ** 30, used_bytes: used * 2 ** 30, free_bytes: (40 - used) * 2 ** 30, used_percent: (used / 40) * 100 },
      },
    },
  });
  const a = base('kbq-hk-01', 'api-hk-01', true, now - 12 * DAY, 'v1.0.0-rc.52', 23.5, 61.2, 18.4);
  const b = base('kbq-hk-02', 'api-hk-02', false, now - 6 * DAY, 'v1.0.0-rc.52', 11.8, 47.9, 12.1);
  const c = base('kbq-sg-01', 'api-sg-01', false, now - 31 * DAY, 'v1.0.0-rc.49', 0, 0, 30.2);
  return [
    { ...a, status: 'online', last_seen_at: now - 8, info: { ...a.info, sync: syncOf(topics) } },
    { ...b, status: 'online', last_seen_at: now - 14, info: { ...b.info, sync: syncOf(topics, { channels: 1 }, { plugins: '' }) } },
    { ...c, status: 'stale', last_seen_at: now - 2 * 3600, info: { ...c.info, sync: syncOf(topics, { options: 3, channels: 6, plugins: 1 }) } },
  ];
}

/* ---------------- 系统任务（SystemTask） ---------------- */
const TASKS: [string, string][] = [
  ['channel_balance', '2 个渠道余额查询超时'],
  ['channel_test', '渠道 #8 连续失败已自动禁用'],
  ['log_cleanup', '数据库锁等待超时'],
  ['model_update', '上游模型列表返回 502'],
  ['sync_options', ''],
  ['system_task_cleanup', ''],
  ['async_task_poll', '轮询上游任务超时'],
];

export function seedTasks(): SystemTask[] {
  const r = rng(555);
  const now = nowSec();
  const out: SystemTask[] = [];
  for (let i = 0; i < 48; i++) {
    const [type, err] = TASKS[i % TASKS.length];
    const failed = !!err && r() > 0.82;
    const created = now - i * 3 * 3600 - Math.floor(r() * 1800);
    const dur = Math.floor(1 + r() * (type === 'log_cleanup' ? 40 : 6));
    out.push({
      id: 480 - i, task_id: `st_${(480 - i).toString(36)}${Math.floor(r() * 1e6).toString(36)}`, type,
      status: i === 0 ? 'running' : failed ? 'failed' : 'succeeded',
      locked_by: i % 5 === 0 ? 'kbq-hk-02' : 'kbq-hk-01',
      payload: type === 'log_cleanup' ? { target_timestamp: created - 30 * DAY, batch_size: 1000 } : {},
      state: i === 0 ? { total: 12408, processed: 5120, progress: 41, remaining: 7288 } : {},
      result: failed ? {} : type === 'log_cleanup' ? { deleted_count: 12408 - i * 31 } : {},
      error: failed ? err : undefined,
      created_at: created, updated_at: i === 0 ? now - 5 : created + dur,
    });
  }
  return out;
}

/* ---------------- 插件 ---------------- */
const meta = (key: string, name: string, version: string, author: string, zh: string, extra: Partial<TaskPluginMeta> = {}): TaskPluginMeta => ({
  key, name, version, apiVersion: 1, author: { name: author }, description: { zh, en: zh }, models: null, fetchMode: 'none', ...extra,
});

const SENSITIVE_SCHEMA: RequestPluginConfigSchema = {
  type: 'object',
  required: ['mode'],
  properties: {
    mode: { type: 'string', title: { zh: '处理方式', en: 'Mode' }, enum: ['block', 'mask', 'log_only'], enumTitles: ['拦截', '替换为 *', '仅记录'], default: 'mask' },
    keywords: { type: 'array', title: { zh: '附加敏感词', en: 'Keywords' }, description: { zh: '每行一个；与内置词表合并' }, items: { type: 'string', title: '词' }, maxItems: 500 },
    case_sensitive: { type: 'boolean', title: { zh: '区分大小写', en: 'Case sensitive' }, default: false },
  },
};
const HEADER_SCHEMA: RequestPluginConfigSchema = {
  type: 'object',
  required: ['headers'],
  properties: {
    headers: { type: 'object', title: { zh: '注入的请求头', en: 'Headers' }, description: { zh: 'JSON 对象，键为请求头名称' } },
    override: { type: 'boolean', title: { zh: '覆盖同名请求头', en: 'Override' }, default: false },
    trace_token: { type: 'string', format: 'password', title: { zh: '链路追踪令牌', en: 'Trace token' }, description: { zh: '以 X-Trace-Token 发送给上游' } },
  },
};
const CACHE_SCHEMA: RequestPluginConfigSchema = {
  type: 'object',
  required: ['min_tokens'],
  properties: {
    min_tokens: { type: 'integer', title: { zh: '最小 token 数', en: 'Min tokens' }, minimum: 256, maximum: 200000, default: 1024 },
    ttl: { type: 'string', title: { zh: '缓存时长', en: 'TTL' }, enum: ['5m', '1h'], default: '5m' },
  },
};

export function seedPluginMetas(): TaskPluginMeta[] {
  return [
    meta('codex-login', 'Codex 账号登录', '1.3.0', 'KBQ', '通过 OAuth 登录获取 Codex 渠道凭据，并定时刷新访问令牌。', { channelTypes: [57], models: ['gpt-5-codex'] }),
    meta('usage-report', '用量日报', '1.0.4', 'KBQ', '每日汇总各分组用量并推送到 Webhook。'),
    meta('sensitive-filter', '敏感词过滤', '2.1.2', 'KBQ', '在请求转发前检测并拦截或替换敏感词。', { configSchema: SENSITIVE_SCHEMA }),
    meta('header-inject', '请求头注入', '0.4.0', '内部', '为上游请求注入自定义请求头。', { configSchema: HEADER_SCHEMA }),
    meta('prompt-cache-hint', '提示词缓存标记', '0.9.1', 'moyuan', '为长系统提示自动添加缓存控制标记。', { configSchema: CACHE_SCHEMA, scope: { models: ['claude-sonnet-4-5', 'claude-opus-4-1'] } }),
    meta('log-archive', '日志归档', '1.1.0', 'qingshan', '将过期日志打包归档到对象存储后再清理。'),
  ];
}

const DEMO_SOURCE = (m: TaskPluginMeta) => {
  // 不同版本的演示源码有少量差异，便于在详情「源码对比」中查看行级 diff
  const [, minor = 0, patch = 0] = m.version.split('.').map((x) => Number(x) || 0);
  const lines = [
    `// ${m.name}（演示源码，未执行）`,
    `export const meta = ${JSON.stringify({ apiVersion: 1, key: m.key, name: m.name, version: m.version }, null, 2)}`,
    '',
    `const RETRY_LIMIT = ${1 + (patch % 3)}`,
    '',
    'export function task(ctx) {',
    '  // 演示模式不运行插件代码',
    ...(minor >= 1 ? ['  if (!ctx.input) return { ok: false, error: \'missing input\' }'] : []),
    '  return { ok: true }',
    '}',
    ...(patch >= 2 ? ['', 'export function extractUsage(result) {', '  return { requests: 1 }', '}'] : []),
    '',
  ];
  return lines.join('\n');
};

export function seedPlugins(): TaskPluginListItem[] {
  const [codex, report, filter, header, cache, archive] = seedPluginMetas();
  const item = (m: TaskPluginMeta, o: Partial<TaskPluginListItem>): TaskPluginListItem => ({
    meta: m, source: 'override', enabled: true, active: true, source_hash: `sha256:${m.key.length.toString(16).padStart(8, '0')}${m.version.replace(/\./g, '')}`,
    remark: '', runtime_status: 'registered', channel_count: 0, in_flight_count: 0, ...o,
  });
  return [
    item(codex, { source: 'factory', provider: true, login: true, refresh: true, task: false, channel_count: 3, in_flight_count: 1 }),
    item(report, { task: true, remark: '运营日报', source_hash: demoHash('usage-report/1.0.4/plugin.js') }),
    item(filter, { source: 'override_over_factory', task: false, transform: true, transform_hooks: ['request'], factory_meta: { ...filter, version: '2.0.0' } }),
    item(header, { task: false, transform: true, transform_hooks: ['upstream_request'] }),
    item(cache, { task: false, transform: true, enabled: false, runtime_status: 'disabled', transform_hooks: ['request'] }),
    item(archive, { task: true, runtime_status: 'compile_failed', runtime_error: 'SyntaxError: Unexpected token at line 42' }),
  ];
}

export function seedVersions(): TaskPluginRecord[] {
  const now = nowSec();
  const out: TaskPluginRecord[] = [];
  let id = 1;
  for (const m of seedPluginMetas()) {
    if (m.key === 'codex-login') continue; // 内置插件无上传版本
    const vers = m.key === 'sensitive-filter' ? ['2.1.0', m.version] : m.key === 'prompt-cache-hint' ? ['0.9.0', m.version] : [m.version];
    vers.forEach((v, i) => {
      const src = DEMO_SOURCE({ ...m, version: v });
      out.push({
        id: id++, key: m.key, api_version: 1, version: v, source: src, source_hash: `sha256:demo-${m.key}-${v}`,
        enabled: m.key !== 'prompt-cache-hint', active: i === vers.length - 1, created_at: now - (40 - i * 10) * DAY, remark: i === vers.length - 1 ? '当前版本' : '',
      });
    });
  }
  return out;
}

export const demoSourceFor = DEMO_SOURCE;

export function seedRequestOptions(): TaskPluginOption[] {
  const metas = seedPluginMetas().filter((m) => m.configSchema);
  return metas.map((m) => ({
    key: m.key, name: m.name, description: m.description, models: m.models ?? [], transform: true,
    configSchema: m.configSchema, scope: m.scope ?? null, transform_hooks: ['request'],
    optional: m.key === 'prompt-cache-hint',
  }));
}

/* ---------------- 市场 ---------------- */
/** 演示用的确定性 64 位十六进制「哈希」（不是真实 sha256，只用于让更新检查走通原版的校验分支） */
export function demoHash(seed: string): string {
  let h = 2166136261
  return Array.from({ length: 64 }, (_, i) => { h = Math.imul(h ^ seed.charCodeAt(i % seed.length), 16777619) >>> 0; return (h & 15).toString(16) }).join('')
}
export function seedSources(): MarketplaceSource[] {
  return [
    { name: '官方插件市场', index_url: 'https://plugins.kbq.example/index.json' },
    { name: '社区插件', index_url: 'https://community.kbq.example/index.json' },
  ];
}

export interface DemoIndex { index_url: string; index: MarketplaceIndex }
export function seedIndexes(): DemoIndex[] {
  const v = (version: string, path: string, extra: Record<string, unknown> = {}) => ({ version, path, sha256: demoHash(path), ...extra });
  return [
    {
      index_url: 'https://plugins.kbq.example/index.json',
      index: {
        indexVersion: 1, name: '官方插件市场', plugins: [
          { key: 'usage-report', name: '用量日报', description: { zh: '每日用量汇总推送' }, author: { login: 'kbq' }, task: true, latest: '1.1.0', versions: [v('1.1.0', 'usage-report/1.1.0/plugin.js', { allowedHosts: ['hooks.slack.com'], baseUrl: 'https://hooks.slack.com', auth: 'api_key', readme: { path: 'usage-report/1.1.0/README.md', translations: { 'zh-CN': { path: 'usage-report/1.1.0/README.zh-CN.md' } } }, changelog: { path: 'usage-report/1.1.0/CHANGELOG.md', translations: { 'zh-CN': { path: 'usage-report/1.1.0/CHANGELOG.zh-CN.md' } } } }), v('1.0.4', 'usage-report/1.0.4/plugin.js')], recommended: true, installs30d: 412, models: ['usage-report'] },
          { key: 'sensitive-filter', name: '敏感词过滤', description: { zh: '请求前敏感词检测' }, author: { login: 'kbq' }, transform: true, latest: '2.1.2', versions: [v('2.1.2', 'sensitive-filter/2.1.2/plugin.js', { auth: 'none', changelog: { path: 'sensitive-filter/2.1.2/CHANGELOG.md' } })], installs30d: 980 },
          { key: 'gemini-cli-login', name: 'Gemini CLI 登录', description: { zh: '通过 Google 账号授权创建渠道' }, author: { login: 'kbq' }, provider: true, login: true, latest: '0.6.0', versions: [v('0.6.0', 'gemini-cli-login/0.6.0.js', { allowedHosts: ['oauth2.googleapis.com'], auth: 'oauth' })], installs30d: 233 },
          { key: 'channel-health', name: '渠道健康巡检', description: { zh: '定时探测渠道可用性与延迟' }, author: { login: 'kbq' }, task: true, latest: '1.2.0', versions: [v('1.2.0', 'channel-health/1.2.0.js')] },
        ],
      },
    },
    {
      index_url: 'https://community.kbq.example/index.json',
      index: {
        indexVersion: 1, name: '社区插件', plugins: [
          { key: 'prompt-cache-hint', name: '提示词缓存标记', description: { zh: '自动添加缓存控制标记' }, author: { login: 'moyuan' }, transform: true, latest: '1.0.0', models: ['claude-sonnet-4-5', 'claude-opus-4-1'], versions: [v('1.0.0', 'prompt-cache-hint/1.0.0/plugin.js', { readme: { path: 'prompt-cache-hint/1.0.0/README.md' } }), v('0.9.1', 'prompt-cache-hint/0.9.1/plugin.js')] },
          { key: 'pii-redact', name: '个人信息脱敏', description: { zh: '识别手机号、身份证号等并脱敏' }, author: { login: 'anqi' }, transform: true, latest: '0.3.2', versions: [v('0.3.2', 'pii-redact/0.3.2.js')] },
          { key: 'cost-alert', name: '费用阈值告警', description: { zh: '分组日消耗超阈值时通知' }, author: { login: 'lanxi' }, task: true, latest: '1.0.1', versions: [v('1.0.1', 'cost-alert/1.0.1.js')] },
        ],
      },
    },
  ];
}

/* ---------------- 运行记录（仅演示；rc.52 无此接口） ---------------- */
export function seedRuns(): PluginRunRecord[] {
  const r = rng(808);
  const now = nowSec();
  const keys: [string, string, string][] = [
    ['usage-report', '日报已推送（5 个分组）', 'Webhook 返回 504'],
    ['codex-login', '刷新 2 个账号令牌', '刷新令牌已失效，需要重新登录'],
    ['log-archive', '归档 3 个日志分片', '存储桶不可写'],
  ];
  return Array.from({ length: 60 }, (_, i) => {
    const [plugin_key, ok, bad] = keys[i % keys.length];
    const failed = r() < 0.16;
    return {
      id: 60 - i, plugin_key, status: failed ? 'failed' : 'success',
      started_at: now - Math.floor(i * 2.5 * 3600 + r() * 1200),
      duration_ms: Math.floor(120 + r() * 4800), message: failed ? bad : ok,
    };
  });
}

/* ---------------- 请求处理实例 ---------------- */
export function seedRequestInstances(): RequestInstance[] {
  return [
    { id: 'rpi_global_mask', plugin: 'sensitive-filter', name: '全局敏感词遮罩', enabled: true, global: true, groups: [], models: [], config: { mode: 'mask', keywords: [], case_sensitive: false } },
    { id: 'rpi_ent_block', plugin: 'sensitive-filter', name: '企业分组严格拦截', enabled: true, global: false, groups: ['enterprise'], models: [], config: { mode: 'block', keywords: ['内部代号'], case_sensitive: true } },
    { id: 'rpi_claude_cache', plugin: 'prompt-cache-hint', name: 'Claude 长提示缓存', enabled: false, global: false, groups: ['vip', 'svip'], models: ['claude-sonnet-4-5'], config: { min_tokens: 2048, ttl: '5m' } },
    { id: 'rpi_hk_header', plugin: 'header-inject', name: '香港区域标记（渠道绑定）', enabled: true, global: false, groups: [], models: [], config: { headers: { 'X-KBQ-Region': 'hk' }, override: false, trace_token: SECRET_MARK } },
  ];
}

export const DEMO_ENABLED_MODELS = ['gpt-4.1-mini', 'gpt-4o', 'gpt-5-codex', 'claude-sonnet-4-5', 'claude-opus-4-1', 'gemini-2.5-flash', 'deepseek-chat', 'deepseek-reasoner'];

/* ---------------- 市场文档（演示：按解析后的地址查表，零网络） ---------------- */
const OFFICIAL = 'https://plugins.kbq.example/';
const COMMUNITY = 'https://community.kbq.example/';
/** 格式遵循原版 plugin-readme / plugin-changelog 规则：README 以一级标题开头；CHANGELOG 有 front matter、# Changelog、## [版本]、### 分类 + 列表 */
export const DEMO_DOCUMENTS: Record<string, string> = {
  [`${OFFICIAL}usage-report/1.1.0/README.md`]: [
    '---', 'translations:', '  zh-CN: README.zh-CN.md', '---',
    '# Usage report', '', 'Sends a daily usage summary per group to a webhook.', '',
    '## Settings', '', '| Field | Meaning |', '| --- | --- |', '| `webhook` | Target URL |', '| `groups` | Groups to include |', '',
  ].join('\n'),
  [`${OFFICIAL}usage-report/1.1.0/README.zh-CN.md`]: [
    '---', 'locale: zh-CN', '---',
    '# 用量日报', '', '每天按分组汇总用量，推送到指定 Webhook。演示文档，内容为示例。', '',
    '## 配置', '', '| 字段 | 含义 |', '| --- | --- |', '| `webhook` | 推送地址（仅支持 https） |', '| `groups` | 需要统计的分组，留空 = 全部 |', '',
    '## 注意', '', '- 推送失败会在下一个周期重试一次', '- 详见 [插件市场说明](https://plugins.kbq.example/docs)', '',
  ].join('\n'),
  [`${OFFICIAL}usage-report/1.1.0/CHANGELOG.md`]: [
    '---', 'changelogVersion: 1', 'plugin: usage-report', 'version: 1.1.0', 'locale: en', 'translations:', '  zh-CN: CHANGELOG.zh-CN.md', '---',
    '# Changelog', '', '## [1.1.0]', '', '### Added', '', '- Per-group breakdown', '', '### Fixed', '', '- Retry once on webhook timeout', '',
  ].join('\n'),
  [`${OFFICIAL}usage-report/1.1.0/CHANGELOG.zh-CN.md`]: [
    '---', 'changelogVersion: 1', 'plugin: usage-report', 'version: 1.1.0', 'locale: zh-CN', '---',
    '# Changelog', '', '## [1.1.0]', '', '### Added', '', '- 日报按分组拆分统计', '- 支持只统计指定分组', '', '### Fixed', '', '- Webhook 超时后重试一次，不再直接丢弃', '',
  ].join('\n'),
  [`${OFFICIAL}sensitive-filter/2.1.2/CHANGELOG.md`]: [
    '---', 'changelogVersion: 1', 'plugin: sensitive-filter', 'version: 2.1.2', 'locale: en', '---',
    '# Changelog', '', '## [2.1.2]', '', '### Changed', '', '- Case-insensitive matching is now the default', '', '### Security', '', '- Keywords are no longer echoed in error messages', '',
    '### Migration', '', '- Set `case_sensitive: true` to keep the old behaviour', '',
  ].join('\n'),
  [`${COMMUNITY}prompt-cache-hint/1.0.0/README.md`]: [
    '# Prompt cache hint', '', 'Adds `cache_control` markers to long system prompts for Claude models.', '',
    '- `min_tokens`: only mark prompts longer than this', '- `ttl`: cache lifetime, `5m` or `1h`', '',
  ].join('\n'),
};
