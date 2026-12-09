/** 用户 / 兑换码 / 订阅 种子数据（演示）。兑换码明文不入库，只保存掩码。 */
import type { AdminPermissionMatrix, AdminUser, BindingType, CustomOAuthBinding, PermissionCatalog, Redemption, SubscriptionPlan, UserSubscription } from '../types';
import { BINDING_FIELDS } from '../types';
import { nowSec, QUOTA_PER_UNIT, rng } from './store';

const U = QUOTA_PER_UNIT;
const DAY = 86400;

type R = [username: string, display: string, email: string, role: number, status: AdminUser['status'], group: string, usd: number, usedUsd: number, remark: string, fa: boolean, passkeys: number, bind: [BindingType, string][]];
const USERS: R[] = [
  ['root', '站长', 'admin@kbq.example', 100, 1, 'default', 1000, 132.4, '超级管理员', true, 2, [['github', 'kbq-root']]],
  ['ops_lin', '林运营', 'lin.ops@kbq.example', 10, 1, 'internal', 200, 18.2, '运营管理员', true, 1, [['github', 'linops']]],
  ['ops_zhao', '赵客服', 'zhao.cs@kbq.example', 10, 1, 'internal', 50, 2.1, '客服，仅处理工单', false, 0, []],
  ['chenyu', '陈宇', 'chenyu@mail.example', 1, 1, 'vip', 86.5, 413.5, '', true, 0, [['github', 'chenyu-dev']]],
  ['wang.xiaoming', '王小明', 'wxm@mail.example', 1, 1, 'default', 12.3, 7.7, '', false, 0, []],
  ['li_ming', '李明', 'liming@corp.example', 1, 1, 'enterprise', 2400, 9600, '企业客户·星河科技', true, 1, [['oidc', 'liming@corp.example']]],
  ['zhangwei', '张伟', 'zhangwei@mail.example', 1, 1, 'default', 0.42, 49.58, '额度即将用尽', false, 0, [['wechat', 'wx_zw***']]],
  ['sunlei', '孙磊', 'sunlei@mail.example', 1, 2, 'default', 30, 1.2, '批量注册，已封禁', false, 0, []],
  ['zhou.lab', '周实验室', 'lab@university.example', 1, 1, 'svip', 520, 1680, '高校科研合作', true, 0, [['github', 'zhou-lab']]],
  ['wu_design', '吴设计', 'wu@studio.example', 1, 1, 'vip', 45, 155, '图像生成为主', false, 1, []],
  ['zheng.h', '郑浩', 'zhengh@mail.example', 1, 1, 'default', 5, 0, '新注册', false, 0, []],
  ['feng.q', '冯琪', 'fengqi@mail.example', 1, 1, 'default', 18.6, 31.4, '', false, 0, [['telegram', '@fengqi']]],
  ['xu_dev', '徐开发', 'xu@dev.example', 1, 1, 'vip', 140, 360, '', true, 2, [['github', 'xudev']]],
  ['heyan', '何妍', 'heyan@mail.example', 1, 1, 'default', 22, 8, '', false, 0, []],
  ['huang.k', '黄凯', 'huangk@corp.example', 1, 1, 'enterprise', 980, 3020, '企业客户·云帆数据', true, 0, [['oidc', 'huangk@corp.example']]],
  ['qian_bot', '钱机器人', 'bot@qian.example', 1, 2, 'default', 0, 77, '滥用接口，已封禁', false, 0, []],
  ['yang.s', '杨帅', 'yangs@mail.example', 1, 1, 'default', 9.9, 0.1, '', false, 0, [['discord', 'yangs#2231']]],
  ['tang_writer', '唐写作', 'tang@media.example', 1, 1, 'vip', 66, 134, '内容创作', false, 0, []],
  ['han.t', '韩涛', 'hant@mail.example', 1, 1, 'default', 3.5, 16.5, '', false, 0, []],
  ['cao.m', '曹敏', 'caom@mail.example', 1, 1, 'svip', 310, 890, '', true, 1, [['github', 'caomin']]],
  ['deng_ai', '邓智能', 'deng@startup.example', 1, 1, 'vip', 75, 25, '初创团队', false, 0, [['linuxdo', 'deng_ai']]],
  ['xie.y', '谢瑶', 'xiey@mail.example', 1, 1, 'default', 0, 20, '额度已用尽', false, 0, []],
  ['luo.p', '罗鹏', 'luop@mail.example', 1, 1, 'default', 40, 10, '', false, 0, []],
  ['song.j', '宋佳', 'songj@corp.example', 1, 1, 'enterprise', 1500, 500, '企业客户·青禾教育', true, 0, []],
  ['ma_test', '马测试', 'qa@kbq.example', 1, 1, 'internal', 100, 64, '内部 QA 账号', false, 0, []],
  ['ye.l', '叶蕾', 'yel@mail.example', 1, 1, 'default', 15, 5, '', false, 0, [['wechat', 'wx_yl***']]],
  ['pan_old', '潘旧号', '', 1, -1, 'default', 0, 3.3, '用户申请注销，已删除', false, 0, []],
  ['jiang.n', '蒋宁', 'jiangn@mail.example', 1, 1, 'vip', 58, 42, '', false, 0, []],
];

