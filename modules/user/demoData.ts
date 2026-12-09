/**
 * Opus-User 模块 — 演示数据与本地状态（DEMO ONLY）
 *
 * 边界声明：
 * - 本文件所有数据均为确定性伪随机生成的示例，不来自任何真实后端。
 * - 写操作只修改内存 + localStorage('kbq-u-demo:v1')，绝不发起网络请求。
 * - 支付/邮件/OAuth/Passkey/2FA 在演示态只返回 { demo: true } 的"演示结果"，
 *   UI 必须显示"演示，未提交后端"，不得表述为真实成功。
 * - 演示明文密钥为 `sk-demo-` 前缀的随机串，不是任何真实凭据。
 */
import type {
  AccessToken, Announcement, ApiToken, AsyncTask, AuditLog, ChatPreset, CheckinStatus, DashboardPoint,
  DrawingTask, FaqItem, FlowEdge, LoginSession, PasskeyItem, SiteStatus, SubscriptionPlan, TopupRecord,
  UptimeMonitor, UsageLog, UserSelf, UserSubscription,
} from './types';

/* ---------- 确定性伪随机 ---------- */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261208);
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
const int = (min: number, max: number) => Math.floor(min + rnd() * (max - min + 1));
const hex = (n: number) => Array.from({ length: n }, () => '0123456789abcdef'[int(0, 15)]).join('');
const alnum = (n: number) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[int(0, 55)]).join('');

/** 演示时间锚：固定在生成时刻附近，保证"最近 7 天"有数据 */
export const DEMO_NOW = Math.floor(Date.now() / 1000);
const DAY = 86400;

