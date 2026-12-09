// Seed data for demo mode. Deterministic (seeded PRNG) so screenshots/tests are stable.
let seed = 20261208
export const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)
export const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
const NOW = Math.floor(Date.now() / 1000)

export const VENDORS = [
  { id: 1, name: 'OpenAI', description: 'GPT 系列', icon: 'OpenAI', status: 1 },
  { id: 2, name: 'Anthropic', description: 'Claude 系列', icon: 'Claude', status: 1 },
  { id: 3, name: 'Google', description: 'Gemini 系列', icon: 'Gemini', status: 1 },
  { id: 4, name: 'DeepSeek', description: '深度求索', icon: 'DeepSeek', status: 1 },
  { id: 5, name: '智谱', description: 'GLM 系列', icon: 'Zhipu', status: 1 },
  { id: 6, name: '阶跃星辰', description: 'Step 系列', icon: 'Stepfun', status: 1 },
]

// [name, vendorId, inputPer1M$, outputPer1M$, type(0=token,1=per call), tags, endpoints]
const MODEL_ROWS: [string, number, number, number, number, string, string[]][] = [
  ['gpt-4.1', 1, 2, 8, 0, '对话,工具调用', ['openai']],
  ['gpt-4.1-mini', 1, 0.4, 1.6, 0, '对话,低价', ['openai']],
  ['gpt-4o', 1, 2.5, 10, 0, '对话,视觉', ['openai']],
  ['o4-mini', 1, 1.1, 4.4, 0, '推理', ['openai', 'openai-response']],
  ['text-embedding-3-small', 1, 0.02, 0, 0, '向量', ['embeddings']],
  ['dall-e-3', 1, 0, 0, 1, '绘图', ['image-generation']],
  ['claude-sonnet-4-5', 2, 3, 15, 0, '对话,代码', ['anthropic', 'openai']],
  ['claude-haiku-4-5', 2, 1, 5, 0, '对话,低价', ['anthropic', 'openai']],
  ['claude-opus-4-1', 2, 15, 75, 0, '对话,推理', ['anthropic']],
  ['gemini-2.5-pro', 3, 1.25, 10, 0, '对话,长上下文', ['gemini', 'openai']],
  ['gemini-2.5-flash', 3, 0.3, 2.5, 0, '对话,低价', ['gemini', 'openai']],
  ['deepseek-chat', 4, 0.27, 1.1, 0, '对话,低价', ['openai']],
  ['deepseek-reasoner', 4, 0.55, 2.19, 0, '推理', ['openai']],
  ['glm-4.6', 5, 0.6, 2.2, 0, '对话,代码', ['openai']],
  ['glm-4.5-air', 5, 0.2, 1.1, 0, '对话,低价', ['openai']],
  ['step-2-mini', 6, 0.14, 0.28, 0, '对话', ['openai']],
  ['step-1v-8k', 6, 0.7, 1.4, 0, '视觉', ['openai']],
  ['suno-v4', 1, 0, 0, 1, '音乐,任务', ['suno']],
  ['kling-v2', 3, 0, 0, 1, '视频,任务', ['video']],
]

export const GROUPS: Record<string, { desc: string; ratio: number }> = {
  default: { desc: '默认分组', ratio: 1 },
  vip: { desc: 'VIP 分组，更高并发', ratio: 0.8 },
  svip: { desc: '企业专线', ratio: 1.5 },
}

export const PRICING = MODEL_ROWS.map(([name, v, ip, op, type, tags, endpoints]) => ({
  model_name: name,
  vendor_id: v,
  quota_type: type,
  model_ratio: ip / 2,
  completion_ratio: ip ? op / ip : 1,
  model_price: type === 1 ? (name.includes('dall') ? 0.04 : name.includes('suno') ? 0.1 : 0.35) : 0,
  enable_groups: v === 2 ? ['default', 'vip', 'svip'] : v === 4 ? ['default', 'vip'] : ['default', 'vip', 'svip'],
  tags,
  supported_endpoint_types: endpoints,
  description: `${name} — ${tags.split(',')[0]}模型。演示数据。`,
  // cache pricing (cache read / create ratios) for token models, as /api/pricing returns them
  ...(type === 0 && /^(gpt|claude|deepseek|gemini)/.test(name) ? { cache_ratio: name.startsWith('claude') ? 0.1 : 0.25 } : {}),
  ...(type === 0 && name.startsWith('claude') ? { create_cache_ratio: 1.25 } : {}),
  // one tiered-expression model to exercise the dynamic billing renderer (rc.52 billing_mode=tiered_expr)
  ...(name === 'glm-4.6' ? { billing_mode: 'tiered_expr', billing_expr: 'len <= 32000 ? tier("短上下文", p * 0.6 + c * 2.2 + cr * 0.11) : tier("长上下文", p * 1.2 + c * 4.4 + cr * 0.22)' } : {}),
}))

