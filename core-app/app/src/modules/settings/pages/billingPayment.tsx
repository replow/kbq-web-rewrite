import { useId, useState } from 'react';
import { useSettings } from '../context';
import {
  Badge,
  BoolField,
  Callout,
  Card,
  ConfirmDialog,
  CopyField,
  Empty,
  Field,
  FormActions,
  Grid,
  JsonField,
  Modal,
  MoveBtns,
  PageHeader,
  SecretField,
  SelectField,
  TableWrap,
  TextArea,
  TextField,
  ViewToggle,
  moveItem,
} from '../ui';
import { collect, parseJson, useOptionForm, v, type OptionForm } from '../useOptionForm';
import { useComplianceConfirmed } from './billing';
import { PancakeTab } from './payment-pancake';
import type { SecretState } from '../types';

/* ------------------------------------------------------------------ */
/* 键与校验（以 rc.52 integrations/payment-settings-section.tsx 为准）     */
/* ------------------------------------------------------------------ */

const PLAIN_KEYS = [
  'PayAddress',
  'EpayId',
  'payment_setting.epay_sign_type',
  'payment_setting.epay_platform_public_key',
  'Price',
  'MinTopUp',
  'CustomCallbackAddress',
  'PayMethods',
  'payment_setting.amount_options',
  'payment_setting.amount_discount',
  'StripePriceId',
  'StripeUnitPrice',
  'StripeMinTopUp',
  'StripePromotionCodesEnabled',
  'CreemTestMode',
  'CreemProducts',
  'WaffoEnabled',
  'WaffoSandbox',
  'WaffoMerchantId',
  'WaffoCurrency',
  'WaffoUnitPrice',
  'WaffoMinTopUp',
  'WaffoNotifyUrl',
  'WaffoReturnUrl',
  'WaffoPublicCert',
  'WaffoSandboxPublicCert',
  'WaffoPayMethods',
];

const SECRETS = [
  'EpayKey',
  'payment_setting.epay_merchant_private_key',
  'StripeApiSecret',
  'StripeWebhookSecret',
  'CreemApiKey',
  'CreemWebhookSecret',
  'WaffoApiKey',
  'WaffoPrivateKey',
  'WaffoSandboxApiKey',
  'WaffoSandboxPrivateKey',
];

const DEFAULTS: Record<string, string> = {
  'payment_setting.epay_sign_type': 'MD5',
  Price: '7.3',
  MinTopUp: '1',
  StripeUnitPrice: '8',
  StripeMinTopUp: '1',
  StripePromotionCodesEnabled: 'false',
  CreemTestMode: 'false',
  CreemProducts: '[]',
  WaffoEnabled: 'false',
  WaffoSandbox: 'false',
  WaffoCurrency: 'USD',
  WaffoUnitPrice: '1',
  WaffoMinTopUp: '1',
  WaffoPayMethods: '[]',
};

function isOriginOnly(s: string): boolean {
  const t = s.trim();
  if (!t) return true;
  try {
    const u = new URL(t);
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.pathname === '' || u.pathname === '/') && !u.search && !u.hash;
  } catch {
    return false;
  }
}

interface PayMethod {
  name: string;
  type: string;
  icon?: string;
  color?: string;
  min_topup?: string;
}
interface CreemProduct {
  name: string;
  productId: string;
  price: number;
  quota: number;
  currency: 'USD' | 'EUR';
}
interface WaffoMethod {
  name: string;
  icon: string;
  payMethodType: string;
  payMethodName: string;
}

const PAY_TYPES = [
  { value: 'alipay', label: '支付宝（Epay: alipay）', name: '支付宝' },
  { value: 'wxpay', label: '微信支付（Epay: wxpay）', name: '微信支付' },
  { value: 'stripe', label: 'Stripe（stripe）', name: 'Stripe' },
  { value: 'waffo_pancake', label: 'Waffo Pancake（waffo_pancake）', name: 'Waffo Pancake' },
];