export const DEMO_MODELS = [
  'deepseek-chat', 'deepseek-reasoner', 'gpt-4.1', 'gpt-4.1-mini', 'claude-sonnet-4', 'gemini-2.5-pro', 'qwen-max', 'glm-4.6',
] as const;
export const DEMO_GROUPS = ['default', 'vip', 'svip'] as const;
const IMG = (seed: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="#eef1ff"/><g fill="none" stroke="#4d6bfe" stroke-width="3"><circle cx="256" cy="230" r="${80 + (seed.length % 5) * 12}"/><path d="M96 420 L210 300 L290 370 L350 320 L420 420 Z"/></g><text x="256" y="480" font-family="sans-serif" font-size="20" text-anchor="middle" fill="#64748b">DEMO · ${seed}</text></svg>`,
  )}`;

/* ---------- 站点与用户 ---------- */
export const demoStatus: SiteStatus = {
  system_name: '空悲切 · KBQ API',
  server_address: 'https://api.example.invalid',
  quota_per_unit: 500000,
  quota_display_type: 'USD',
  usd_exchange_rate: 7.2,
  custom_currency_symbol: '¤',
  custom_currency_exchange_rate: 1,
  display_in_currency: true,
  checkin_enabled: true,
  github_oauth: true,
  discord_oauth: false,
  oidc_enabled: true,
  linuxdo_oauth: true,
  telegram_oauth: true,
  wechat_login: false,
  passkey_login: true,
  email_verification: true,
  pay_methods: [
    { type: 'alipay', name: '支付宝' },
    { type: 'wxpay', name: '微信支付' },
    { type: 'stripe', name: 'Stripe', min_topup: 5 },
  ],
  min_topup: 1,
  topup_discount: { '50': 0.98, '100': 0.95, '500': 0.9 },
  amount_options: [10, 20, 50, 100, 200, 500],
  Chats: [
    { name: 'Lobe Chat', url: 'https://chat.example.invalid/?settings={"keyVaults":{"openai":{"apiKey":"{{API_KEY}}","baseURL":"{{SERVER_ADDRESS}}/v1"}}}', kind: 'web' },
    { name: 'NextChat', url: 'https://nextchat.example.invalid/#/?settings={"key":"{{API_KEY}}","url":"{{SERVER_ADDRESS}}"}', kind: 'web' },
    { name: 'Cherry Studio', url: 'cherrystudio://providers/api-keys?v=1&data={{API_KEY}}', kind: 'external' },
  ] satisfies ChatPreset[],
  docs_link: 'https://docs.example.invalid',
};

export const demoUser: UserSelf = {
  id: 1024,
  username: 'demo_user',
  display_name: '演示用户',
  email: 'demo@example.invalid',
  role: 1,
  status: 1,
  group: 'vip',
  quota: 18_640_000,
  used_quota: 6_215_430,
  request_count: 12_843,
  aff_code: 'KBQ7X2',
  aff_count: 6,
  aff_quota: 1_250_000,
  aff_history_quota: 3_000_000,
  inviter_id: 0,
  github_id: 'demo-gh',
  discord_id: '',
  oidc_id: '',
  linux_do_id: '',
  telegram_id: '',
  wechat_id: '',
  setting: {
    language: 'zh-CN',
    notify_type: 'email',
    quota_warning_threshold: 500000,
    webhook_url: '',
    notification_email: '',
    accept_unset_model_ratio_model: false,
    record_ip_log: true,
    sidebar_modules: { playground: true, chat: true, wallet: true, usage_logs: true, keys: true },
  },
  created_at: DEMO_NOW - 210 * DAY,
};

/* ---------- 生成器 ---------- */
function genTokens(): ApiToken[] {
  const names = ['生产环境', '本地开发', 'CI 流水线', 'Cursor', '数据清洗脚本', '客服机器人', '临时测试', '旧版集成', '团队共享', '夜间批处理', '移动端', '评测基准'];
  return names.map((name, i) => {
    const unlimited = i % 4 === 1;
    const status = (i === 6 ? 2 : i === 7 ? 3 : i === 9 ? 4 : 1) as ApiToken['status'];
    return {
      id: 300 + i,
      name,
      key_masked: `sk-${alnum(4)}••••${alnum(4)}`,
      status,
      remain_quota: unlimited ? 0 : status === 4 ? 0 : int(100_000, 9_000_000),
      used_quota: int(10_000, 4_000_000),
      unlimited_quota: unlimited,
      expired_time: i === 7 ? DEMO_NOW - 3 * DAY : i % 3 === 0 ? -1 : DEMO_NOW + int(5, 180) * DAY,
      created_time: DEMO_NOW - int(1, 200) * DAY,
      accessed_time: i === 7 ? DEMO_NOW - 40 * DAY : DEMO_NOW - int(60, 86400 * 4),
      group: pick(DEMO_GROUPS),
      auto_group: i === 3,
      auto_groups: i === 3 ? ['vip', 'default'] : [],
      model_limits_enabled: i % 5 === 2,
      model_limits: i % 5 === 2 ? ['deepseek-chat', 'gpt-4.1-mini'] : [],
      allow_ips: i === 0 ? '10.0.0.0/8\n203.0.113.7' : '',
      allow_user_quota_query: i % 2 === 0,
      cross_group_retry: i === 3,
    };
  });
}

function genLogs(tokens: ApiToken[]): UsageLog[] {
  const out: UsageLog[] = [];
  for (let i = 0; i < 260; i++) {
    const r = rnd();
    const type = (r < 0.82 ? 2 : r < 0.9 ? 5 : r < 0.94 ? 1 : r < 0.97 ? 3 : 4) as UsageLog['type'];
    const model = pick(DEMO_MODELS);
    const pt = int(80, 9000);
    const ct = type === 2 ? int(20, 3000) : 0;
    const created = DEMO_NOW - Math.floor(Math.pow(rnd(), 1.4) * 14 * DAY);
    const tk = pick(tokens);
    out.push({
      id: 900000 - i,
      created_at: created,
      type,
      username: i % 9 === 0 ? 'alice' : 'demo_user',
      user_id: i % 9 === 0 ? 1001 : 1024,
      token_name: type === 2 || type === 5 ? tk.name : '',
      model_name: type === 2 || type === 5 ? model : '',
      group: tk.group,
      channel: int(1, 12),
      quota: type === 2 ? Math.round((pt * 0.6 + ct * 2.4) * (model.includes('gpt-4.1') && !model.includes('mini') ? 4 : 1)) : type === 1 ? 5_000_000 : 0,
      prompt_tokens: type === 2 ? pt : 0,
      completion_tokens: ct,
      cache_read_tokens: type === 2 && rnd() < 0.4 ? int(100, pt) : 0,
      cache_creation_tokens: type === 2 && rnd() < 0.15 ? int(100, 2000) : 0,
      use_time: type === 2 ? +(rnd() * 18 + 0.3).toFixed(2) : 0,
      is_stream: rnd() < 0.7,
      request_id: 'req_' + hex(20),
      upstream_request_id: type === 2 ? 'up_' + hex(16) : '',
      content:
        type === 1 ? '在线充值 $10.00（演示）' : type === 3 ? '管理员调整额度（演示）' : type === 4 ? '系统赠送签到奖励（演示）' : type === 5 ? 'upstream error: 429 rate limited' : `模型倍率 ${(rnd() * 2 + 0.5).toFixed(2)}，分组倍率 1`,
      ip: `203.0.113.${int(2, 250)}`,
      other:
        type === 2
          ? { prompt: i % 3 === 0 ? '请用三句话解释向量数据库的召回与重排区别。' : undefined, frt: int(180, 2400), image_url: i % 23 === 0 ? IMG('log' + i) : undefined }
          : type === 5
            ? { fail_reason: 'Upstream returned 429: Too Many Requests (demo)' }
            : undefined,
    });
  }
  return out.sort((a, b) => b.created_at - a.created_at);
}

function genDrawing(): DrawingTask[] {
  const actions: DrawingTask['action'][] = ['IMAGINE', 'UPSCALE', 'VARIATION', 'BLEND', 'DESCRIBE', 'REROLL'];
  const prompts = ['雨夜的旧书店，暖光，35mm', '极简线条的鲸鱼标志', '雪山湖面倒影，清晨薄雾', '赛璐璐风格的猫咪宇航员', '中式庭院俯视图，水墨'];
  return Array.from({ length: 34 }, (_, i) => {
    const status: DrawingTask['status'] = i === 0 ? 'IN_PROGRESS' : i === 1 ? 'SUBMITTED' : i % 7 === 3 ? 'FAILURE' : 'SUCCESS';
    const submit = DEMO_NOW - i * int(1800, 14000);
    return {
      id: 5000 + i,
      mj_id: hex(8) + '-' + hex(4),
      action: pick(actions),
      status,
      progress: status === 'SUCCESS' ? '100%' : status === 'IN_PROGRESS' ? '46%' : status === 'FAILURE' ? '0%' : '0%',
      prompt: pick(prompts),
      prompt_en: 'demo prompt translation',
      image_url: status === 'SUCCESS' ? IMG('mj' + i) : '',
      fail_reason: status === 'FAILURE' ? 'Banned prompt detected (demo)' : '',
      submit_time: submit,
      start_time: submit + 5,
      finish_time: status === 'SUCCESS' || status === 'FAILURE' ? submit + int(30, 160) : 0,
      quota: int(50_000, 200_000),
      channel_id: int(1, 4),
      username: 'demo_user',
    };
  });
}

function genTasks(): AsyncTask[] {
  const plats: AsyncTask['platform'][] = ['suno', 'kling', 'jimeng', 'vidu', 'sora', 'veo'];
  return Array.from({ length: 28 }, (_, i) => {
    const status: AsyncTask['status'] = i === 0 ? 'IN_PROGRESS' : i === 1 ? 'QUEUED' : i % 6 === 4 ? 'FAILURE' : 'SUCCESS';
    const platform = pick(plats);
    const submit = DEMO_NOW - i * int(2400, 18000);
    return {
      id: 7000 + i,
      task_id: 'task_' + hex(14),
      platform,
      action: platform === 'suno' ? 'MUSIC' : 'generate',
      status,
      progress: status === 'SUCCESS' ? '100%' : status === 'IN_PROGRESS' ? '62%' : '0%',
      fail_reason: status === 'FAILURE' ? 'content policy violation (demo)' : '',
      submit_time: submit,
      start_time: submit + 8,
      finish_time: status === 'SUCCESS' || status === 'FAILURE' ? submit + int(40, 600) : 0,
      quota: int(100_000, 900_000),
      username: 'demo_user',
      model_name: platform === 'suno' ? 'suno-v4' : platform + '-video',
      artifacts: status === 'SUCCESS' ? [{ kind: platform === 'suno' ? 'audio' : 'image', url: IMG('task' + i) }] : [],
    };
  });
}

function genAudit(): AuditLog[] {
  const acts = [
    ['token.create', '令牌「CI 流水线」'], ['token.update', '令牌「生产环境」'], ['token.delete', '令牌「旧测试」'],
    ['user.password.change', '账户密码'], ['user.2fa.enable', '两步验证'], ['user.setting.update', '通知偏好'],
    ['user.binding.unbind', 'GitHub 绑定'], ['admin.user.quota', '用户 alice'], ['admin.channel.update', '渠道 #3'],
  ] as const;
  return Array.from({ length: 48 }, (_, i) => {
    const [action, target] = pick(acts);
    const admin = action.startsWith('admin');
    return {
      id: 12000 - i,
      created_at: DEMO_NOW - i * int(1200, 20000),
      user_id: admin ? 1 : i % 5 === 0 ? 1001 : 1024,
      username: admin ? 'root' : i % 5 === 0 ? 'alice' : 'demo_user',
      action,
      target,
      ip: `198.51.100.${int(2, 250)}`,
      result: i % 11 === 5 ? 'failure' : 'success',
      changes:
        action === 'token.update'
          ? [{ field: 'remain_quota', before: '2,000,000', after: '5,000,000' }, { field: 'expired_time', before: '2026-12-31', after: '永不过期' }]
          : action === 'admin.user.quota'
            ? [{ field: 'quota', before: '1,000,000', after: '6,000,000' }]
            : action === 'user.setting.update'
              ? [{ field: 'notify_type', before: 'none', after: 'email' }]
              : [],
    } satisfies AuditLog;
  });
}

function genSeries(): DashboardPoint[] {
  const out: DashboardPoint[] = [];
  const startHour = Math.floor((DEMO_NOW - 30 * DAY) / 3600) * 3600;
  for (let t = startHour; t <= DEMO_NOW; t += 3600) {
    const hour = new Date(t * 1000).getHours();
    const diurnal = 0.35 + 0.65 * Math.max(0, Math.sin(((hour - 6) / 24) * Math.PI * 2));
    for (const m of DEMO_MODELS) {
      if (rnd() < 0.35) continue;
      const weight = m === 'deepseek-chat' ? 3 : m === 'gpt-4.1-mini' ? 2 : m === 'claude-sonnet-4' ? 1.4 : 0.8;
      const count = Math.round(rnd() * 14 * weight * diurnal);
      if (!count) continue;
      const tokens = count * int(600, 3200);
      out.push({ t, model: m, count, tokens, quota: Math.round(tokens * (m.startsWith('gpt-4.1') && !m.endsWith('mini') ? 3 : 0.8)) });
    }
  }
  return out;
}

function genFlow(tokens: ApiToken[]): FlowEdge[] {
  const out: FlowEdge[] = [];
  for (const t of tokens.filter((x) => x.status === 1).slice(0, 6)) {
    const models = [...DEMO_MODELS].sort(() => rnd() - 0.5).slice(0, int(2, 4));
    for (const m of models) {
      const count = int(20, 900);
      const tokensN = count * int(500, 3000);
      out.push({ source: t.name, target: m, count, tokens: tokensN, quota: Math.round(tokensN * 0.9) });
    }
  }
  return out;
}

function genTopups(): TopupRecord[] {
  const methods = ['alipay', 'wxpay', 'stripe', 'redemption'];
  return Array.from({ length: 23 }, (_, i) => {
    const money = pick([10, 20, 50, 100]);
    const status: TopupRecord['status'] = i === 0 ? 'pending' : i % 8 === 5 ? 'expired' : 'success';
    const ct = DEMO_NOW - i * int(DAY, 9 * DAY);
    return {
      id: 800 + i,
      trade_no: 'DEMO' + hex(12).toUpperCase(),
      amount: money * 500000,
      money,
      payment_method: pick(methods),
      status,
      create_time: ct,
      complete_time: status === 'success' ? ct + int(10, 200) : 0,
    };
  });
}

/* ---------- 静态内容 ---------- */
export const demoPlans: SubscriptionPlan[] = [
  { id: 1, title: '入门月卡', subtitle: '个人开发与原型验证', price: 19, currency: 'USD', duration_days: 30, quota: 15_000_000, features: ['每月 $30 等值额度', '基础模型全开放', '社区支持'], pay_methods: ['balance', 'stripe'], enabled: true },
  { id: 2, title: '专业月卡', subtitle: '小团队稳定生产使用', price: 59, currency: 'USD', duration_days: 30, quota: 60_000_000, features: ['每月 $120 等值额度', '优先路由 vip 分组', '工单支持'], pay_methods: ['balance', 'stripe', 'creem'], enabled: true },
  { id: 3, title: '年度团队', subtitle: '长期合作，按年结算', price: 599, currency: 'USD', duration_days: 365, quota: 800_000_000, features: ['全年 $1,600 等值额度', 'svip 分组', '专属渠道与 SLA'], pay_methods: ['stripe', 'waffo'], enabled: true },
];

export const demoAnnouncements: Announcement[] = [
  { id: 1, title: '12 月模型上新：deepseek-reasoner 降价', content: '自 12 月 1 日起 deepseek-reasoner 输入价格下调 30%。\n\n已有令牌无需更换，价格按调用时刻计算。', date: DEMO_NOW - 2 * DAY, type: 'success' },
  { id: 2, title: '计划维护通知', content: '12 月 15 日 02:00–02:30（UTC+8）进行数据库维护，期间可能出现短暂 503，请客户端做好重试。', date: DEMO_NOW - 5 * DAY, type: 'warning' },
  { id: 3, title: '审计日志上线', content: '用户可在「日志 → 审计」查看自己的敏感操作记录。', date: DEMO_NOW - 12 * DAY, type: 'default' },
];
export const demoFaq: FaqItem[] = [
  { q: '额度是如何计算的？', a: '按「模型倍率 × 分组倍率 × token 数」扣除，具体倍率可在模型广场查看。' },
  { q: '令牌泄露了怎么办？', a: '立即在「令牌」页禁用或删除该令牌，然后新建一个替换；可设置 IP 白名单降低风险。' },
  { q: '支持哪些接入协议？', a: 'OpenAI 兼容 /v1/chat/completions、/v1/responses，Claude /v1/messages，Gemini 原生等。' },
];
export const demoUptime: UptimeMonitor[] = [
  { name: 'API 网关', group: '核心', status: 1, uptime: 0.9998 },
  { name: 'OpenAI 渠道', group: '上游', status: 1, uptime: 0.9971 },
  { name: 'Claude 渠道', group: '上游', status: 2, uptime: 0.9902 },
  { name: 'Gemini 渠道', group: '上游', status: 0, uptime: 0.9613 },
];
export const demoApiInfo = [
  { label: '主线路', url: 'https://api.example.invalid', note: '推荐，全球加速' },
  { label: '备用线路', url: 'https://api2.example.invalid', note: '主线路异常时使用' },
];

/* ---------- 可变状态（持久化到 localStorage） ---------- */
export interface DemoState {
  user: UserSelf;
  tokens: ApiToken[];
  /** 演示明文（仅演示态存在；真实模式从不在前端持久化 key） */
  tokenSecrets: Record<number, string>;
  logs: UsageLog[];
  drawing: DrawingTask[];
  tasks: AsyncTask[];
  audit: AuditLog[];
  topups: TopupRecord[];
  subscription: UserSubscription | null;
  passkeys: PasskeyItem[];
  sessions: LoginSession[];
  accessTokens: AccessToken[];
  twofa: boolean;
  checkin: CheckinStatus;
  usedRedeemCodes: string[];
}

const STORAGE_KEY = 'kbq-u-demo:v1';
let state: DemoState | null = null;
const listeners = new Set<() => void>();

function fresh(): DemoState {
  const tokens = genTokens();
  const secrets: Record<number, string> = {};
  tokens.forEach((t) => (secrets[t.id] = 'sk-demo-' + alnum(40)));
  const today = new Date().getDate();
  return {
    user: demoUser,
    tokens,
    tokenSecrets: secrets,
    logs: genLogs(tokens),
    drawing: genDrawing(),
    tasks: genTasks(),
    audit: genAudit(),
    topups: genTopups(),
    subscription: { plan_id: 1, plan_title: '入门月卡', start_time: DEMO_NOW - 12 * DAY, end_time: DEMO_NOW + 18 * DAY, status: 'active' },
    passkeys: [{ id: 'pk_' + hex(10), name: 'MacBook Touch ID', created_at: DEMO_NOW - 40 * DAY, last_used_at: DEMO_NOW - 2 * DAY }],
    sessions: [
      { id: 's1', device: 'Safari · iPhone', ip: '203.0.113.20', location: '上海', created_at: DEMO_NOW - 3600, last_active_at: DEMO_NOW - 30, current: true },
      { id: 's2', device: 'Chrome · macOS', ip: '198.51.100.8', location: '杭州', created_at: DEMO_NOW - 4 * DAY, last_active_at: DEMO_NOW - 7200, current: false },
      { id: 's3', device: 'Firefox · Windows', ip: '192.0.2.44', location: '未知', created_at: DEMO_NOW - 20 * DAY, last_active_at: DEMO_NOW - 9 * DAY, current: false },
    ],
    accessTokens: [{ id: 1, name: '运维脚本', scopes: ['self:read', 'token:read'], created_at: DEMO_NOW - 30 * DAY, expires_at: DEMO_NOW + 60 * DAY, last_used_at: DEMO_NOW - DAY }],
    twofa: false,
    checkin: { enabled: true, checked_today: false, streak: 3, month_days: [today - 3, today - 2, today - 1].filter((d) => d > 0), last_reward: 50000 },
    usedRedeemCodes: [],
  };
}

export function demoState(): DemoState {
  if (state) return state;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      // 只持久化"用户可改"的部分，日志等大数据每次重新生成
      const base = fresh();
      state = { ...base, ...pickPersisted(parsed) };
      return state;
    }
  } catch {
    /* 损坏则重建 */
  }
  state = fresh();
  return state;
}

const PERSIST_KEYS = ['user', 'tokens', 'tokenSecrets', 'topups', 'subscription', 'passkeys', 'sessions', 'accessTokens', 'twofa', 'checkin', 'usedRedeemCodes'] as const;
function pickPersisted(p: Partial<DemoState>): Partial<DemoState> {
  const o: Partial<DemoState> = {};
  for (const k of PERSIST_KEYS) if (p[k] !== undefined) (o as Record<string, unknown>)[k] = p[k];
  return o;
}

export function updateDemo(mut: (s: DemoState) => void) {
  const s = demoState();
  mut(s);
  try {
    const slim: Partial<DemoState> = {};
    for (const k of PERSIST_KEYS) (slim as Record<string, unknown>)[k] = s[k];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  } catch {
    /* 存储满或隐私模式：仅内存 */
  }
  listeners.forEach((l) => l());
}

export function resetDemo() {
  state = fresh();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function subscribeDemo(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const demoSeries = genSeries();
export const demoFlow = () => genFlow(demoState().tokens);
export const newDemoSecret = () => 'sk-demo-' + alnum(40);
export const demoHex = hex;
export const DEMO_DAY = DAY;