export const MODELS_META = MODEL_ROWS.map(([name, v, , , , tags, endpoints], i) => ({
  id: i + 1, model_name: name, vendor_id: v, description: `${name} 元数据`, tags, endpoints: JSON.stringify(endpoints),
  status: i % 9 === 8 ? 0 : 1, name_rule: 0, sync_official: i % 3 === 0 ? 1 : 0,
  created_time: NOW - 86400 * (40 - i), updated_time: NOW - 3600 * i, bound_channels: [{ name: 'OpenAI 主线', type: 1 }],
}))

export const CHANNEL_TYPES: Record<number, string> = { 1: 'OpenAI', 14: 'Anthropic', 24: 'Gemini', 43: 'DeepSeek', 26: '智谱 GLM', 3: 'Azure OpenAI', 8: '自定义', 41: 'Vertex AI', 33: 'AWS Bedrock' }

export const CHANNELS = [
  ['OpenAI 主线', 1, 'gpt-4.1,gpt-4.1-mini,gpt-4o,o4-mini,text-embedding-3-small,dall-e-3', 'default,vip', 1, 10, 'openai'],
  ['OpenAI 备线', 1, 'gpt-4.1,gpt-4.1-mini,gpt-4o', 'default', 1, 5, 'openai'],
  ['Claude 官方', 14, 'claude-sonnet-4-5,claude-haiku-4-5,claude-opus-4-1', 'default,vip,svip', 1, 10, 'anthropic'],
  ['Claude Bedrock', 33, 'claude-sonnet-4-5,claude-haiku-4-5', 'svip', 2, 0, 'anthropic'],
  ['Gemini', 24, 'gemini-2.5-pro,gemini-2.5-flash', 'default,vip', 1, 0, ''],
  ['Vertex', 41, 'gemini-2.5-pro', 'svip', 3, 0, ''],
  ['DeepSeek 官方', 43, 'deepseek-chat,deepseek-reasoner', 'default,vip', 1, 10, 'cn'],
  ['智谱', 26, 'glm-4.6,glm-4.5-air', 'default', 1, 0, 'cn'],
  ['Azure 东亚', 3, 'gpt-4o,gpt-4.1', 'svip', 1, 0, 'openai'],
  ['自建中转', 8, 'step-2-mini,step-1v-8k', 'default', 2, 0, ''],
].map(([name, type, models, group, status, priority, tag], i) => ({
  id: i + 1, name, type, models, group, status, priority, weight: i % 3, tag,
  base_url: type === 8 ? 'https://relay.example.com' : '', balance: Math.round(rnd() * 5000) / 100,
  used_quota: Math.floor(rnd() * 9e8), response_time: Math.floor(200 + rnd() * 1800),
  test_time: NOW - Math.floor(rnd() * 86400), created_time: NOW - 86400 * (60 - i),
  model_mapping: i === 1 ? '{"gpt-4o":"gpt-4o-2024-11-20"}' : '', auto_ban: 1, remark: '',
  other: '', key_count: i === 0 ? 3 : 1,
}))

export const USERS = [
  ['root', '站长', 100, 1, 'default'], ['admin', '运营管理', 10, 1, 'vip'], ['demo', '演示用户', 1, 1, 'default'],
  ['alice', 'Alice', 1, 1, 'vip'], ['bob', 'Bob', 1, 2, 'default'], ['carol', 'Carol', 1, 1, 'svip'],
  ['dave', 'Dave', 1, 1, 'default'], ['erin', 'Erin', 1, 1, 'default'], ['frank', 'Frank', 1, 2, 'default'],
  ['grace', 'Grace', 1, 1, 'vip'], ['heidi', 'Heidi', 1, 1, 'default'], ['ivan', 'Ivan', 1, 1, 'default'],
].map(([username, display_name, role, status, group], i) => ({
  id: i + 1, username, display_name, role, status, group,
  email: `${username}@example.com`, quota: Math.floor(rnd() * 5e7), used_quota: Math.floor(rnd() * 3e7),
  request_count: Math.floor(rnd() * 12000), aff_code: `AF${1000 + i}`, inviter_id: i > 3 ? 3 : 0,
  github_id: i === 3 ? 'alice-gh' : '', created_at: NOW - 86400 * (90 - i * 5), remark: '', has_2fa: i === 0,
}))

