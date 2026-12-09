/**
 * Opus-User 模块 — API adapter（演示 / 生产 物理隔离）
 *
 * - live：通过注入的 `http`（默认同源 fetch）调用 new-api 接口，严格检查 { success, message, data }。
 *   集成时 Core 应注入自己的请求层（含 Bearer 内存令牌、401 单飞刷新、X-Security-Proof 注入）。
 * - demo：只读写 demoData 的本地状态，永不发网络请求；所有写操作结果带 demo:true。
 *
 * 所有 live 端点状态为 unverified（未与真实后端联调），详见 MANIFEST.md。
 */
import type {
  AccessToken, ApiToken, AsyncTask, AuditLog, CheckinStatus, DashboardPoint, DrawingTask, FlowEdge, LogStat,
  LoginSession, PageResult, PasskeyItem, ProofMethod, RunMode, SiteStatus, SubscriptionPlan, TokenDraft,
  TopupRecord, UsageLog, UserSelf, UserSetting, UserSubscription,
} from './types';
import {
  DEMO_DAY, DEMO_NOW, demoAnnouncements, demoApiInfo, demoFaq, demoFlow, demoHex, demoPlans, demoSeries,
  demoState, demoStatus, demoUptime, newDemoSecret, updateDemo,
} from './demoData';

export interface HttpOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  /** 一次性安全证明（X-Security-Proof） */
  proof?: string;
  signal?: AbortSignal;
}
export type HttpFn = <T>(path: string, opts?: HttpOptions) => Promise<T>;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

