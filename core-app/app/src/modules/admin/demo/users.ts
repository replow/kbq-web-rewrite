/** 演示实现：用户 / 兑换码 / 订阅 / 用户分析（零网络；校验规则对齐 rc.52 后端） */
import type { AdminApi } from '../api';
import type { AdminUser, PlanDraft, Redemption, SubscriptionPlan, SubscriptionResetResult, UserSubscription } from '../types';
import { BINDING_FIELDS } from '../types';
import { demoPermissionCatalog, type DemoOAuthBinding, maskCode, seedOAuthBindings, seedPlans, seedRedemptions, seedUserSubs, seedUsers } from './seedUsers';
import { collection, fail, hit, kw, nextId, nowSec, paginate, rng, run } from './store';

// v2：字段与原版对齐后换新键，避免读到旧结构的本地数据
export const users = collection<AdminUser>('users.v2', seedUsers);
export const redemptions = collection<Redemption>('redemptions', seedRedemptions);
export const plans = collection<SubscriptionPlan>('plans.v2', seedPlans);
export const userSubs = collection<UserSubscription>('user_subscriptions.v2', seedUserSubs);
export const oauthBindings = collection<DemoOAuthBinding>('user_oauth_bindings.v1', seedOAuthBindings);

type UserApi = Pick<AdminApi,
  'userAnalytics' | 'listUsers' | 'saveUser' | 'manageUser' | 'clearUserBinding' | 'adjustQuota' |
  'getUser' | 'permissionCatalog' | 'userOAuthBindings' | 'unbindUserOAuth' | 'deleteUserSubscription' | 'resetUserSubscriptions' |
  'listRedemptions' | 'createRedemptions' | 'updateRedemption' | 'setRedemptionStatus' | 'deleteRedemptions' | 'deleteInvalidRedemptions' |
  'listPlans' | 'savePlan' | 'togglePlan' | 'deletePlan' | 'resetPlanSubscriptions' | 'listUserSubscriptions' | 'userSubscriptions' |
  'cancelUserSubscription' | 'grantSubscription'>;

const DAY = 86400;
const ROLE_NAMES: Record<number, string> = { 1: '普通用户', 10: '管理员', 100: '超级管理员' };

function mustUser(list: AdminUser[], id: number) {
  const u = list.find((x) => x.id === id);
  if (!u) fail(`用户 #${id} 不存在`);
  if (u.status === -1) fail(`用户 #${id} 已被删除`);
  return u;
}

function randomHex(n: number) {
  const bytes = new Uint8Array(Math.ceil(n / 2));
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);
}

/** 订阅到期自动置为 expired（读取时计算，不改库） */
const liveStatus = (s: UserSubscription, now: number): UserSubscription =>
  s.status === 'active' && s.end_time < now ? { ...s, status: 'expired' } : s;

/** 套餐时长（秒） */
function planSeconds(p: SubscriptionPlan) {
  switch (p.duration_unit) {
    case 'year': return 365 * DAY * p.duration_value;
    case 'month': return 30 * DAY * p.duration_value;
    case 'day': return DAY * p.duration_value;
    case 'hour': return 3600 * p.duration_value;
    default: return Math.max(0, p.custom_seconds);
  }
}

/** 补充 username / plan_title（原版接口不返回，演示数据顺带给出） */
function decorate(list: UserSubscription[]) {
  const now = nowSec();
  const us = users.all(), ps = plans.all();
  return list.map((s) => ({
    ...liveStatus(s, now),
    username: us.find((u) => u.id === s.user_id)?.username ?? `#${s.user_id}`,
    plan_title: ps.find((p) => p.id === s.plan_id)?.title ?? `#${s.plan_id}`,
  }));
}

function validatePlan(p: PlanDraft) {
  if (!p.title.trim()) fail('套餐标题不能为空');
  if (!Number.isFinite(p.price_amount) || p.price_amount < 0) fail('价格不能为负数');
  if (p.price_amount > 9999) fail('价格不能超过 9999');
  if (!['year', 'month', 'day', 'hour', 'custom'].includes(p.duration_unit)) fail('无效的有效期单位');
  if (p.duration_unit === 'custom' ? !(p.custom_seconds > 0) : !(Number.isInteger(p.duration_value) && p.duration_value >= 1)) fail('有效期必须大于 0');
  if (!Number.isInteger(p.total_amount) || p.total_amount < 0) fail('套餐额度不能为负数');
  if (!Number.isInteger(p.max_purchase_per_user) || p.max_purchase_per_user < 0) fail('限购数量不能为负数');
  if (!['never', 'daily', 'weekly', 'monthly', 'custom'].includes(p.quota_reset_period)) fail('无效的重置周期');
  if (p.quota_reset_period === 'custom' && !(p.quota_reset_custom_seconds > 0)) fail('自定义重置周期必须大于 0 秒');
}

