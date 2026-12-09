import { useSettings } from '../context';
import { BoolField, Callout, Card, FormActions, Grid, PageHeader, SelectField, TextField } from '../ui';
import { collect, useOptionForm, v } from '../useOptionForm';

/* ------------------------------------------------------------------ */
/* 额度换算：quota 是整数单位，QuotaPerUnit 表示 1 USD 对应多少单位         */
/* ------------------------------------------------------------------ */

function useQuotaFmt() {
  const { options } = useSettings();
  const perUnit = Number(options.QuotaPerUnit) > 0 ? Number(options.QuotaPerUnit) : 500000;
  return (raw: string) => {
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n)) return '—';
    return `≈ $${(n / perUnit).toLocaleString('zh-CN', { maximumFractionDigits: 4 })}（按 ${perUnit.toLocaleString('zh-CN')} 单位 = $1）`;
  };
}

/** 支付合规是否已确认（rc.52：payment_setting.compliance_confirmed 且条款版本为 v1） */
export function useComplianceConfirmed(): boolean {
  const { options } = useSettings();
  return options['payment_setting.compliance_confirmed'] === 'true' && options['payment_setting.compliance_terms_version'] === 'v1';
}

/* =============================== billing/quota =============================== */

export function BillingQuota() {
  const fmt = useQuotaFmt();
  const compliance = useComplianceConfirmed();
  const form = useOptionForm({
    id: 'billing/quota',
    keys: [
      'QuotaForNewUser',
      'quota_setting.trust_quota_usd',
      'quota_setting.pre_consume_multiplier',
      'QuotaForInviter',
      'QuotaForInvitee',
      'quota_setting.enable_free_model_pre_consume',
      'TopUpLink',
    ],
    defaults: {
      QuotaForNewUser: '0',
      QuotaForInviter: '0',
      QuotaForInvitee: '0',
      TopUpLink: '',
      'quota_setting.enable_free_model_pre_consume': 'true',
      'quota_setting.trust_quota_usd': '10',
      'quota_setting.pre_consume_multiplier': '1',
    },
    validate: (x) => {
      const invite = (k: string) =>
        v.int(x[k], { min: 0 }) ?? (!compliance && Number(x[k]) > 0 && x[k] !== form0(k) ? '非零邀请奖励需要先在「支付」页完成合规确认（后端会拒绝）' : null);
      return collect([
        ['QuotaForNewUser', v.int(x.QuotaForNewUser, { min: 0 })],
        ['QuotaForInviter', invite('QuotaForInviter')],
        ['QuotaForInvitee', invite('QuotaForInvitee')],
        ['quota_setting.trust_quota_usd', v.num(x['quota_setting.trust_quota_usd'], { min: 0 })],
        ['quota_setting.pre_consume_multiplier', v.num(x['quota_setting.pre_consume_multiplier'], { gt: 0 })],
        ['TopUpLink', v.url(x.TopUpLink, { allowEmpty: true })],
      ]);
    },
    normalize: (x) => ({ ...x, TopUpLink: x.TopUpLink.trim() }),
  });
  // 已保存的非零值不重复拦截（只拦截新改成非零的情况）
  function form0(k: string) {
    return form.initial[k];
  }

  return (
    <div className="kbq-s-page">
      <PageHeader title="额度" desc="新用户初始额度、邀请奖励与预扣策略。额度为整数单位，下方同时显示折合美元。" />
      {!compliance ? (
        <Callout tone="danger" title="未完成支付合规确认">
          非零的邀请奖励需要超级管理员先在「计费 → 支付」页确认合规条款。
        </Callout>
      ) : null}

      <Card title="发放">
        <Grid>
          <TextField form={form} k="QuotaForNewUser" label="新用户初始额度" type="number" inputMode="numeric" hint={fmt(form.get('QuotaForNewUser'))} />
          <TextField form={form} k="QuotaForInviter" label="邀请人奖励" type="number" inputMode="numeric" hint={fmt(form.get('QuotaForInviter'))} />
          <TextField form={form} k="QuotaForInvitee" label="被邀请人奖励" type="number" inputMode="numeric" hint={fmt(form.get('QuotaForInvitee'))} />
          <TextField form={form} k="TopUpLink" label="充值链接" type="url" placeholder="https://example.com/topup" hint="外部购买额度的地址；留空不显示" />
        </Grid>
      </Card>

      <Card title="预扣" desc="请求开始时预留额度，结束后按实际用量结算">
        <Grid>
          <TextField
            form={form}
            k="quota_setting.trust_quota_usd"
            label="免预扣阈值（USD）"
            type="number"
            suffix="USD"
            hint="钱包余额与受限令牌余额都高于该值时跳过预扣；0 = 总是预扣。订阅与异步任务始终预留。"
          />
          <TextField
            form={form}
            k="quota_setting.pre_consume_multiplier"
            label="输入预扣倍数"
            type="number"
            suffix="×"
            hint="按估算输入成本 × 该倍数预留（不估算输出）。默认 1，可填 0.5、1.5 等正数。"
          />
        </Grid>
        <BoolField form={form} k="quota_setting.enable_free_model_pre_consume" label="免费模型也预扣" desc="开启后，价格为 0 的模型同样先预扣再结算" />
      </Card>

      <FormActions form={form} />
    </div>
  );
}