export const TOKENS = [
  ['默认令牌', 1, 5e6, false, -1, 'default', ''], ['Cursor', 1, 0, true, -1, 'vip', ''],
  ['CI 流水线', 1, 2e6, false, NOW + 86400 * 20, 'default', 'gpt-4.1-mini,deepseek-chat'],
  ['旧项目', 2, 1e6, false, NOW - 86400 * 3, 'default', ''], ['测试', 1, 1e5, false, -1, 'auto', ''],
  ['移动端', 1, 3e6, false, -1, 'default', ''], ['已耗尽', 4, 0, false, -1, 'default', ''],
].map(([name, status, remain_quota, unlimited_quota, expired_time, group, model_limits], i) => ({
  id: i + 1, user_id: 3, name, status, remain_quota, unlimited_quota, expired_time, group,
  model_limits_enabled: !!model_limits, model_limits, allow_ips: i === 2 ? '10.0.0.0/8' : '',
  key: `${'kbqdemo'}${String(i + 1).padStart(2, '0')}${'x'.repeat(33)}`.slice(0, 48),
  used_quota: Math.floor(rnd() * 3e6), created_time: NOW - 86400 * (30 - i), accessed_time: NOW - 3600 * i * 3,
  cross_group_retry: false,
}))

export const REDEMPTIONS = Array.from({ length: 14 }, (_, i) => ({
  id: i + 1, name: i < 6 ? '新用户礼包' : i < 10 ? '活动 12 月' : '补偿', key: `KBQ-${(0xa1b2c3 + i * 7919).toString(16).toUpperCase()}-DEMO`,
  status: i % 5 === 4 ? 3 : i % 7 === 6 ? 2 : 1, quota: (i % 3 + 1) * 500000, created_time: NOW - 86400 * i,
  redeemed_time: i % 5 === 4 ? NOW - 3600 * i : 0, used_user_id: i % 5 === 4 ? 4 : 0, expired_time: i === 13 ? NOW - 86400 : 0,
}))

const LOG_MODELS = MODEL_ROWS.slice(0, 15).map((r) => r[0])
export const LOGS = Array.from({ length: 120 }, (_, i) => {
  const type = i % 17 === 0 ? 1 : i % 23 === 0 ? 5 : i % 29 === 0 ? 3 : 2
  const model = pick(LOG_MODELS)
  const pt = Math.floor(rnd() * 4000), ct = Math.floor(rnd() * 1500)
  return {
    id: 1000 - i, type, created_at: NOW - i * 1700 - Math.floor(rnd() * 600),
    user_id: i % 4 === 0 ? 4 : 3, username: i % 4 === 0 ? 'alice' : 'demo', token_name: pick(['默认令牌', 'Cursor', 'CI 流水线']),
    model_name: type === 2 || type === 5 ? model : '', quota: type === 2 ? Math.floor((pt + ct * 3) * 2) : type === 1 ? 5e6 : 0,
    prompt_tokens: type === 2 ? pt : 0, completion_tokens: type === 2 ? ct : 0, use_time: Math.floor(rnd() * 20) + 1,
    is_stream: rnd() > 0.4, channel: Math.floor(rnd() * 9) + 1, group: pick(['default', 'vip']),
    request_id: `req_${(987654321 - i * 7777).toString(36)}`, upstream_request_id: type === 2 || type === 5 ? `up_${(123456789 + i * 3331).toString(36)}` : '', ip: `203.0.113.${i % 250}`,
    content: type === 1 ? '在线充值 $10.00（演示）' : type === 5 ? '上游返回 429：rate limited' : type === 3 ? '管理员调整额度' : '',
    other: JSON.stringify({
      model_ratio: 1, completion_ratio: 4, group_ratio: 1, frt: Math.floor(rnd() * 900),
      ...(type === 2 && i % 3 === 0 ? { cache_tokens: Math.floor(pt * 0.4), cache_ratio: 0.1 } : {}),
      ...(type === 2 && i % 7 === 0 ? { cache_creation_tokens: Math.floor(pt * 0.2), cache_creation_ratio: 1.25 } : {}),
      ...(type === 2 && i % 5 === 0 ? { admin_info: { use_channel: [String((i % 9) + 1)], channel_affinity: { rule_name: 'session-sticky', using_group: 'default', key_hint: 'sess…9f', key_fp: `fp_${i}` } } } : {}),
    }),
  }
})