function validatePayment(x: Record<string, string>) {
  const arrOf = (raw: string, check: (o: unknown) => string | null) => {
    const e = v.json(raw, 'array');
    if (e || !raw.trim()) return e;
    for (const [i, it] of (JSON.parse(raw) as unknown[]).entries()) {
      const m = check(it);
      if (m) return `第 ${i + 1} 项：${m}`;
    }
    return null;
  };
  const obj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);
  return collect([
    ['PayAddress', x.PayAddress.trim() && !/^https?:\/\//.test(x.PayAddress.trim()) ? '请输入以 http:// 或 https:// 开头的支付地址' : null],
    ['Price', v.num(x.Price, { min: 0 })],
    ['MinTopUp', v.num(x.MinTopUp, { min: 0 })],
    ['CustomCallbackAddress', isOriginOnly(x.CustomCallbackAddress) ? null : '只填写站点来源，例如 https://api.example.com，不要包含路径'],
    ['PayMethods', arrOf(x.PayMethods, (o) => (!obj(o) ? '必须是对象' : !String(o.name ?? '').trim() ? '缺少 name' : !String(o.type ?? '').trim() ? '缺少 type' : null))],
    ['payment_setting.amount_options', arrOf(x['payment_setting.amount_options'], (n) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? null : '必须是正整数'))],
    [
      'payment_setting.amount_discount',
      (() => {
        const e = v.json(x['payment_setting.amount_discount'], 'object');
        if (e || !x['payment_setting.amount_discount'].trim()) return e;
        for (const [k, r] of Object.entries(JSON.parse(x['payment_setting.amount_discount']) as Record<string, unknown>)) {
          if (!/^\d+$/.test(k) || Number(k) <= 0) return `金额「${k}」必须是正整数`;
          if (typeof r !== 'number' || r <= 0 || r > 1) return `金额 ${k} 的折扣率必须在 (0, 1] 之间`;
        }
        return null;
      })(),
    ],
    ['StripeUnitPrice', v.num(x.StripeUnitPrice, { min: 0 })],
    ['StripeMinTopUp', v.num(x.StripeMinTopUp, { min: 0 })],
    [
      'CreemProducts',
      arrOf(x.CreemProducts, (o) =>
        !obj(o)
          ? '必须是对象'
          : !String(o.name ?? '').trim() || !String(o.productId ?? '').trim()
            ? '缺少名称或产品 ID'
            : !(Number(o.price) >= 0.01)
              ? '价格必须大于 0'
              : !(Number(o.quota) >= 1)
                ? '额度至少为 1'
                : !['USD', 'EUR'].includes(String(o.currency))
                  ? '币种只能是 USD 或 EUR'
                  : null,
      ),
    ],
    ['WaffoUnitPrice', v.num(x.WaffoUnitPrice, { min: 0 })],
    ['WaffoMinTopUp', v.num(x.WaffoMinTopUp, { min: 1 })],
    ['WaffoNotifyUrl', v.url(x.WaffoNotifyUrl, { allowEmpty: true })],
    ['WaffoReturnUrl', v.url(x.WaffoReturnUrl, { allowEmpty: true })],
    ['WaffoPayMethods', arrOf(x.WaffoPayMethods, (o) => (!obj(o) ? '必须是对象' : !String(o.name ?? '').trim() ? '缺少显示名称' : null))],
  ]);
}

const COMPLIANCE_STATEMENTS = [
  '你已合法取得所接入模型 API、账号、密钥与额度的授权。',
  '你承诺仅在上游服务商、模型服务商或相关权利人授予的合法授权范围内使用上游 API、账号、密钥、额度与服务能力，不进行未经授权的转售、倒卖、分发或其他不合规的商业化行为。',
  '若你在中国大陆向公众提供生成式人工智能服务，你将履行备案、安全评估、内容安全、投诉处理、生成内容标识、日志留存与个人信息保护等法定义务。',
  '你承诺不利用本系统实施、协助实施或间接实施违反适用法律法规、监管要求、平台规则、公共利益或第三方合法权益的行为。',
  '你理解并独立承担因部署、运营与收费行为产生的法律责任。',
  '你理解本合规提示仅作风险提示，不构成法律意见、合规审查结论或对你使用本系统合法性的保证；你应结合实际业务场景咨询专业法律或合规顾问。',
];
const COMPLIANCE_TYPE = '我已阅读并理解上述合规提示';

type Tab = 'general' | 'stripe' | 'creem' | 'waffo' | 'pancake';

/* =============================== billing/payment =============================== */