export const userApi: UserApi = {
  /* ---------- 用户分析 ---------- */
  userAnalytics: (q) => run(() => {
    // 与 rc.52 GetQuotaDataGroupByUser 同形：按 username + created_at 桶聚合（演示以天为桶，最多 90 天）
    const end = Math.floor(q.end_timestamp), start = Math.max(Math.floor(q.start_timestamp), end - 90 * DAY);
    if (!(end > 0) || !(start > 0) || end < start) return [];
    const r = rng(Math.floor(start / DAY) * 131 + Math.floor(end / DAY));
    const active = users.all().filter((u) => u.status === 1);
    const out: { username: string; created_at: number; count: number; quota: number; token_used: number; cache_read_tokens: number; cache_creation_tokens: number }[] = [];
    for (let t = start - (start % 3600); t <= end; t += DAY) {
      for (const u of active) {
        if (r() < 0.45) continue;
        const count = 1 + Math.floor(r() * Math.max(2, u.request_count / 400));
        const quota = Math.round(count * (800 + r() * 4200));
        const token_used = Math.round(quota * (1.6 + r() * 1.2));
        out.push({ username: u.username, created_at: t, count, quota, token_used, cache_read_tokens: Math.round(token_used * r() * 0.3), cache_creation_tokens: Math.round(token_used * r() * 0.05) });
      }
    }
    return out;
  }),

  /* ---------- 用户 ---------- */
  listUsers: (q) => run(() => {
    const k = kw(q.keyword);
    const list = users.all().filter((u) =>
      hit(k, u.id, u.username, u.display_name, u.email, u.remark, u.aff_code) &&
      (!q.role || q.role === 'all' || String(u.role) === q.role) &&
      (!q.group || q.group === 'all' || u.group === q.group) &&
      (!q.status || q.status === 'all' || String(u.status) === q.status)).sort((a, b) => b.id - a.id);
    return paginate(list, q.page, q.pageSize);
  }),

  saveUser: (d) => run(() => {
    const username = d.username.trim();
    if (!username) fail('用户名不能为空');
    if (username.length > 20) fail('用户名不能超过 20 个字符');
    if (d.display_name.length > 20) fail('显示名称不能超过 20 个字符');
    if (!d.id && !d.password) fail('新建用户必须设置密码');
    if (d.password && (d.password.length < 8 || d.password.length > 128)) fail('密码长度需为 8–128 个字符');
    if (d.remark.length > 255) fail('备注不能超过 255 个字符');
    // 密码只写：演示仓库不保存密码
    users.mutate((list) => {
      if (d.id) {
        const u = mustUser(list, d.id);
        // 对齐原版：编辑不改用户名、角色与额度
        Object.assign(u, { display_name: d.display_name.trim() || u.username, group: d.group.trim() || u.group, remark: d.remark });
        if (d.admin_permissions && u.role >= 10) u.admin_permissions = d.admin_permissions;
        return;
      }
      if (![1, 10].includes(d.role)) fail(d.role === 100 ? '不能创建超级管理员' : '无效的角色');
      if (list.some((u) => u.username.toLowerCase() === username.toLowerCase())) fail('用户名已被占用');
      list.push({
        id: nextId(list), username, display_name: d.display_name.trim() || username, email: '', role: d.role, status: 1,
        group: 'default', quota: 0, used_quota: 0, request_count: 0,
        aff_code: randomHex(4).toUpperCase() + String(list.length).padStart(3, '0'), inviter_id: 0, remark: '',
        has_2fa: false, passkey_count: 0, created_time: nowSec(), last_login_time: 0,
        ...(d.role >= 10 && d.admin_permissions ? { admin_permissions: d.admin_permissions } : {}),
      });
    });
  }),

  manageUser: (id, action) => run(() => {
    users.mutate((list) => {
      const u = mustUser(list, id);
      if (u.role === 100) fail('无法对超级管理员执行此操作');
      switch (action) {
        case 'enable': if (u.status === 1) fail('该用户已是正常状态'); u.status = 1; break;
        case 'disable': if (u.status === 2) fail('该用户已被封禁'); u.status = 2; break;
        case 'promote': if (u.role >= 10) fail('该用户已是管理员，无法继续提升'); u.role = 10; break;
        case 'demote': if (u.role <= 1) fail('该用户已是普通用户'); u.role = 1; break;
        // 原版为软删除（DeletedAt），列表中以「已删除」状态保留
        case 'delete': u.status = -1; break;
        case 'reset_2fa': if (!u.has_2fa) fail('该用户未启用两步验证'); u.has_2fa = false; break;
        case 'reset_passkey': if (!u.passkey_count) fail('该用户未注册 Passkey'); u.passkey_count = 0; break;
        default: fail('未知操作');
      }
    });
  }),

  clearUserBinding: (id, type) => run(() => {
    const f = BINDING_FIELDS.find((x) => x.type === type);
    if (!f) fail('未知的绑定类型');
    users.mutate((list) => {
      const u = mustUser(list, id);
      if (!u[f.field]) fail(`该用户未绑定 ${f.label}`);
      u[f.field] = '';
    });
  }),

  adjustQuota: (id, mode, value) => run(() => {
    if (!Number.isFinite(value) || !Number.isInteger(value)) fail('额度必须是整数');
    if (mode !== 'override' && value <= 0) fail('调整额度必须大于 0');
    users.mutate((list) => {
      const u = mustUser(list, id);
      const next = mode === 'add' ? u.quota + value : mode === 'subtract' ? u.quota - value : value;
      if (next > 1e15) fail('额度超出上限');
      u.quota = next;
    });
  }),

  getUser: (id) => run(() => {
    const u = users.all().find((x) => x.id === id);
    if (!u) fail(`用户 #${id} 不存在`);
    if (u.role < 10) return { ...u, admin_permissions: undefined };
    // 原版后端对管理员返回完整矩阵：未单独设置的格子取 admin 角色基线
    const cat = demoPermissionCatalog();
    const base = cat.roles.find((r) => r.key === (u.role === 100 ? 'root' : 'admin'))?.grants ?? {};
    const full = Object.fromEntries(cat.resources.map((r) => [r.resource, Object.fromEntries(r.actions.map((a) =>
      [a.action, u.role === 100 ? true : u.admin_permissions?.[r.resource]?.[a.action] ?? base[r.resource]?.[a.action] ?? false]))]));
    return { ...u, admin_permissions: full };
  }),

  permissionCatalog: () => run(() => demoPermissionCatalog()),

  userOAuthBindings: (id) => run(() => {
    mustUser(users.all(), id);
    return oauthBindings.all().filter((b) => b.user_id === id).map(({ id: _id, user_id: _uid, ...b }) => b);
  }),

  unbindUserOAuth: (id, providerId) => run(() => {
    mustUser(users.all(), id);
    oauthBindings.mutate((list) => {
      const i = list.findIndex((b) => b.user_id === id && b.provider_id === providerId);
      if (i < 0) fail('该用户未绑定此 OAuth 提供方');
      list.splice(i, 1);
    });
  }),

  deleteUserSubscription: (id) => run(() => {
    userSubs.mutate((list) => {
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) fail('订阅记录不存在');
      list.splice(i, 1);
    });
  }),

  resetUserSubscriptions: (userId, planId, advanceResetTime) => run((): SubscriptionResetResult => {
    mustUser(users.all(), userId);
    if (!plans.all().some((p) => p.id === planId)) fail('套餐不存在或已被删除');
    const now = nowSec();
    return userSubs.mutate((list) => {
      const matched = list.filter((s) => s.user_id === userId && s.plan_id === planId && liveStatus(s, now).status === 'active');
      let reset = 0;
      matched.forEach((s) => { if (s.amount_used > 0) reset++; s.amount_used = 0; if (advanceResetTime) s.next_reset_time = now; });
      return { plan_id: planId, matched_count: matched.length, reset_count: reset, user_count: matched.length ? 1 : 0, advance_reset_time: advanceResetTime };
    });
  }),

  /* ---------- 兑换码 ---------- */
  listRedemptions: (q) => run(() => {
    const k = kw(q.keyword);
    const now = nowSec();
    const list = redemptions.all().filter((r) => {
      const expired = r.status === 1 && r.expired_time !== 0 && r.expired_time < now;
      const st = !q.status || q.status === 'all' ? true : q.status === 'expired' ? expired : String(r.status) === q.status;
      return hit(k, r.id, r.name) && st;
    }).sort((a, b) => b.id - a.id);
    return paginate(list, q.page, q.pageSize);
  }),

  createRedemptions: (d) => run(() => {
    const name = d.name.trim();
    if (!name) fail('名称不能为空');
    if ([...name].length > 20) fail('名称不能超过 20 个字符');
    if (!Number.isInteger(d.quota) || d.quota <= 0) fail('额度必须是正整数');
    if (!Number.isInteger(d.count) || d.count < 1 || d.count > 100) fail('生成数量需为 1–100');
    if (d.expired_time !== 0 && d.expired_time <= nowSec()) fail('过期时间不能早于当前时间');
    // 演示码统一以 DEMO 开头，仅在本次返回完整值，仓库只保存掩码
    const codes = Array.from({ length: d.count }, () => `DEMO${randomHex(28)}`);
    redemptions.mutate((list) => {
      let id = nextId(list);
      const now = nowSec();
      codes.forEach((c) => list.push({
        id: id++, name, key_masked: maskCode(c), status: 1, quota: d.quota, created_time: now,
        redeemed_time: 0, used_user_id: 0, expired_time: d.expired_time,
      }));
    });
    return codes;
  }),

  updateRedemption: (d) => run(() => {
    const name = d.name.trim();
    if (!name) fail('名称不能为空');
    if ([...name].length > 20) fail('名称不能超过 20 个字符');
    if (!Number.isInteger(d.quota) || d.quota <= 0) fail('额度必须是正整数');
    if (d.expired_time !== 0 && d.expired_time <= nowSec()) fail('过期时间不能早于当前时间');
    redemptions.mutate((list) => {
      const r = list.find((x) => x.id === d.id);
      if (!r) fail('兑换码不存在或已被删除');
      if (r.status === 3) fail('已使用的兑换码不能编辑');
      Object.assign(r, { name, quota: d.quota, expired_time: d.expired_time });
    });
  }),

  setRedemptionStatus: (ids, enabled) => run(() => {
    if (!ids.length) fail('请先选择兑换码');
    redemptions.mutate((list) => {
      const targets = ids.map((id) => {
        const r = list.find((x) => x.id === id);
        if (!r) fail(`兑换码 #${id} 不存在`);
        if (r.status === 3) fail(`兑换码 #${id} 已被使用，不能${enabled ? '启用' : '禁用'}`);
        return r;
      });
      targets.forEach((r) => { r.status = enabled ? 1 : 2; });
    });
  }),

  deleteRedemptions: (ids) => run(() => {
    if (!ids.length) fail('请先选择兑换码');
    return redemptions.mutate((list) => {
      const before = list.length;
      for (let i = list.length - 1; i >= 0; i--) if (ids.includes(list[i].id)) list.splice(i, 1);
      return before - list.length;
    });
  }),

  deleteInvalidRedemptions: () => run(() => {
    const now = nowSec();
    return redemptions.mutate((list) => {
      const before = list.length;
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r.status !== 1 || (r.expired_time !== 0 && r.expired_time < now)) list.splice(i, 1);
      }
      return before - list.length;
    });
  }),

  /* ---------- 订阅 ---------- */
  listPlans: () => run(() => {
    const now = nowSec();
    const subs = userSubs.all().map((s) => liveStatus(s, now));
    // 原版排序：sort_order desc, id desc
    return plans.all()
      .map((p) => ({ ...p, subscriber_count: subs.filter((s) => s.plan_id === p.id && s.status === 'active').length }))
      .sort((a, b) => b.sort_order - a.sort_order || b.id - a.id);
  }),

  savePlan: (d) => run(() => {
    validatePlan(d);
    const plan: PlanDraft = { ...d, title: d.title.trim(), currency: 'USD', upgrade_group: d.upgrade_group.trim(), downgrade_group: d.downgrade_group.trim() };
    plans.mutate((list) => {
      if (d.id) {
        const cur = list.find((x) => x.id === d.id);
        if (!cur) fail('套餐不存在或已被删除');
        Object.assign(cur, { ...plan, id: cur.id });
        return;
      }
      list.push({ ...plan, id: nextId(list), subscriber_count: 0, created_time: nowSec() });
    });
  }),

  togglePlan: (id, enabled) => run(() => {
    plans.mutate((list) => {
      const p = list.find((x) => x.id === id);
      if (!p) fail('套餐不存在或已被删除');
      p.enabled = enabled;
    });
  }),

  // 原版后端无删除套餐接口：仅演示保留
  deletePlan: (id) => run(() => {
    const now = nowSec();
    const active = userSubs.all().filter((s) => s.plan_id === id && liveStatus(s, now).status === 'active').length;
    if (active) fail(`该套餐仍有 ${active} 个有效订阅，请先下架或等待到期`);
    plans.mutate((list) => {
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) fail('套餐不存在或已被删除');
      list.splice(i, 1);
    });
  }),

  resetPlanSubscriptions: (id, advanceResetTime) => run((): SubscriptionResetResult => {
    if (!plans.all().some((p) => p.id === id)) fail('套餐不存在或已被删除');
    const now = nowSec();
    return userSubs.mutate((list) => {
      const matched = list.filter((s) => s.plan_id === id && liveStatus(s, now).status === 'active');
      let reset = 0;
      matched.forEach((s) => { if (s.amount_used > 0) reset++; s.amount_used = 0; if (advanceResetTime) s.next_reset_time = now; });
      return { plan_id: id, matched_count: matched.length, reset_count: reset, user_count: new Set(matched.map((s) => s.user_id)).size, advance_reset_time: advanceResetTime };
    });
  }),

  listUserSubscriptions: (q) => run(() => {
    const k = kw(q.keyword);
    const list = decorate(userSubs.all()).filter((s) =>
      hit(k, s.id, s.user_id, s.username, s.plan_title) &&
      (!q.plan_id || q.plan_id === 'all' || String(s.plan_id) === q.plan_id) &&
      (!q.status || q.status === 'all' || s.status === q.status)).sort((a, b) => b.id - a.id);
    return paginate(list, q.page, q.pageSize);
  }),

  userSubscriptions: (userId) => run(() => {
    if (!users.all().some((u) => u.id === userId)) fail(`用户 #${userId} 不存在`);
    return decorate(userSubs.all().filter((s) => s.user_id === userId)).sort((a, b) => b.id - a.id);
  }),

  cancelUserSubscription: (id) => run(() => {
    const now = nowSec();
    const sub = userSubs.mutate((list) => {
      const s = list.find((x) => x.id === id);
      if (!s) fail('订阅记录不存在');
      if (liveStatus(s, now).status !== 'active') fail('只有生效中的订阅可以作废');
      s.status = 'cancelled';
      s.end_time = now;
      return s;
    });
    const g = plans.all().find((p) => p.id === sub.plan_id)?.downgrade_group;
    if (!g) return null;
    users.mutate((list) => { const u = list.find((x) => x.id === sub.user_id); if (u) u.group = g; });
    return `用户分组已调整为 ${g}`;
  }),

  grantSubscription: (d) => run(() => {
    const u = users.all().find((x) => x.id === d.user_id);
    if (!u || u.status === -1) fail(`用户 #${d.user_id} 不存在`);
    if (u.status !== 1) fail('该用户已被封禁，不能发放订阅');
    const p = plans.all().find((x) => x.id === d.plan_id);
    if (!p) fail('套餐不存在');
    const now = nowSec();
    userSubs.mutate((list) => {
      if (p.max_purchase_per_user > 0 && list.filter((s) => s.user_id === u.id && s.plan_id === p.id).length >= p.max_purchase_per_user) {
        fail(`用户 ${u.username} 已达到该套餐每人限购 ${p.max_purchase_per_user} 次`);
      }
      list.push({
        id: nextId(list), user_id: u.id, plan_id: p.id, status: 'active', amount_used: 0, amount_total: p.total_amount,
        start_time: now, end_time: now + planSeconds(p), source: 'admin',
      });
    });
    if (!p.upgrade_group || p.upgrade_group === u.group) return null;
    users.mutate((list) => { const x = list.find((y) => y.id === u.id); if (x) x.group = p.upgrade_group; });
    return `用户分组已调整为 ${p.upgrade_group}`;
  }),
};

export { ROLE_NAMES };