export function seedUsers(): AdminUser[] {
  const r = rng(7331);
  const now = nowSec();
  return USERS.map(([username, display_name, email, role, status, group, usd, usedUsd, remark, has_2fa, passkey_count, bind], i) => {
    const used = Math.round(usedUsd * U);
    const binds: Partial<AdminUser> = {};
    bind.forEach(([type, account]) => {
      const f = BINDING_FIELDS.find((x) => x.type === type);
      if (f && f.field !== 'email') binds[f.field] = account;
    });
    return {
      id: i + 1, username, display_name, email, role, status, group,
      quota: Math.round(usd * U), used_quota: used,
      request_count: Math.round(used / (U * 0.004) * (0.6 + r() * 0.8)),
      aff_code: (username.replace(/[^a-z]/gi, '').slice(0, 3) + Math.floor(1000 + r() * 9000)).toUpperCase(),
      inviter_id: i > 4 && i % 4 === 0 ? 4 : i > 6 && i % 7 === 0 ? 13 : 0,
      remark, has_2fa, passkey_count,
      ...binds,
      created_time: now - Math.floor((400 - i * 13) * DAY + r() * DAY),
      last_login_time: status === -1 ? now - 210 * DAY : now - Math.floor(r() * 20 * DAY),
    };
  });
}

/** 掩码：只保留前 4 / 后 4 位 */
export const maskCode = (code: string) => `${code.slice(0, 4)}${'•'.repeat(8)}${code.slice(-4)}`;

const BATCHES: [string, number, number][] = [
  ['新用户体验券', 2, 10], ['双十二活动', 10, 8], ['企业试用', 100, 5], ['社区抽奖', 5, 6], ['客服补偿', 3, 4],
];

export function seedRedemptions(): Redemption[] {
  const r = rng(99);
  const now = nowSec();
  const out: Redemption[] = [];
  let id = 1;
  BATCHES.forEach(([name, usd, n], bi) => {
    for (let k = 0; k < n; k++) {
      const hex = Array.from({ length: 32 }, () => Math.floor(r() * 16).toString(16)).join('');
      const roll = r();
      const status: Redemption['status'] = roll < 0.45 ? 1 : roll < 0.62 ? 2 : 3;
      const created = now - (60 - bi * 11) * DAY - k * 600;
      const expired = bi === 1 ? now + 20 * DAY : bi === 3 ? now - 3 * DAY : 0;
      out.push({
        id: id++, name, key_masked: maskCode(hex), status, quota: usd * U, created_time: created,
        redeemed_time: status === 3 ? created + Math.floor(r() * 10 * DAY) : 0,
        used_user_id: status === 3 ? 4 + Math.floor(r() * 24) : 0,
        expired_time: expired,
      });
    }
  });
  return out;
}

export function seedPlans(): SubscriptionPlan[] {
  const now = nowSec();
  const p = (id: number, title: string, subtitle: string, price: number, unit: SubscriptionPlan['duration_unit'],
    value: number, usd: number, reset: SubscriptionPlan['quota_reset_period'], enabled: boolean, allowBalance: boolean,
    extra: Partial<SubscriptionPlan> = {}): SubscriptionPlan => ({
    id, title, subtitle, price_amount: price, currency: 'USD', duration_unit: unit, duration_value: value, custom_seconds: 0,
    total_amount: usd * U, quota_reset_period: reset, quota_reset_custom_seconds: 0, enabled, sort_order: 10 - id,
    allow_balance_pay: allowBalance, allow_wallet_overflow: true, max_purchase_per_user: 0, upgrade_group: '', downgrade_group: '',
    stripe_price_id: id === 2 || id === 3 ? `price_demo_${id}xxxx` : '', creem_product_id: id === 3 ? 'prod_demo_creem3' : '',
    waffo_pancake_product_id: '', subscriber_count: 0, created_time: now - (120 - id * 10) * DAY, ...extra,
  });
  return [
    p(1, '轻量月卡', '适合个人尝鲜，每日重置', 4.9, 'month', 1, 10, 'daily', true, true),
    p(2, '专业月卡', '开发者常用，每周重置', 14.9, 'month', 1, 50, 'weekly', true, true, { upgrade_group: 'vip', downgrade_group: 'default' }),
    p(3, '团队年卡', '团队共享大额度，按月重置', 399, 'year', 1, 1500, 'monthly', true, false, { upgrade_group: 'svip', downgrade_group: 'default', max_purchase_per_user: 1, allow_wallet_overflow: false }),
    p(4, '周末加油包', '已下架，仅老用户续期', 1.5, 'day', 7, 5, 'never', false, true, { max_purchase_per_user: 4 }),
  ];
}