export function BillingPayment() {
  const { options, secrets, adapter, toast, mode, reload } = useSettings();
  const compliance = useComplianceConfirmed();
  const [tab, setTab] = useState<Tab>('general');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const server = (options.ServerAddress ?? '').trim().replace(/\/+$/, '');

  const form = useOptionForm({
    id: 'billing/payment',
    keys: PLAIN_KEYS,
    secretKeys: SECRETS,
    defaults: DEFAULTS,
    validate: (x) => validatePayment(x),
    normalize: (x) => ({
      ...x,
      PayAddress: x.PayAddress.trim().replace(/\/+$/, ''),
      CustomCallbackAddress: x.CustomCallbackAddress.trim().replace(/\/+$/, ''),
      WaffoNotifyUrl: x.WaffoNotifyUrl.trim(),
      WaffoReturnUrl: x.WaffoReturnUrl.trim(),
    }),
  });

  // 生产模式下未确认合规 → 锁定（与原版一致）；演示模式只提示，便于验收
  const locked = !compliance && mode === 'live';

  const confirmCompliance = async () => {
    setConfirming(true);
    try {
      const r = await adapter.submitPaymentCompliance();
      toast(`合规确认成功（条款版本 ${r.terms_version || 'v1'}）`, 'success');
      setConfirmOpen(false);
      await reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : '合规确认失败', 'error');
    } finally {
      setConfirming(false);
    }
  };

  const status = gatewayStatus(form, secrets);
  const confirmedAt = Number(options['payment_setting.compliance_confirmed_at'] || 0);

  return (
    <div className="kbq-s-page">
      <PageHeader title="支付" desc="充值网关与金额选项。这里只保存配置；真实收款由后端与网关完成，本页不会发起任何支付。" />

      {mode === 'demo' ? (
        <Callout tone="warning" title="演示模式：没有可用的支付通道">
          保存只写入本浏览器，不会连接易支付、Stripe、Creem 或 Waffo，也不会生成任何可用的支付链接。下方的“配置完整”只表示字段已填写，不代表网关可用。
        </Callout>
      ) : null}

      {compliance ? (
        <Callout tone="success" title="已确认合规条款">
          确认时间：{confirmedAt ? new Date(confirmedAt * 1000).toLocaleString('zh-CN') : '—'}，确认人 ID：{options['payment_setting.compliance_confirmed_by'] || '—'}
        </Callout>
      ) : (
        <Card title="需要确认合规条款" tone="danger" desc="确认前，支付、兑换码、订阅套餐与邀请奖励功能保持锁定">
          <ul className="kbq-s-list">
            {COMPLIANCE_STATEMENTS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => setConfirmOpen(true)}>
              确认合规条款
            </button>
            {mode === 'demo' ? <span className="kbq-s-muted kbq-s-small">演示模式不会向后端提交确认，将明确返回失败。</span> : null}
          </div>
        </Card>
      )}

      <Card title="网关配置概况" desc="仅根据已填写字段判断；真实可用性需要在生产环境用小额订单验证">
        <div className="kbq-s-statusgrid">
          {status.map((s) => (
            <div key={s.name} className="kbq-s-statusgrid__item">
              <span>{s.name}</span>
              {s.state === 'off' ? <Badge>未启用</Badge> : s.state === 'partial' ? <Badge tone="warn">配置不完整</Badge> : <Badge tone="accent">配置完整</Badge>}
            </div>
          ))}
        </div>
      </Card>

      <div className="kbq-s-tabs" role="tablist" aria-label="支付网关">
        {(
          [
            ['general', '易支付与通用'],
            ['stripe', 'Stripe'],
            ['creem', 'Creem'],
            ['waffo', 'Waffo'],
            ['pancake', 'Waffo Pancake'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`kbq-s-tab${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      <fieldset className="kbq-s-fieldset" disabled={locked} aria-describedby={locked ? 'kbq-s-pay-locked' : undefined}>
        {locked ? (
          <p id="kbq-s-pay-locked" className="kbq-s-muted">
            已锁定：请先完成上方的合规确认。
          </p>
        ) : null}
        {tab === 'general' ? <GeneralTab form={form} secrets={secrets} server={server} /> : null}
        {tab === 'stripe' ? <StripeTab form={form} secrets={secrets} server={server} /> : null}
        {tab === 'creem' ? <CreemTab form={form} secrets={secrets} server={server} /> : null}
        {tab === 'waffo' ? <WaffoTab form={form} secrets={secrets} /> : null}
        {tab === 'pancake' ? <PancakeTab /> : null}
      </fieldset>

      <FormActions form={form} />

      <ConfirmDialog
        open={confirmOpen}
        title="确认合规条款"
        busy={confirming}
        confirmLabel="确认并承担责任"
        requireText={COMPLIANCE_TYPE}
        body={
          <div className="kbq-s-stack">
            <ol className="kbq-s-list">
              {COMPLIANCE_STATEMENTS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p>确认即表示：我已阅读并理解上述合规提示，知悉相关法律风险，并确认由我承担因部署、运营与收费行为产生的法律责任。</p>
          </div>
        }
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void confirmCompliance()}
      />
    </div>
  );
}

function gatewayStatus(form: OptionForm, secrets: Record<string, SecretState>) {
  const has = (k: string) => (secrets[k] ?? 'unknown') !== 'empty' || (form.secretDraft[k] ?? '').trim() !== '';
  const methods = parseJson<PayMethod[]>(form.get('PayMethods'), []);
  const epayOn = methods.some((m) => m.type === 'alipay' || m.type === 'wxpay');
  const epayOk = form.get('PayAddress').trim() && form.get('EpayId').trim() && (form.get('payment_setting.epay_sign_type') === 'RSA' ? has('payment_setting.epay_merchant_private_key') : has('EpayKey'));
  const stripeOn = has('StripeApiSecret') || form.get('StripePriceId').trim() !== '';
  const stripeOk = has('StripeApiSecret') && has('StripeWebhookSecret') && form.get('StripePriceId').trim();
  const creem = parseJson<CreemProduct[]>(form.get('CreemProducts'), []);
  const creemOn = creem.length > 0;
  const creemOk = has('CreemApiKey') && has('CreemWebhookSecret') && creem.length > 0;
  const waffoOn = form.bool('WaffoEnabled');
  const sandbox = form.bool('WaffoSandbox');
  const waffoOk = form.get('WaffoMerchantId').trim() && (sandbox ? has('WaffoSandboxApiKey') && has('WaffoSandboxPrivateKey') : has('WaffoApiKey') && has('WaffoPrivateKey'));
  const st = (on: boolean, ok: unknown) => (!on ? 'off' : ok ? 'ok' : 'partial') as 'off' | 'ok' | 'partial';
  return [
    { name: '易支付', state: st(epayOn, epayOk) },
    { name: 'Stripe', state: st(stripeOn, stripeOk) },
    { name: 'Creem', state: st(creemOn, creemOk) },
    { name: 'Waffo', state: st(waffoOn, waffoOk) },
  ];
}

/* ------------------------------ 通用 / 易支付 ------------------------------ */

function GeneralTab({ form, secrets, server }: { form: OptionForm; secrets: Record<string, SecretState>; server: string }) {
  const rsa = form.get('payment_setting.epay_sign_type') === 'RSA';
  const cb = (form.get('CustomCallbackAddress').trim().replace(/\/+$/, '') || server || '<服务器地址>') + '/api/user/epay/notify';
  return (
    <>
      <Card title="易支付">
        <Grid>
          <TextField form={form} k="PayAddress" label="支付地址" type="url" placeholder="https://pay.example.com" hint="易支付网关地址" />
          <TextField form={form} k="EpayId" label="商户 ID" autoComplete="off" />
          <SelectField
            form={form}
            k="payment_setting.epay_sign_type"
            label="签名方式"
            options={[
              { value: 'MD5', label: 'MD5' },
              { value: 'RSA', label: 'RSA' },
            ]}
          />
          {rsa ? null : <SecretField form={form} k="EpayKey" label="商户密钥" state={secrets.EpayKey} />}
        </Grid>
        {rsa ? (
          <>
            <SecretField form={form} k="payment_setting.epay_merchant_private_key" label="商户私钥" state={secrets['payment_setting.epay_merchant_private_key']} hint="RSA 签名使用；只写，不回显" />
            <TextArea form={form} k="payment_setting.epay_platform_public_key" label="平台公钥" rows={4} mono hint="用于验证网关回调签名（公开值）" />
          </>
        ) : null}
        <TextField
          form={form}
          k="CustomCallbackAddress"
          label="回调来源（可选）"
          type="url"
          wide
          placeholder="https://api.example.com"
          hint="只填站点来源，不含路径；留空使用服务器地址"
        />
        <CopyField label="回调地址（自动生成）" value={cb} />
      </Card>

      <Card title="充值通用">
        <Grid>
          <TextField form={form} k="Price" label="充值价格（每美元额度的售价）" type="number" hint="1 美元额度对应的人民币售价，例如 7.3" />
          <TextField form={form} k="MinTopUp" label="最低充值" type="number" suffix="USD" />
        </Grid>
      </Card>

      <PayMethodsCard form={form} />
      <AmountOptionsCard form={form} />
      <AmountDiscountCard form={form} />
    </>
  );
}

function PayMethodsCard({ form }: { form: OptionForm }) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [edit, setEdit] = useState<{ i: number; m: PayMethod } | null>(null);
  const broken = v.json(form.get('PayMethods'), 'array') !== null;
  const list = parseJson<PayMethod[]>(form.get('PayMethods'), []);
  const write = (l: PayMethod[]) => form.set('PayMethods', JSON.stringify(l, null, 2));
  return (
    <Card title="支付方式" desc="充值页展示的支付方式按钮" aside={<ViewToggle value={view} onChange={setView} />}>
      {view === 'json' ? (
        <JsonField form={form} k="PayMethods" label="PayMethods" rows={8} hint="[{ name, type, icon?, color?, min_topup? }]" />
      ) : broken ? (
        <Callout tone="danger">JSON 无法解析，请切换到 JSON 视图修复。{form.errors.PayMethods ?? ''}</Callout>
      ) : (
        <>
          {list.length === 0 ? (
            <Empty title="尚未配置支付方式" desc="未配置时充值页不显示在线支付入口。" />
          ) : (
            <TableWrap label="支付方式列表">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">名称</th>
                    <th scope="col">类型</th>
                    <th scope="col">最低充值</th>
                    <th scope="col" className="kbq-s-table__act">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((m, i) => (
                    <tr key={`${m.type}-${i}`}>
                      <td data-label="名称">
                        {m.color ? <span className="kbq-s-swatch" style={{ background: m.color }} aria-hidden="true" /> : null}
                        {m.name}
                      </td>
                      <td data-label="类型" className="kbq-s-mono">{m.type}</td>
                      <td data-label="最低充值">{m.min_topup || '—'}</td>
                      <td className="kbq-s-table__act">
                        <span className="kbq-s-rowbtns">
                          <MoveBtns index={i} length={list.length} label={m.name} onMove={(a, b) => write(moveItem(list, a, b))} />
                          <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => setEdit({ i, m: { ...m } })}>
                            编辑
                          </button>
                          <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" onClick={() => write(list.filter((_, j) => j !== i))}>
                            删除
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <button type="button" className="kbq-s-btn" onClick={() => setEdit({ i: -1, m: { name: '', type: '' } })}>
            添加支付方式
          </button>
        </>
      )}
      {edit ? (
        <PayMethodDialog
          initial={edit.m}
          isNew={edit.i < 0}
          onClose={() => setEdit(null)}
          onSave={(m) => {
            write(edit.i < 0 ? [...list, m] : list.map((x, j) => (j === edit.i ? m : x)));
            setEdit(null);
          }}
        />
      ) : null}
    </Card>
  );
}

function PayMethodDialog({ initial, isNew, onClose, onSave }: { initial: PayMethod; isNew: boolean; onClose: () => void; onSave: (m: PayMethod) => void }) {
  const [m, setM] = useState<PayMethod>(initial);
  const [err, setErr] = useState<Record<string, string>>({});
  const ids = { name: useId(), type: useId(), icon: useId(), min: useId(), color: useId() };
  const submit = () => {
    const e: Record<string, string> = {};
    if (!m.name.trim()) e.name = '名称必填';
    if (!m.type.trim()) e.type = '类型标识必填';
    if (m.min_topup && v.num(m.min_topup, { min: 0 })) e.min = '必须是不小于 0 的数字';
    setErr(e);
    if (Object.keys(e).length) return;
    const out: PayMethod = { name: m.name.trim(), type: m.type.trim() };
    if (m.icon?.trim()) out.icon = m.icon.trim();
    if (m.color?.trim()) out.color = m.color.trim();
    if (m.min_topup?.trim()) out.min_topup = m.min_topup.trim();
    onSave(out);
  };
  return (
    <Modal
      open
      title={isNew ? '添加支付方式' : '编辑支付方式'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="kbq-s-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={submit}>
            确定
          </button>
        </>
      }
    >
      <div className="kbq-s-stack">
        <Field label="类型标识" htmlFor={ids.type} error={err.type} hint="易支付使用 alipay / wxpay；也可填写自定义类型">
          <input
            id={ids.type}
            className="kbq-s-input kbq-s-mono"
            list={`${ids.type}-l`}
            value={m.type}
            onChange={(e) => {
              const t = e.target.value;
              const prev = PAY_TYPES.find((p) => p.value === m.type);
              const next = PAY_TYPES.find((p) => p.value === t);
              setM((x) => ({ ...x, type: t, name: next && (!x.name || x.name === prev?.name) ? next.name : x.name }));
            }}
          />
          <datalist id={`${ids.type}-l`}>
            {PAY_TYPES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </datalist>
        </Field>
        <Field label="显示名称" htmlFor={ids.name} error={err.name}>
          <input id={ids.name} className="kbq-s-input" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} />
        </Field>
        <Grid>
          <Field label="图标名（可选）" htmlFor={ids.icon} hint="图标组件名，无效时不显示图标">
            <input id={ids.icon} className="kbq-s-input kbq-s-mono" value={m.icon ?? ''} onChange={(e) => setM({ ...m, icon: e.target.value })} />
          </Field>
          <Field label="颜色（可选）" htmlFor={ids.color}>
            <input id={ids.color} className="kbq-s-input kbq-s-mono" placeholder="#1677ff" value={m.color ?? ''} onChange={(e) => setM({ ...m, color: e.target.value })} />
          </Field>
          <Field label="该方式最低充值（可选）" htmlFor={ids.min} error={err.min}>
            <input id={ids.min} className="kbq-s-input" inputMode="decimal" value={m.min_topup ?? ''} onChange={(e) => setM({ ...m, min_topup: e.target.value })} />
          </Field>
        </Grid>
      </div>
    </Modal>
  );
}

function AmountOptionsCard({ form }: { form: OptionForm }) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [draft, setDraft] = useState('');
  const id = useId();
  const k = 'payment_setting.amount_options';
  const broken = v.json(form.get(k), 'array') !== null;
  const list = parseJson<number[]>(form.get(k), []).filter((n) => typeof n === 'number');
  const write = (l: number[]) => form.set(k, JSON.stringify(l));
  const add = () => {
    const n = Number(draft);
    if (!Number.isInteger(n) || n <= 0) return;
    if (!list.includes(n)) write([...list, n].sort((a, b) => a - b));
    setDraft('');
  };
  return (
    <Card title="充值金额选项" desc="充值页的快捷金额按钮" aside={<ViewToggle value={view} onChange={setView} />}>
      {view === 'json' || broken ? (
        <JsonField form={form} k={k} label="金额数组" rows={4} example="[10, 20, 50, 100]" hint="正整数数组；留空使用默认" />
      ) : (
        <>
          {list.length ? (
            <ul className="kbq-s-chips" aria-label="金额选项">
              {list.map((n) => (
                <li key={n} className="kbq-s-chip">
                  {n}
                  <button type="button" className="kbq-s-chip__x" aria-label={`移除 ${n}`} onClick={() => write(list.filter((x) => x !== n))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="kbq-s-muted">未设置：使用默认金额选项。</p>
          )}
          <div className="kbq-s-inlineform">
            <label htmlFor={id} className="kbq-s-sr">
              新金额
            </label>
            <input
              id={id}
              className="kbq-s-input"
              inputMode="numeric"
              placeholder="输入正整数金额"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <button type="button" className="kbq-s-btn" onClick={add} disabled={!/^\d+$/.test(draft) || Number(draft) <= 0}>
              添加
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

function AmountDiscountCard({ form }: { form: OptionForm }) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [amt, setAmt] = useState('');
  const [rate, setRate] = useState('');
  const k = 'payment_setting.amount_discount';
  const ids = { a: useId(), r: useId() };
  const broken = v.json(form.get(k), 'object') !== null;
  const map = parseJson<Record<string, number>>(form.get(k), {});
  const rows = Object.entries(map).sort((a, b) => Number(a[0]) - Number(b[0]));
  const write = (m: Record<string, number>) => form.set(k, JSON.stringify(m));
  const okAmt = /^\d+$/.test(amt) && Number(amt) > 0;
  const okRate = Number(rate) > 0 && Number(rate) <= 1;
  return (
    <Card title="充值折扣" desc="单次充值达到某金额时按折扣率计价" aside={<ViewToggle value={view} onChange={setView} />}>
      {view === 'json' || broken ? (
        <JsonField form={form} k={k} label="金额 → 折扣率" rows={5} example={'{ "100": 0.95, "500": 0.9 }'} hint="键为正整数金额，值为 (0, 1] 的折扣率" />
      ) : (
        <>
          {rows.length ? (
            <TableWrap label="充值折扣">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">充值金额 ≥</th>
                    <th scope="col">折扣率</th>
                    <th scope="col">实付比例</th>
                    <th scope="col" className="kbq-s-table__act">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([a, r]) => (
                    <tr key={a}>
                      <td data-label="金额">{a}</td>
                      <td data-label="折扣率" className="kbq-s-mono">{r}</td>
                      <td data-label="实付">{Math.round(r * 1000) / 10}%</td>
                      <td className="kbq-s-table__act">
                        <button
                          type="button"
                          className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger"
                          onClick={() => {
                            const n = { ...map };
                            delete n[a];
                            write(n);
                          }}
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <p className="kbq-s-muted">未设置折扣。</p>
          )}
          <div className="kbq-s-inlineform">
            <Field label="金额" htmlFor={ids.a}>
              <input id={ids.a} className="kbq-s-input" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)} />
            </Field>
            <Field label="折扣率" htmlFor={ids.r} error={rate && !okRate ? '0 < 折扣率 ≤ 1' : undefined}>
              <input id={ids.r} className="kbq-s-input" inputMode="decimal" placeholder="0.95" value={rate} onChange={(e) => setRate(e.target.value)} />
            </Field>
            <button
              type="button"
              className="kbq-s-btn"
              disabled={!okAmt || !okRate}
              onClick={() => {
                write({ ...map, [String(Number(amt))]: Number(rate) });
                setAmt('');
                setRate('');
              }}
            >
              {map[amt] !== undefined ? '更新' : '添加'}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

/* ------------------------------ Stripe ------------------------------ */

function StripeTab({ form, secrets, server }: { form: OptionForm; secrets: Record<string, SecretState>; server: string }) {
  return (
    <Card title="Stripe" desc="在 Stripe Dashboard 创建价格与 Webhook">
      <CopyField label="Webhook 地址" value={`${server || '<服务器地址>'}/api/stripe/webhook`} hint="在 Stripe 中登记该地址并复制签名密钥" />
      <Grid>
        <SecretField form={form} k="StripeApiSecret" label="API 密钥" state={secrets.StripeApiSecret} />
        <SecretField form={form} k="StripeWebhookSecret" label="Webhook 签名密钥" state={secrets.StripeWebhookSecret} />
        <TextField form={form} k="StripePriceId" label="价格 ID" placeholder="price_…" autoComplete="off" />
        <TextField form={form} k="StripeUnitPrice" label="单价（每美元额度）" type="number" />
        <TextField form={form} k="StripeMinTopUp" label="最低充值" type="number" suffix="USD" />
      </Grid>
      <BoolField form={form} k="StripePromotionCodesEnabled" label="允许促销码" desc="在 Stripe 结账页显示促销码输入框" />
    </Card>
  );
}

/* ------------------------------ Creem ------------------------------ */

function CreemTab({ form, secrets, server }: { form: OptionForm; secrets: Record<string, SecretState>; server: string }) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [edit, setEdit] = useState<{ i: number; p: CreemProduct } | null>(null);
  const list = parseJson<CreemProduct[]>(form.get('CreemProducts'), []);
  const broken = v.json(form.get('CreemProducts'), 'array') !== null;
  const write = (l: CreemProduct[]) => form.set('CreemProducts', JSON.stringify(l, null, 2));
  return (
    <>
      <Card title="Creem">
        <CopyField label="Webhook 地址" value={`${server || '<服务器地址>'}/api/creem/webhook`} />
        <Grid>
          <SecretField form={form} k="CreemApiKey" label="API Key" state={secrets.CreemApiKey} />
          <SecretField form={form} k="CreemWebhookSecret" label="Webhook 密钥" state={secrets.CreemWebhookSecret} />
        </Grid>
        <BoolField form={form} k="CreemTestMode" label="测试模式" desc="使用 Creem 测试环境（不产生真实扣款）" />
      </Card>
      <Card title="Creem 产品" desc="每个产品对应一档充值" aside={<ViewToggle value={view} onChange={setView} />}>
        {view === 'json' || broken ? (
          <JsonField form={form} k="CreemProducts" label="CreemProducts" rows={8} hint="[{ name, productId, price, quota, currency }]" />
        ) : (
          <>
            {list.length === 0 ? (
              <Empty title="尚未添加产品" />
            ) : (
              <TableWrap label="Creem 产品">
                <table className="kbq-s-table">
                  <thead>
                    <tr>
                      <th scope="col">名称</th>
                      <th scope="col">产品 ID</th>
                      <th scope="col">价格</th>
                      <th scope="col">到账额度</th>
                      <th scope="col" className="kbq-s-table__act">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p, i) => (
                      <tr key={`${p.productId}-${i}`}>
                        <td data-label="名称">{p.name}</td>
                        <td data-label="产品 ID" className="kbq-s-mono">{p.productId}</td>
                        <td data-label="价格">
                          {p.currency === 'EUR' ? '€' : '$'}
                          {p.price}
                        </td>
                        <td data-label="额度">{Number(p.quota).toLocaleString('zh-CN')}</td>
                        <td className="kbq-s-table__act">
                          <span className="kbq-s-rowbtns">
                            <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => setEdit({ i, p: { ...p } })}>
                              编辑
                            </button>
                            <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" onClick={() => write(list.filter((_, j) => j !== i))}>
                              删除
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
            <button type="button" className="kbq-s-btn" onClick={() => setEdit({ i: -1, p: { name: '', productId: '', price: 0, quota: 0, currency: 'USD' } })}>
              添加产品
            </button>
          </>
        )}
      </Card>
      {edit ? (
        <CreemDialog
          initial={edit.p}
          isNew={edit.i < 0}
          onClose={() => setEdit(null)}
          onSave={(p) => {
            write(edit.i < 0 ? [...list, p] : list.map((x, j) => (j === edit.i ? p : x)));
            setEdit(null);
          }}
        />
      ) : null}
    </>
  );
}

function CreemDialog({ initial, isNew, onClose, onSave }: { initial: CreemProduct; isNew: boolean; onClose: () => void; onSave: (p: CreemProduct) => void }) {
  const [p, setP] = useState({ ...initial, price: String(initial.price || ''), quota: String(initial.quota || '') });
  const [err, setErr] = useState<Record<string, string>>({});
  const ids = { n: useId(), id: useId(), pr: useId(), q: useId(), c: useId() };
  const submit = () => {
    const e: Record<string, string> = {};
    if (!p.name.trim()) e.n = '产品名称必填';
    if (!p.productId.trim()) e.id = '产品 ID 必填';
    if (!(Number(p.price) >= 0.01)) e.pr = '价格必须大于 0';
    if (!/^\d+$/.test(p.quota) || Number(p.quota) < 1) e.q = '额度为不小于 1 的整数';
    setErr(e);
    if (Object.keys(e).length) return;
    onSave({ name: p.name.trim(), productId: p.productId.trim(), price: Number(p.price), quota: Number(p.quota), currency: p.currency });
  };
  return (
    <Modal
      open
      title={isNew ? '添加 Creem 产品' : '编辑 Creem 产品'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="kbq-s-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={submit}>
            确定
          </button>
        </>
      }
    >
      <div className="kbq-s-stack">
        <Field label="产品名称" htmlFor={ids.n} error={err.n}>
          <input id={ids.n} className="kbq-s-input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="产品 ID" htmlFor={ids.id} error={err.id}>
          <input id={ids.id} className="kbq-s-input kbq-s-mono" value={p.productId} onChange={(e) => setP({ ...p, productId: e.target.value })} />
        </Field>
        <Grid cols={3}>
          <Field label="价格" htmlFor={ids.pr} error={err.pr}>
            <input id={ids.pr} className="kbq-s-input" inputMode="decimal" value={p.price} onChange={(e) => setP({ ...p, price: e.target.value })} />
          </Field>
          <Field label="币种" htmlFor={ids.c}>
            <select id={ids.c} className="kbq-s-select" value={p.currency} onChange={(e) => setP({ ...p, currency: e.target.value as 'USD' | 'EUR' })}>
              <option value="USD">USD（$）</option>
              <option value="EUR">EUR（€）</option>
            </select>
          </Field>
          <Field label="到账额度" htmlFor={ids.q} error={err.q} hint="充值到用户账户的额度单位">
            <input id={ids.q} className="kbq-s-input" inputMode="numeric" value={p.quota} onChange={(e) => setP({ ...p, quota: e.target.value })} />
          </Field>
        </Grid>
      </div>
    </Modal>
  );
}

/* ------------------------------ Waffo ------------------------------ */

function WaffoTab({ form, secrets }: { form: OptionForm; secrets: Record<string, SecretState> }) {
  const sandbox = form.bool('WaffoSandbox');
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const list = parseJson<WaffoMethod[]>(form.get('WaffoPayMethods'), []);
  const broken = v.json(form.get('WaffoPayMethods'), 'array') !== null;
  const write = (l: WaffoMethod[]) => form.set('WaffoPayMethods', JSON.stringify(l, null, 2));
  const update = (i: number, patch: Partial<WaffoMethod>) => write(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  return (
    <>
      <Card title="Waffo">
        <BoolField form={form} k="WaffoEnabled" label="启用 Waffo" desc="在充值页提供 Waffo 支付" />
        <BoolField form={form} k="WaffoSandbox" label="沙箱环境" desc="使用 Waffo 沙箱凭据（不产生真实扣款）" />
        <Grid>
          <TextField form={form} k="WaffoMerchantId" label="商户 ID" autoComplete="off" />
          <TextField form={form} k="WaffoCurrency" label="币种" readOnly hint="当前仅支持 USD" />
          <TextField form={form} k="WaffoUnitPrice" label="单价" type="number" />
          <TextField form={form} k="WaffoMinTopUp" label="最低充值" type="number" suffix="USD" />
          <TextField form={form} k="WaffoNotifyUrl" label="通知地址（可选）" type="url" />
          <TextField form={form} k="WaffoReturnUrl" label="返回地址（可选）" type="url" />
        </Grid>
      </Card>
      <Card title={sandbox ? '沙箱凭据（当前使用）' : '生产凭据（当前使用）'}>
        {sandbox ? (
          <>
            <Grid>
              <SecretField form={form} k="WaffoSandboxApiKey" label="沙箱 API Key" state={secrets.WaffoSandboxApiKey} />
              <SecretField form={form} k="WaffoSandboxPrivateKey" label="沙箱私钥" state={secrets.WaffoSandboxPrivateKey} />
            </Grid>
            <TextArea form={form} k="WaffoSandboxPublicCert" label="沙箱平台公钥证书" rows={4} mono />
          </>
        ) : (
          <>
            <Grid>
              <SecretField form={form} k="WaffoApiKey" label="API Key" state={secrets.WaffoApiKey} />
              <SecretField form={form} k="WaffoPrivateKey" label="私钥" state={secrets.WaffoPrivateKey} />
            </Grid>
            <TextArea form={form} k="WaffoPublicCert" label="平台公钥证书" rows={4} mono />
          </>
        )}
      </Card>
      <Card title="Waffo 支付方式" aside={<ViewToggle value={view} onChange={setView} />}>
        {view === 'json' || broken ? (
          <JsonField form={form} k="WaffoPayMethods" label="WaffoPayMethods" rows={7} hint="[{ name, icon, payMethodType, payMethodName }]" />
        ) : (
          <>
            {list.length === 0 ? <p className="kbq-s-muted">未配置：由 Waffo 收银台决定可用方式。</p> : null}
            {list.map((m, i) => (
              <div key={i} className="kbq-s-subcard">
                <Grid>
                  <MiniInput label="显示名称" value={m.name} onChange={(x) => update(i, { name: x })} />
                  <MiniInput label="图标 URL" value={m.icon} onChange={(x) => update(i, { icon: x })} />
                  <MiniInput label="支付方式类型" value={m.payMethodType} onChange={(x) => update(i, { payMethodType: x })} mono />
                  <MiniInput label="支付方式名称" value={m.payMethodName} onChange={(x) => update(i, { payMethodName: x })} mono />
                </Grid>
                <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" onClick={() => write(list.filter((_, j) => j !== i))}>
                  删除此方式
                </button>
              </div>
            ))}
            <button type="button" className="kbq-s-btn" onClick={() => write([...list, { name: '', icon: '', payMethodType: '', payMethodName: '' }])}>
              添加支付方式
            </button>
          </>
        )}
      </Card>
    </>
  );
}

function MiniInput({ label, value, onChange, mono }: { label: string; value: string; onChange: (v: string) => void; mono?: boolean }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <input id={id} className={`kbq-s-input${mono ? ' kbq-s-mono' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/* ------------------------------ Waffo Pancake ------------------------------ */
/* 绑定流程见 ./payment-pancake.tsx（catalog / pair / save 专用端点） */