/** 默认 live 请求：同源 + credentials，检查业务 success。Core 集成时应替换为带 Bearer/刷新 的实现。 */
export const defaultHttp: HttpFn = async <T,>(path: string, opts: HttpOptions = {}) => {
  const qs = opts.query
    ? '?' + Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
    : '';
  const headers: Record<string, string> = { 'Cache-Control': 'no-cache, no-store' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.proof) headers['X-Security-Proof'] = opts.proof;
  let res: Response;
  try {
    res = await fetch(path + (qs.length > 1 ? qs : ''), {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('网络不可达，请检查连接后重试', 0);
  }
  let json: { success?: boolean; message?: string; data?: T } | null = null;
  try {
    json = await res.json();
  } catch {
    /* 非 JSON */
  }
  if (!res.ok) throw new ApiError(json?.message || `请求失败（HTTP ${res.status}）`, res.status);
  if (!json || json.success !== true) throw new ApiError(json?.message || '服务端返回失败', res.status);
  return json.data as T;
};

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
const lat = () => 180 + Math.random() * 260;

function paginate<T>(rows: T[], page: number, size: number): PageResult<T> {
  const p = Math.max(1, page);
  return { items: rows.slice((p - 1) * size, p * size), total: rows.length, page: p, page_size: size };
}

export interface DemoResult {
  demo: true;
  note: string;
}
export type WriteResult = DemoResult | { demo: false };

/* ---------------- 查询参数类型 ---------------- */
export interface TokenQuery { page: number; size: number; keyword?: string; status?: number | ''; group?: string }
export interface LogQuery {
  page: number; page_size: number; type?: number | ''; model_name?: string; token_name?: string; group?: string;
  channel?: string; username?: string; request_id?: string; start_timestamp?: number; end_timestamp?: number;
  scope: 'self' | 'all';
}
export interface TaskQuery { page: number; page_size: number; status?: string; keyword?: string; start_timestamp?: number; end_timestamp?: number; scope: 'self' | 'all'; platform?: string }
export interface AuditQuery { page: number; page_size: number; action?: string; username?: string; result?: string; start_timestamp?: number; end_timestamp?: number; scope: 'self' | 'all' }
export interface DataQuery { start_timestamp: number; end_timestamp: number; granularity: 'hour' | 'day' | 'week'; model?: string; group?: string }

export interface ProofMethodsResp { methods: ProofMethod[] }

/* ---------------- Adapter 工厂 ---------------- */
export function createUserApi(mode: RunMode, http: HttpFn = defaultHttp) {
  const isDemo = mode === 'demo';
  const D = (note: string): DemoResult => ({ demo: true, note });

  return {
    mode,

    /* ---- 站点 / 用户 ---- */
    async status(signal?: AbortSignal): Promise<SiteStatus> {
      if (isDemo) return (await wait(60, signal), demoStatus);
      return http<SiteStatus>('/api/status', { signal });
    },
    async self(signal?: AbortSignal): Promise<UserSelf> {
      if (isDemo) return (await wait(lat(), signal), structuredClone(demoState().user));
      return http<UserSelf>('/api/user/self', { signal });
    },
    async updateSelf(patch: Partial<Pick<UserSelf, 'display_name' | 'username'>>): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => Object.assign(s.user, patch));
        return D('资料仅保存在本机演示数据');
      }
      await http('/api/user/self', { method: 'PUT', body: patch });
      return { demo: false };
    },
    async updateSetting(patch: Partial<UserSetting>): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.user.setting = { ...s.user.setting, ...patch }));
        return D('偏好仅保存在本机演示数据');
      }
      await http('/api/user/setting', { method: 'PUT', body: patch });
      return { demo: false };
    },

    /* ---- 仪表盘 ---- */
    async dashboardData(q: DataQuery, scope: 'self' | 'all', signal?: AbortSignal): Promise<DashboardPoint[]> {
      if (isDemo) {
        await wait(lat(), signal);
        return demoSeries.filter((p) => p.t >= q.start_timestamp && p.t <= q.end_timestamp && (!q.model || p.model === q.model));
      }
      // 原站：/api/data/self (用户) 与 /api/data (管理员)；返回原始小时桶，前端聚合
      const raw = await http<{ created_at: number; model_name: string; count: number; quota: number; token_used: number }[]>(
        scope === 'all' ? '/api/data/' : '/api/data/self',
        { query: { start_timestamp: q.start_timestamp, end_timestamp: q.end_timestamp, default_time: q.granularity }, signal },
      );
      return (raw ?? []).map((r) => ({ t: r.created_at, model: r.model_name, count: r.count, quota: r.quota, tokens: r.token_used }));
    },
    async logStat(q: Partial<LogQuery>, signal?: AbortSignal): Promise<LogStat> {
      if (isDemo) {
        await wait(lat(), signal);
        const rows = demoState().logs.filter((l) => l.type === 2 && (!q.start_timestamp || l.created_at >= q.start_timestamp));
        const quota = rows.reduce((a, b) => a + b.quota, 0);
        const tokens = rows.reduce((a, b) => a + b.prompt_tokens + b.completion_tokens, 0);
        return { quota, rpm: +(rows.length / (14 * 1440)).toFixed(3), tpm: Math.round(tokens / (14 * 1440)), count: rows.length };
      }
      return http<LogStat>(q.scope === 'all' ? '/api/log/stat' : '/api/log/self/stat', { query: { ...q, scope: undefined }, signal });
    },
    async flow(q: DataQuery, scope: 'self' | 'all', signal?: AbortSignal): Promise<FlowEdge[]> {
      if (isDemo) return (await wait(lat(), signal), demoFlow());
      return http<FlowEdge[]>(scope === 'all' ? '/api/data/flow' : '/api/data/flow/self', { query: { start_timestamp: q.start_timestamp, end_timestamp: q.end_timestamp }, signal });
    },
    async overviewContent(signal?: AbortSignal) {
      if (isDemo) {
        await wait(lat(), signal);
        return { announcements: demoAnnouncements, faq: demoFaq, apiInfo: demoApiInfo, uptime: demoUptime };
      }
      // 原站公告/FAQ/API 信息来自 /api/status 的 content 字段与 /api/uptime/status
      const [notice, uptime] = await Promise.allSettled([
        http<{ announcements?: typeof demoAnnouncements; faq?: typeof demoFaq; api_info?: typeof demoApiInfo }>('/api/status', { signal }),
        http<typeof demoUptime>('/api/uptime/status', { signal }),
      ]);
      const n = notice.status === 'fulfilled' ? notice.value : {};
      return {
        announcements: n.announcements ?? [],
        faq: n.faq ?? [],
        apiInfo: n.api_info ?? [],
        uptime: uptime.status === 'fulfilled' ? uptime.value ?? [] : [],
      };
    },

    /* ---- 令牌 ---- */
    async tokens(q: TokenQuery, signal?: AbortSignal): Promise<PageResult<ApiToken>> {
      if (isDemo) {
        await wait(lat(), signal);
        const kw = (q.keyword ?? '').trim().toLowerCase();
        const rows = demoState().tokens.filter(
          (t) => (!kw || t.name.toLowerCase().includes(kw) || t.key_masked.toLowerCase().includes(kw)) && (q.status === '' || q.status === undefined || t.status === q.status) && (!q.group || t.group === q.group),
        );
        return paginate(rows, q.page, q.size);
      }
      // 注意：令牌列表分页参数是 size 而不是 page_size
      if (q.keyword || q.group || q.status) return http('/api/token/search', { query: { keyword: q.keyword, group: q.group, status: q.status, p: q.page, size: q.size }, signal });
      return http('/api/token/', { query: { p: q.page, size: q.size }, signal });
    },
    async revealToken(id: number): Promise<string> {
      if (isDemo) {
        await wait(lat());
        return demoState().tokenSecrets[id] ?? '';
      }
      const d = await http<{ key: string }>(`/api/token/${id}/key`, { method: 'POST' });
      return d.key.startsWith('sk-') ? d.key : 'sk-' + d.key;
    },
    async createToken(d: TokenDraft): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => {
          const n = Math.max(1, Math.min(100, d.count ?? 1));
          for (let i = 0; i < n; i++) {
            const id = Math.max(0, ...s.tokens.map((t) => t.id)) + 1;
            const secret = newDemoSecret();
            s.tokenSecrets[id] = secret;
            s.tokens.unshift({
              id, name: n > 1 ? `${d.name}-${i + 1}` : d.name, key_masked: secret.slice(0, 7) + '••••' + secret.slice(-4), status: 1,
              remain_quota: d.unlimited_quota ? 0 : d.remain_quota, used_quota: 0, unlimited_quota: d.unlimited_quota,
              expired_time: d.expired_time, created_time: Math.floor(Date.now() / 1000), accessed_time: 0, group: d.group,
              auto_group: d.auto_group, auto_groups: d.auto_groups, model_limits_enabled: d.model_limits_enabled, model_limits: d.model_limits,
              allow_ips: d.allow_ips, allow_user_quota_query: d.allow_user_quota_query, cross_group_retry: d.cross_group_retry,
            });
          }
        });
        return D('演示令牌只存在于本机，不能用于真实调用');
      }
      await http('/api/token/', { method: 'POST', body: { ...d, model_limits: d.model_limits.join(','), auto_groups: d.auto_groups } });
      return { demo: false };
    },
    async updateToken(id: number, d: TokenDraft): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => {
          const t = s.tokens.find((x) => x.id === id);
          if (t) Object.assign(t, { ...d, count: undefined, remain_quota: d.unlimited_quota ? 0 : d.remain_quota });
        });
        return D('修改仅保存在本机演示数据');
      }
      await http('/api/token/', { method: 'PUT', body: { id, ...d, model_limits: d.model_limits.join(',') } });
      return { demo: false };
    },
    async setTokenStatus(ids: number[], status: 1 | 2): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => s.tokens.forEach((t) => ids.includes(t.id) && (t.status === 1 || t.status === 2) && (t.status = status)));
        return D('状态仅在本机演示数据中切换');
      }
      if (ids.length === 1) await http('/api/token/', { method: 'PUT', query: { status_only: true }, body: { id: ids[0], status } });
      else await http('/api/token/batch', { method: 'POST', body: { ids, status } });
      return { demo: false };
    },
    async deleteTokens(ids: number[]): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.tokens = s.tokens.filter((t) => !ids.includes(t.id))));
        return D('仅从本机演示数据删除');
      }
      if (ids.length === 1) await http(`/api/token/${ids[0]}`, { method: 'DELETE' });
      else await http('/api/token/batch', { method: 'DELETE', body: { ids } });
      return { demo: false };
    },
    async groups(signal?: AbortSignal): Promise<{ name: string; ratio: number; desc: string }[]> {
      if (isDemo) return (await wait(80, signal), [
        { name: 'default', ratio: 1, desc: '默认分组' },
        { name: 'vip', ratio: 0.9, desc: '会员分组' },
        { name: 'svip', ratio: 0.8, desc: '高级会员' },
      ]);
      const m = await http<Record<string, { ratio: number; desc: string }>>('/api/user/self/groups', { signal });
      return Object.entries(m ?? {}).map(([name, v]) => ({ name, ratio: v.ratio, desc: v.desc }));
    },
    async models(signal?: AbortSignal): Promise<string[]> {
      if (isDemo) return (await wait(80, signal), ['deepseek-chat', 'deepseek-reasoner', 'gpt-4.1', 'gpt-4.1-mini', 'claude-sonnet-4', 'gemini-2.5-pro', 'qwen-max', 'glm-4.6']);
      return http<string[]>('/api/user/models', { signal });
    },

    /* ---- 日志 ---- */
    async logs(q: LogQuery, signal?: AbortSignal): Promise<PageResult<UsageLog>> {
      if (isDemo) {
        await wait(lat(), signal);
        const me = demoState().user.username;
        const rows = demoState().logs.filter(
          (l) =>
            (q.scope === 'all' || l.username === me) && (q.type === '' || q.type === undefined || q.type === 0 || l.type === q.type) &&
            (!q.model_name || l.model_name.includes(q.model_name)) && (!q.token_name || l.token_name.includes(q.token_name)) &&
            (!q.group || l.group === q.group) && (!q.channel || String(l.channel) === q.channel) &&
            (!q.username || l.username.includes(q.username)) && (!q.request_id || l.request_id === q.request_id.trim() || l.upstream_request_id === q.request_id.trim()) &&
            (!q.start_timestamp || l.created_at >= q.start_timestamp) && (!q.end_timestamp || l.created_at <= q.end_timestamp),
        );
        return paginate(rows, q.page, q.page_size);
      }
      const { scope, ...rest } = q;
      return http(scope === 'all' ? '/api/log/' : '/api/log/self', { query: { ...rest, p: q.page, page: undefined }, signal });
    },
    async drawing(q: TaskQuery, signal?: AbortSignal): Promise<PageResult<DrawingTask>> {
      if (isDemo) {
        await wait(lat(), signal);
        const kw = q.keyword?.trim();
        const rows = demoState().drawing.filter((d) => (!q.status || d.status === q.status) && (!kw || d.mj_id.includes(kw) || d.prompt.includes(kw)) && (!q.start_timestamp || d.submit_time >= q.start_timestamp) && (!q.end_timestamp || d.submit_time <= q.end_timestamp));
        return paginate(rows, q.page, q.page_size);
      }
      return http(q.scope === 'all' ? '/api/mj/' : '/api/mj/self', { query: { p: q.page, page_size: q.page_size, mj_id: q.keyword, start_timestamp: q.start_timestamp, end_timestamp: q.end_timestamp }, signal });
    },
    async tasks(q: TaskQuery, signal?: AbortSignal): Promise<PageResult<AsyncTask>> {
      if (isDemo) {
        await wait(lat(), signal);
        const kw = q.keyword?.trim();
        const rows = demoState().tasks.filter((d) => (!q.status || d.status === q.status) && (!q.platform || d.platform === q.platform) && (!kw || d.task_id.includes(kw)) && (!q.start_timestamp || d.submit_time >= q.start_timestamp) && (!q.end_timestamp || d.submit_time <= q.end_timestamp));
        return paginate(rows, q.page, q.page_size);
      }
      return http(q.scope === 'all' ? '/api/task/' : '/api/task/self', { query: { p: q.page, page_size: q.page_size, task_id: q.keyword, platform: q.platform, start_timestamp: q.start_timestamp, end_timestamp: q.end_timestamp }, signal });
    },
    async refreshTask(id: number): Promise<AsyncTask | null> {
      if (isDemo) {
        await wait(lat());
        let out: AsyncTask | null = null;
        updateDemo((s) => {
          const t = s.tasks.find((x) => x.id === id);
          if (!t) return;
          if (t.status === 'QUEUED') { t.status = 'IN_PROGRESS'; t.progress = '12%'; }
          else if (t.status === 'IN_PROGRESS') {
            const p = Math.min(100, parseInt(t.progress, 10) + 25);
            t.progress = p + '%';
            if (p >= 100) { t.status = 'SUCCESS'; t.finish_time = Math.floor(Date.now() / 1000); }
          }
          out = { ...t };
        });
        return out;
      }
      const page = await http<PageResult<AsyncTask>>('/api/task/self', { query: { id, p: 1, page_size: 1 } });
      return page.items[0] ?? null;
    },
    async taskArtifacts(id: number, signal?: AbortSignal): Promise<NonNullable<AsyncTask['artifacts']>> {
      if (isDemo) return (await wait(lat(), signal), demoState().tasks.find((t) => t.id === id)?.artifacts ?? []);
      return http(`/api/task/${id}/artifacts`, { signal });
    },
    async audit(q: AuditQuery, signal?: AbortSignal): Promise<PageResult<AuditLog>> {
      if (isDemo) {
        await wait(lat(), signal);
        const me = demoState().user.username;
        const rows = demoState().audit.filter(
          (a) => (q.scope === 'all' || a.username === me) && (!q.action || a.action.startsWith(q.action)) && (!q.username || a.username.includes(q.username)) && (!q.result || a.result === q.result) && (!q.start_timestamp || a.created_at >= q.start_timestamp) && (!q.end_timestamp || a.created_at <= q.end_timestamp),
        );
        return paginate(rows, q.page, q.page_size);
      }
      return http(q.scope === 'all' ? '/api/log/audit' : '/api/log/audit/self', { query: { p: q.page, page_size: q.page_size, action: q.action, username: q.scope === 'all' ? q.username : undefined, result: q.result, start_timestamp: q.start_timestamp, end_timestamp: q.end_timestamp }, signal });
    },

    /* ---- 钱包 ---- */
    async topups(page: number, page_size: number, signal?: AbortSignal): Promise<PageResult<TopupRecord>> {
      if (isDemo) return (await wait(lat(), signal), paginate(demoState().topups, page, page_size));
      return http('/api/user/topup/self', { query: { p: page, page_size }, signal });
    },
    async requestPay(amount: number, method: string): Promise<DemoResult | { demo: false; pay_url: string }> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => s.topups.unshift({ id: Date.now(), trade_no: 'DEMO' + demoHex(12).toUpperCase(), amount: amount * 500000, money: amount, payment_method: method, status: 'pending', create_time: Math.floor(Date.now() / 1000), complete_time: 0 }));
        return D('演示模式：未创建真实订单，未跳转支付网关，余额不会增加');
      }
      const d = await http<{ url?: string; pay_link?: string }>(method === 'stripe' ? '/api/user/stripe/pay' : method === 'creem' ? '/api/user/creem/pay' : '/api/user/pay', { method: 'POST', body: { amount, payment_method: method } });
      const url = d.url ?? d.pay_link ?? '';
      if (!url) throw new ApiError('支付网关未返回跳转地址');
      return { demo: false, pay_url: url };
    },
    async amountPreview(amount: number): Promise<number | null> {
      if (isDemo) return null;
      return http<number>('/api/user/amount', { method: 'POST', body: { amount } });
    },
    async redeem(code: string): Promise<{ demo: boolean; quota: number }> {
      if (isDemo) {
        await wait(lat());
        const c = code.trim();
        if (!/^[A-Za-z0-9-]{8,64}$/.test(c)) throw new ApiError('兑换码格式不正确');
        if (demoState().usedRedeemCodes.includes(c)) throw new ApiError('该兑换码已被使用');
        if (!c.toUpperCase().startsWith('DEMO')) throw new ApiError('兑换码无效（演示模式仅识别以 DEMO 开头的示例码）');
        updateDemo((s) => {
          s.usedRedeemCodes.push(c);
          s.user.quota += 2_500_000;
        });
        return { demo: true, quota: 2_500_000 };
      }
      const q = await http<number>('/api/user/topup', { method: 'POST', body: { key: code.trim() } });
      return { demo: false, quota: q };
    },
    async transferAff(quota: number): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        const s = demoState();
        if (quota > s.user.aff_quota) throw new ApiError('可划转邀请奖励不足');
        updateDemo((st) => { st.user.aff_quota -= quota; st.user.quota += quota; });
        return D('划转仅修改本机演示余额');
      }
      await http('/api/user/aff_transfer', { method: 'POST', body: { quota } });
      return { demo: false };
    },
    async plans(signal?: AbortSignal): Promise<{ plans: SubscriptionPlan[]; current: UserSubscription | null }> {
      if (isDemo) return (await wait(lat(), signal), { plans: demoPlans, current: demoState().subscription });
      const [plans, current] = await Promise.all([
        http<SubscriptionPlan[]>('/api/subscription/plans', { signal }),
        http<UserSubscription | null>('/api/user/subscription', { signal }).catch(() => null),
      ]);
      return { plans, current };
    },
    async buyPlan(planId: number, method: string): Promise<DemoResult | { demo: false; pay_url?: string }> {
      if (isDemo) {
        await wait(lat());
        if (method !== 'balance') return D('演示模式：不会跳转第三方支付，也不会开通套餐');
        const plan = demoPlans.find((p) => p.id === planId);
        const s = demoState();
        const cost = (plan?.price ?? 0) * 500000;
        if (cost > s.user.quota) throw new ApiError('余额不足，无法用余额支付该套餐');
        updateDemo((st) => {
          st.user.quota -= cost;
          st.subscription = { plan_id: planId, plan_title: plan?.title ?? '', start_time: Math.floor(Date.now() / 1000), end_time: Math.floor(Date.now() / 1000) + (plan?.duration_days ?? 30) * DEMO_DAY, status: 'active' };
        });
        return D('演示模式：仅本机演示余额被扣减，未产生真实订单');
      }
      const d = await http<{ pay_url?: string }>('/api/user/subscription/purchase', { method: 'POST', body: { plan_id: planId, payment_method: method } });
      return { demo: false, pay_url: d?.pay_url };
    },

    /* ---- 个人 ---- */
    async checkin(signal?: AbortSignal): Promise<CheckinStatus> {
      if (isDemo) return (await wait(lat(), signal), structuredClone(demoState().checkin));
      return http('/api/user/checkin', { signal });
    },
    async doCheckin(): Promise<{ demo: boolean; reward: number }> {
      if (isDemo) {
        await wait(lat());
        if (demoState().checkin.checked_today) throw new ApiError('今天已经签到过了');
        const reward = 50000 + Math.floor(Math.random() * 5) * 10000;
        updateDemo((s) => {
          s.checkin.checked_today = true;
          s.checkin.streak += 1;
          s.checkin.month_days.push(new Date().getDate());
          s.checkin.last_reward = reward;
          s.user.quota += reward;
        });
        return { demo: true, reward };
      }
      const d = await http<{ quota: number }>('/api/user/checkin', { method: 'POST' });
      return { demo: false, reward: d.quota };
    },
    async sendBindEmailCode(email: string): Promise<WriteResult> {
      if (isDemo) return (await wait(lat()), D(`演示模式：未向 ${email} 发送任何邮件。可输入 000000 模拟验证码`));
      await http('/api/verification', { query: { email } });
      return { demo: false };
    },
    async bindEmail(email: string, code: string, proof: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        if (code !== '000000') throw new ApiError('验证码错误（演示码为 000000）');
        updateDemo((s) => (s.user.email = email));
        return D('演示模式：邮箱仅在本机演示数据中变更');
      }
      await http('/api/oauth/email/bind', { method: 'POST', body: { email, code }, proof });
      return { demo: false };
    },

    /* ---- 安全 ---- */
    async proofMethods(scope: string): Promise<ProofMethod[]> {
      if (isDemo) {
        await wait(120);
        const m: ProofMethod[] = ['password'];
        if (demoState().twofa) m.unshift('2fa');
        if (demoState().passkeys.length) m.push('passkey');
        return m;
      }
      const d = await http<ProofMethodsResp>('/api/verify/methods', { query: { scope } });
      return d.methods;
    },
    async verifyProof(scope: string, method: ProofMethod, secret: string): Promise<{ demo: boolean; proof: string }> {
      if (isDemo) {
        await wait(lat());
        if (method === 'password' && secret !== 'demo1234') throw new ApiError('密码错误（演示密码为 demo1234）');
        if (method === '2fa' && !/^\d{6}$/.test(secret)) throw new ApiError('请输入 6 位动态码');
        if (method === 'passkey') throw new ApiError('演示模式无法调用 WebAuthn，请改用其他方式');
        return { demo: true, proof: 'demo-proof-' + demoHex(8) };
      }
      const d = await http<{ proof_token: string }>('/api/verify', { method: 'POST', body: { scope, method, code: secret, password: method === 'password' ? secret : undefined } });
      return { demo: false, proof: d.proof_token };
    },
    async changePassword(original: string, next: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        if (original !== 'demo1234') throw new ApiError('原密码不正确（演示密码为 demo1234）');
        return D('演示模式：密码未真实修改');
      }
      await http('/api/user/self', { method: 'PUT', body: { original_password: original, password: next } });
      return { demo: false };
    },
    async twofaStatus(): Promise<boolean> {
      if (isDemo) return (await wait(120), demoState().twofa);
      const d = await http<{ enabled: boolean }>('/api/user/2fa/status');
      return d.enabled;
    },
    async twofaSetup(): Promise<{ demo: boolean; secret: string; otpauth: string; backup_codes: string[] }> {
      if (isDemo) {
        await wait(lat());
        const secret = demoHex(16).toUpperCase().replace(/[0189]/g, 'K');
        return { demo: true, secret, otpauth: `otpauth://totp/KBQ-DEMO:demo_user?secret=${secret}&issuer=KBQ-DEMO`, backup_codes: Array.from({ length: 8 }, () => demoHex(4) + '-' + demoHex(4)) };
      }
      const d = await http<{ secret: string; qr_code_data: string; backup_codes: string[] }>('/api/user/2fa/setup', { method: 'POST' });
      return { demo: false, secret: d.secret, otpauth: d.qr_code_data, backup_codes: d.backup_codes };
    },
    async twofaEnable(code: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        if (!/^\d{6}$/.test(code)) throw new ApiError('请输入 6 位动态码');
        updateDemo((s) => (s.twofa = true));
        return D('演示模式：未与真实认证器校验，任意 6 位数字即可');
      }
      await http('/api/user/2fa/enable', { method: 'POST', body: { code } });
      return { demo: false };
    },
    async twofaDisable(proof: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.twofa = false));
        return D('演示模式：仅本机状态关闭');
      }
      await http('/api/user/2fa/disable', { method: 'POST', proof });
      return { demo: false };
    },
    async passkeys(): Promise<PasskeyItem[]> {
      if (isDemo) return (await wait(lat()), structuredClone(demoState().passkeys));
      const d = await http<PasskeyItem[] | { items: PasskeyItem[] }>('/api/user/passkey');
      return Array.isArray(d) ? d : d.items;
    },
    async registerPasskey(name: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => s.passkeys.push({ id: 'pk_' + demoHex(10), name, created_at: Math.floor(Date.now() / 1000), last_used_at: 0 }));
        return D('演示模式：未调用 WebAuthn，未生成真实凭据');
      }
      if (typeof window === 'undefined' || !window.PublicKeyCredential) throw new ApiError('当前浏览器不支持 Passkey（WebAuthn）');
      const opts = await http<{ publicKey: PublicKeyCredentialCreationOptionsJSON }>('/api/user/passkey/register/begin', { method: 'POST' });
      const PKC = PublicKeyCredential as unknown as { parseCreationOptionsFromJSON?: (o: PublicKeyCredentialCreationOptionsJSON) => PublicKeyCredentialCreationOptions };
      if (!PKC.parseCreationOptionsFromJSON) throw new ApiError('浏览器缺少 WebAuthn JSON 解析能力，请升级浏览器');
      const cred = (await navigator.credentials.create({ publicKey: PKC.parseCreationOptionsFromJSON(opts.publicKey) })) as PublicKeyCredential | null;
      if (!cred) throw new ApiError('已取消 Passkey 注册');
      await http('/api/user/passkey/register/finish', { method: 'POST', body: { name, credential: (cred as unknown as { toJSON: () => unknown }).toJSON() } });
      return { demo: false };
    },
    async deletePasskey(id: string, proof: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.passkeys = s.passkeys.filter((p) => p.id !== id)));
        return D('演示模式：仅从本机列表移除');
      }
      await http('/api/user/passkey', { method: 'DELETE', query: { id }, proof });
      return { demo: false };
    },
    async unbind(provider: string, proof: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        const field = ({ github: 'github_id', discord: 'discord_id', oidc: 'oidc_id', linuxdo: 'linux_do_id', telegram: 'telegram_id', wechat: 'wechat_id' } as const)[provider as 'github'];
        if (field) updateDemo((s) => ((s.user as unknown as Record<string, string>)[field] = ''));
        return D('演示模式：未通知第三方，也未真实解绑');
      }
      await http(`/api/user/binding/${provider}`, { method: 'DELETE', proof });
      return { demo: false };
    },
    async oauthStart(provider: string): Promise<DemoResult | { demo: false; url: string }> {
      if (isDemo) return (await wait(lat()), D('演示模式：不会跳转到第三方授权页，绑定状态不会改变'));
      const d = await http<{ state: string }>('/api/oauth/state', { method: 'POST', body: { provider, purpose: 'bind' } });
      return { demo: false, url: `/api/oauth/${provider}?state=${encodeURIComponent(d.state)}&bind=1` };
    },
    async sessions(): Promise<LoginSession[]> {
      if (isDemo) return (await wait(lat()), structuredClone(demoState().sessions));
      return http('/api/user/sessions');
    },
    async revokeSession(id: string | 'others'): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.sessions = s.sessions.filter((x) => x.current || (id !== 'others' && x.id !== id))));
        return D('演示模式：其他设备不会真正下线');
      }
      await http(id === 'others' ? '/api/user/sessions/others' : `/api/user/sessions/${id}`, { method: 'DELETE' });
      return { demo: false };
    },
    async accessTokens(): Promise<AccessToken[]> {
      if (isDemo) return (await wait(lat()), structuredClone(demoState().accessTokens));
      return http('/api/user/access_tokens');
    },
    async createAccessToken(name: string, scopes: string[], expires_at: number, proof: string): Promise<{ demo: boolean; token: string }> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => s.accessTokens.unshift({ id: Date.now(), name, scopes, created_at: Math.floor(Date.now() / 1000), expires_at, last_used_at: 0 }));
        return { demo: true, token: 'kbq_at_demo_' + demoHex(32) };
      }
      const d = await http<{ token: string }>('/api/user/access_tokens', { method: 'POST', body: { name, scopes, expires_at }, proof });
      return { demo: false, token: d.token };
    },
    async revokeAccessToken(id: number, proof: string): Promise<WriteResult> {
      if (isDemo) {
        await wait(lat());
        updateDemo((s) => (s.accessTokens = s.accessTokens.filter((t) => t.id !== id)));
        return D('演示模式：仅本机列表移除');
      }
      await http(`/api/user/access_tokens/${id}`, { method: 'DELETE', proof });
      return { demo: false };
    },
    async deleteAccount(proof: string): Promise<WriteResult> {
      if (isDemo) return (await wait(lat()), D('演示模式：账户不会被删除'));
      await http('/api/user/self', { method: 'DELETE', proof });
      return { demo: false };
    },

    /* ---- 聊天 / 调试 ---- */
    async activeKey(): Promise<{ id: number; name: string; key: string } | null> {
      if (isDemo) {
        await wait(lat());
        const t = demoState().tokens.find((x) => x.status === 1);
        return t ? { id: t.id, name: t.name, key: demoState().tokenSecrets[t.id] ?? '' } : null;
      }
      const page = await http<PageResult<ApiToken>>('/api/token/', { query: { p: 1, size: 50 } });
      const t = page.items.find((x) => x.status === 1);
      if (!t) return null;
      const d = await http<{ key: string }>(`/api/token/${t.id}/key`, { method: 'POST' });
      return { id: t.id, name: t.name, key: d.key.startsWith('sk-') ? d.key : 'sk-' + d.key };
    },
  };
}

export type UserApi = ReturnType<typeof createUserApi>;

/** 演示态时间工具（供页面计算默认时间范围） */
export const nowSec = () => Math.floor(Date.now() / 1000);
export { DEMO_NOW };