export const TASKS = Array.from({ length: 18 }, (_, i) => ({
  id: 300 - i, task_id: `task_${(77777 + i * 131).toString(36)}`, platform: i % 3 === 0 ? 'suno' : i % 3 === 1 ? 'kling' : 'mj',
  action: i % 3 === 0 ? 'MUSIC' : i % 3 === 1 ? 'GENERATE' : 'IMAGINE', status: i % 6 === 5 ? 'FAILURE' : i % 4 === 3 ? 'IN_PROGRESS' : 'SUCCESS',
  progress: i % 4 === 3 ? '60%' : '100%', submit_time: NOW - i * 5000, finish_time: i % 4 === 3 ? 0 : NOW - i * 5000 + 120,
  fail_reason: i % 6 === 5 ? '内容安全审核未通过（演示）' : '', quota: 175000, user_id: 3, channel_id: 1,
  prompt: pick(['一只在雨夜霓虹下的猫', '江南水墨风格的山水', 'lo-fi 钢琴 30 秒', '海边日出延时摄影']),
  image_url: '',
}))

export const AUDIT = Array.from({ length: 24 }, (_, i) => ({
  id: 500 - i, created_at: NOW - i * 7200, user_id: i % 3 === 0 ? 4 : 3, username: i % 3 === 0 ? 'alice' : 'demo',
  operator: i % 4 === 0 ? 'admin' : 'system', action: pick(['quota.adjust', 'topup.complete', 'redemption.use', 'subscription.grant', 'checkin.reward']),
  before: Math.floor(rnd() * 1e7), after: Math.floor(rnd() * 1e7), reason: pick(['管理员手动调整', '兑换码 KBQ-…', '签到奖励', '订阅发放']),
}))

export const PLANS = [
  { id: 1, title: '开发者月卡', subtitle: '每月 $20 额度', price_amount: 15, currency: 'USD', duration_unit: 'month', duration_value: 1, total_amount: 20 * 500000, enabled: true, sort_order: 1, upgrade_group: 'vip', max_purchase_per_user: 0, quota_reset_period: 'month' },
  { id: 2, title: '团队季卡', subtitle: '季度 $90 额度 + VIP 分组', price_amount: 60, currency: 'USD', duration_unit: 'month', duration_value: 3, total_amount: 90 * 500000, enabled: true, sort_order: 2, upgrade_group: 'vip', max_purchase_per_user: 2, quota_reset_period: 'never' },
  { id: 3, title: '企业年卡（下架）', subtitle: '已停售', price_amount: 999, currency: 'USD', duration_unit: 'year', duration_value: 1, total_amount: 1500 * 500000, enabled: false, sort_order: 3, upgrade_group: 'svip', max_purchase_per_user: 1, quota_reset_period: 'month' },
]