export function seedUserSubs(): UserSubscription[] {
  const r = rng(4242);
  const now = nowSec();
  const users = seedUsers();
  const plans = seedPlans();
  const pick: [userIdx: number, plan: number, status: UserSubscription['status'], src: UserSubscription['source']][] = [
    [3, 2, 'active', 'stripe'], [4, 1, 'active', 'balance'], [5, 3, 'active', 'admin'], [8, 3, 'active', 'creem'],
    [9, 2, 'active', 'balance'], [11, 1, 'expired', 'balance'], [12, 2, 'active', 'stripe'], [13, 1, 'cancelled', 'balance'],
    [14, 3, 'active', 'admin'], [17, 2, 'expired', 'stripe'], [19, 2, 'active', 'stripe'], [20, 1, 'active', 'balance'],
    [23, 3, 'active', 'admin'], [25, 4, 'expired', 'balance'], [27, 1, 'active', 'balance'], [6, 1, 'cancelled', 'balance'],
    [18, 4, 'active', 'balance'],
  ];
  return pick.map(([ui, pid, status, source], i) => {
    const u = users[ui];
    const plan = plans[pid - 1];
    const len = plan.duration_unit === 'year' ? 365 * DAY : plan.duration_unit === 'month' ? 30 * DAY : plan.duration_value * DAY;
    const start = status === 'active' ? now - Math.floor(r() * len * 0.8) : now - len - Math.floor(r() * 40 * DAY);
    return {
      id: i + 1, user_id: u.id, username: u.username, plan_id: plan.id, plan_title: plan.title, status,
      amount_used: Math.floor(plan.total_amount * (0.1 + r() * 0.85)), amount_total: plan.total_amount,
      start_time: start, end_time: status === 'cancelled' ? start + Math.floor(len * 0.3) : start + len, source,
    };
  });
}

/**
 * 权限目录：与 rc.52 service/authz/resources_{audit,channel,task_plugin}.go 及 role.go 一致
 * （label_key / description_key 为原版英文键，页面映射为中文）。admin 基线：channel.read/operate/write。
 */
export function demoPermissionCatalog(): PermissionCatalog {
  const resources: PermissionCatalog['resources'] = [
    { resource: 'audit', label_key: 'Audit Logs', actions: [
      { action: 'read', label_key: "View other accounts' audit logs", description_key: 'View audit records from user and admin roles. Root records are always excluded.' },
    ] },
    { resource: 'channel', label_key: 'Channel Management', actions: [
      { action: 'read', label_key: 'Read channels', description_key: 'View channel lists and details without secrets.' },
      { action: 'operate', label_key: 'Operate channels', description_key: 'Test channels, refresh balances, and enable/disable individual, batch, or tagged channels.' },
      { action: 'write', label_key: 'Edit channel routing', description_key: 'Edit non-sensitive settings such as models, groups, and routing rules.' },
      { action: 'sensitive_write', label_key: 'Edit sensitive channel settings', description_key: 'Create channels or edit keys, base URLs, and overrides.' },
      { action: 'secret_view', label_key: 'View channel secrets', description_key: 'Reserved for viewing complete channel keys after secure verification.' },
    ] },
    { resource: 'task_plugin', label_key: 'Task Plugin', actions: [
      { action: 'bind', label_key: 'Bind task plugins', description_key: 'List registered task plugins and bind them when creating or editing task plugin channels.' },
    ] },
  ];
  const grants = (all: boolean): AdminPermissionMatrix => Object.fromEntries(resources.map((r) => [r.resource,
    Object.fromEntries(r.actions.map((a) => [a.action, all || (r.resource === 'channel' && ['read', 'operate', 'write'].includes(a.action))]))]));
  return {
    resources,
    roles: [
      { key: 'root', name: 'Root', built_in: true, superuser: true, grants: grants(true) },
      { key: 'admin', name: 'Admin', built_in: true, superuser: false, grants: grants(false) },
    ],
  };
}

/** 自定义 OAuth 提供方（演示，对应 /api/status custom_oauth_providers）与用户绑定 */
export const DEMO_CUSTOM_OAUTH_PROVIDERS = [
  { id: 1, name: '飞书', slug: 'feishu', icon: '' },
  { id: 2, name: '企业 SSO', slug: 'corp-sso', icon: '' },
];
export interface DemoOAuthBinding extends CustomOAuthBinding { id: number; user_id: number }
export function seedOAuthBindings(): DemoOAuthBinding[] {
  const b = (id: number, user_id: number, pid: number, puid: string): DemoOAuthBinding => {
    const p = DEMO_CUSTOM_OAUTH_PROVIDERS.find((x) => x.id === pid);
    return { id, user_id, provider_id: pid, provider_name: p?.name ?? `#${pid}`, provider_slug: p?.slug ?? '', provider_icon: '', provider_user_id: puid };
  };
  // 第 3 条：提供方已被删除/停用，仍显示为「已停用」绑定（原版 user-binding-dialog 行为）
  return [b(1, 6, 2, 'liming@xinghe'), b(2, 15, 2, 'huangk@yunfan'), b(3, 4, 1, 'ou_7f3a…c21'), { ...b(4, 13, 9, 'old-idp-301'), provider_name: '旧版 IdP' }];
}