/* =============================== billing/currency =============================== */

const DISPLAY_TYPES = [
  { value: 'USD', label: '美元（USD）' },
  { value: 'CNY', label: '人民币（CNY）' },
  { value: 'CUSTOM', label: '自定义货币' },
  { value: 'TOKENS', label: '仅显示额度（Tokens）' },
];

export function BillingCurrency() {
  const form = useOptionForm({
    id: 'billing/currency',
    keys: [
      'QuotaPerUnit',
      'general_setting.quota_display_type',
      'USDExchangeRate',
      'general_setting.custom_currency_symbol',
      'general_setting.custom_currency_exchange_rate',
      'DisplayInCurrencyEnabled',
      'DisplayTokenStatEnabled',
    ],
    defaults: {
      QuotaPerUnit: '500000',
      USDExchangeRate: '7',
      'general_setting.quota_display_type': 'USD',
      'general_setting.custom_currency_symbol': '¤',
      'general_setting.custom_currency_exchange_rate': '1',
      DisplayInCurrencyEnabled: 'true',
      DisplayTokenStatEnabled: 'true',
    },
    validate: (x) => {
      const type = x['general_setting.quota_display_type'];
      const custom = type === 'CUSTOM';
      return collect([
        ['QuotaPerUnit', v.num(x.QuotaPerUnit, { gt: 0 })],
        ['USDExchangeRate', type === 'TOKENS' ? null : v.num(x.USDExchangeRate, { min: 0.0001 })],
        ['general_setting.quota_display_type', ['USD', 'CNY', 'CUSTOM', 'TOKENS'].includes(type) ? null : '无效的显示模式'],
        [
          'general_setting.custom_currency_symbol',
          custom && !x['general_setting.custom_currency_symbol'].trim()
            ? '自定义货币需要填写符号'
            : [...x['general_setting.custom_currency_symbol']].length > 8
              ? '不超过 8 个字符'
              : null,
        ],
        ['general_setting.custom_currency_exchange_rate', custom ? v.num(x['general_setting.custom_currency_exchange_rate'], { min: 0.0001 }) : null],
      ]);
    },
  });

  const type = form.get('general_setting.quota_display_type');
  const perUnit = Number(form.get('QuotaPerUnit')) || 0;
  const sample = 1_000_000;
  const usd = perUnit > 0 ? sample / perUnit : NaN;
  const preview = (() => {
    if (!Number.isFinite(usd)) return '—';
    if (type === 'TOKENS' || !form.bool('DisplayInCurrencyEnabled')) return `${sample.toLocaleString('zh-CN')} 额度`;
    if (type === 'CNY') return `¥${(usd * Number(form.get('USDExchangeRate') || 0)).toFixed(2)}`;
    if (type === 'CUSTOM') return `${form.get('general_setting.custom_currency_symbol')}${(usd * Number(form.get('general_setting.custom_currency_exchange_rate') || 0)).toFixed(2)}`;
    return `$${usd.toFixed(2)}`;
  })();

  return (
    <div className="kbq-s-page">
      <PageHeader title="货币与显示" desc="额度换算单位与全站金额显示方式，影响定价页、钱包、日志等所有金额展示。" />
      {form.changedKeys.includes('QuotaPerUnit') ? (
        <Callout tone="warning" title="修改了额度单位">
          QuotaPerUnit 改变后，已存在的余额与历史日志会按新比例折算显示，但存储的额度整数不变。请确认这是你想要的效果。
        </Callout>
      ) : null}
      <Card title="换算">
        <Grid>
          <TextField form={form} k="QuotaPerUnit" label="每 1 美元对应的额度" type="number" hint="默认 500000" />
          <SelectField form={form} k="general_setting.quota_display_type" label="显示模式" hint="用户看到的金额单位" options={DISPLAY_TYPES} />
          {type !== 'TOKENS' ? (
            <TextField form={form} k="USDExchangeRate" label={type === 'CNY' ? '人民币 / 美元汇率' : '美元汇率'} type="number" hint="1 USD 兑换的人民币，用于 CNY 显示与充值换算" />
          ) : null}
        </Grid>
        {type === 'CUSTOM' ? (
          <Grid>
            <TextField form={form} k="general_setting.custom_currency_symbol" label="自定义货币符号" placeholder="例如 HK$" maxLength={8} hint="显示在金额前" />
            <TextField form={form} k="general_setting.custom_currency_exchange_rate" label="每 1 美元对应的单位数" type="number" placeholder="例如 8" />
          </Grid>
        ) : null}
      </Card>
      <Card title="显示">
        <BoolField
          form={form}
          k="DisplayInCurrencyEnabled"
          label="以货币显示"
          desc={type === 'TOKENS' ? '当前为仅显示额度模式，此项不生效' : '以货币而非额度数值显示价格与余额'}
          disabled={type === 'TOKENS'}
        />
        <BoolField form={form} k="DisplayTokenStatEnabled" label="显示 Token 统计" desc="在界面中展示 Token 用量统计" />
        <div className="kbq-s-preview" aria-live="polite">
          <p className="kbq-s-preview__label">预览</p>
          <p>
            {sample.toLocaleString('zh-CN')} 额度将显示为 <strong className="kbq-s-mono">{preview}</strong>
          </p>
        </div>
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== billing/checkin =============================== */

export function BillingCheckin() {
  const fmt = useQuotaFmt();
  const { options } = useSettings();
  const form = useOptionForm({
    id: 'billing/checkin',
    keys: ['checkin_setting.enabled', 'checkin_setting.min_quota', 'checkin_setting.max_quota'],
    defaults: { 'checkin_setting.enabled': 'false', 'checkin_setting.min_quota': '1000', 'checkin_setting.max_quota': '10000' },
    validate: (x) => {
      const min = v.int(x['checkin_setting.min_quota'], { min: 0 });
      const max = v.int(x['checkin_setting.max_quota'], { min: 0 });
      return collect([
        ['checkin_setting.min_quota', min],
        [
          'checkin_setting.max_quota',
          max ?? (!min && Number(x['checkin_setting.max_quota']) < Number(x['checkin_setting.min_quota']) ? '最大奖励不能小于最小奖励' : null),
        ],
      ]);
    },
  });
  const on = form.bool('checkin_setting.enabled');
  const turnstile = options.TurnstileCheckEnabled === 'true';

  return (
    <div className="kbq-s-page">
      <PageHeader title="签到" desc="每日签到奖励。用户在个人页签到，奖励在最小与最大额度之间随机发放。" />
      <Card title="签到奖励">
        <BoolField form={form} k="checkin_setting.enabled" label="启用每日签到" desc="关闭后个人页不显示签到卡片" />
        <Grid>
          <TextField form={form} k="checkin_setting.min_quota" label="最小奖励额度" type="number" inputMode="numeric" disabled={!on} hint={fmt(form.get('checkin_setting.min_quota'))} />
          <TextField form={form} k="checkin_setting.max_quota" label="最大奖励额度" type="number" inputMode="numeric" disabled={!on} hint={fmt(form.get('checkin_setting.max_quota'))} />
        </Grid>
        <Callout tone="info">
          人机验证：{turnstile ? '已启用 Turnstile；签到接口是否要求验证由后端决定。' : '未启用 Turnstile。如需防刷，可在「登录与认证 → 人机验证」开启。'}
        </Callout>
      </Card>
      <FormActions form={form} />
    </div>
  );
}