export const ANNOUNCEMENTS = [
  { id: 1, content: '12 月 10 日 02:00–04:00 数据库维护，期间可能出现短暂 5xx。', publishDate: NOW - 86400, type: 'warning', extra: '维护期间请求会自动重试至备用线路。' },
  { id: 2, content: '新增 claude-sonnet-4-5 与 glm-4.6 模型。', publishDate: NOW - 86400 * 3, type: 'success', extra: '' },
  { id: 3, content: '令牌支持按 IP 白名单限制。', publishDate: NOW - 86400 * 9, type: 'default', extra: '' },
]
export const FAQ = [
  { id: 1, question: '如何获取 API Key？', answer: '进入「API 令牌」新建令牌，复制以 sk- 开头的密钥。' },
  { id: 2, question: '额度如何计算？', answer: '按模型倍率 × 分组倍率 × token 数计费，详见模型定价页。' },
  { id: 3, question: '支持哪些接口格式？', answer: 'OpenAI Chat/Responses、Anthropic Messages、Gemini 原生格式等。' },
]
export const API_INFO = [
  { id: 1, url: 'https://api.kbq.example', route: '主线路', description: '全球加速', color: 'blue' },
  { id: 2, url: 'https://cn.kbq.example', route: '国内直连', description: '大陆优化', color: 'green' },
]
export const UPTIME = [
  { categoryName: '核心', monitors: [{ name: 'API 网关', status: 1, uptime: 0.9998 }, { name: '控制台', status: 1, uptime: 0.9999 }] },
  { categoryName: '上游', monitors: [{ name: 'OpenAI', status: 1, uptime: 0.997 }, { name: 'Anthropic', status: 0, uptime: 0.972 }] },
  { categoryName: '模型服务', monitors: [{ name: 'gpt-4o', status: 1, uptime: 0.9991 }, { name: 'claude-sonnet-4-5', status: 1, uptime: 0.9963 }, { name: 'gemini-2.5-pro', status: 2, uptime: 0.9902 }, { name: 'deepseek-chat', status: 1, uptime: 0.9987 }, { name: 'glm-4.6', status: 3, uptime: 0.9815 }] },
]
// /api/status `chats` in the rc.52 shape: array of single-key objects { name: urlTemplate }.
// Example hosts only; the demo UI never loads or redirects to them.
export const CHAT_PRESETS: Record<string, string>[] = [
  { 'NextChat 示例': 'https://nextchat.example/#/?settings={"key":"{key}","url":"{address}"}' },
  { 'Lobe Chat 示例': 'https://lobechat.example/?settings={"keyVaults":{"openai":{"apiKey":"{key}","baseURL":"{address}/v1"}}}' },
  { '公开文档站（无需令牌）': 'https://docs.kbq.example/chat' },
  { 'Cherry Studio': 'cherrystudio://providers/api-keys?v=1&data={cherryConfig}' },
  { '流畅阅读': 'fluentread' },
]

// Chat-capable models for the playground (excludes embeddings / image / task models).
export const CHAT_MODEL_EXCLUDE = /embedding|dall-e|suno|kling/

export const DEPLOYMENTS: any[] = []
export const SYSTEM_INSTANCES = [
  { node_name: 'node-a', version: 'v1.0.0-rc.52', started_at: NOW - 86400 * 6, last_seen: NOW - 20, goroutines: 312, mem_mb: 148, online: true },
  { node_name: 'node-b', version: 'v1.0.0-rc.52', started_at: NOW - 86400 * 2, last_seen: NOW - 45, goroutines: 280, mem_mb: 131, online: true },
  { node_name: 'node-old', version: 'v1.0.0-rc.49', started_at: NOW - 86400 * 30, last_seen: NOW - 86400 * 3, goroutines: 0, mem_mb: 0, online: false },
]
export const TASK_PLUGINS = [
  { key: 'suno', name: 'Suno 音乐', author: 'new-api', version: '1.2.0', enabled: true, description: 'Suno 音乐生成任务转发与轮询' },
  { key: 'kling', name: '可灵视频', author: 'new-api', version: '1.0.3', enabled: true, description: '可灵视频生成任务' },
  { key: 'midjourney', name: 'Midjourney Proxy', author: 'community', version: '0.9.1', enabled: false, description: 'MJ Proxy 绘图任务' },
]
export const REQUEST_PLUGINS = [
  { key: 'header-rewrite', name: '请求头改写', order: 1, enabled: true, description: '按规则增删上游请求头' },
  { key: 'prompt-guard', name: '提示词安全检查', order: 2, enabled: true, description: '敏感词命中时拒绝请求' },
  { key: 'body-patch', name: '请求体补丁', order: 3, enabled: false, description: '对指定模型注入默认参数' },
]
export const SYSTEM_TASKS = [
  { id: 1, name: '渠道余额更新', status: 'success', started_at: NOW - 3600, finished_at: NOW - 3590 },
  { id: 2, name: '上游模型检测', status: 'running', started_at: NOW - 60, finished_at: 0 },
  { id: 3, name: '日志清理', status: 'failed', started_at: NOW - 86400, finished_at: NOW - 86390, error: '磁盘只读（演示）' },
]
