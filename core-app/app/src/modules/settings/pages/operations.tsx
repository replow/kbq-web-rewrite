import { useId, useState } from 'react';
import { useSettings } from '../context';
import { BoolField, Callout, Card, Field, FormActions, Grid, PageHeader, SecretField, Segmented, SelectField, TextField } from '../ui';
import { collect, useOptionForm, v } from '../useOptionForm';

/* =============================== operations/behavior =============================== */

export function OpsBehavior() {
  const form = useOptionForm({
    id: 'operations/behavior',
    keys: ['DefaultCollapseSidebar', 'DemoSiteEnabled', 'SelfUseModeEnabled'],
    defaults: { DefaultCollapseSidebar: 'false', DemoSiteEnabled: 'false', SelfUseModeEnabled: 'false' },
  });
  return (
    <div className="kbq-s-page">
      <PageHeader title="系统行为" desc="站点级运行模式。均通过 /api/status 下发给前端。" />
      {form.bool('DemoSiteEnabled') ? (
        <Callout tone="warning" title="演示站模式">
          开启后前端会以演示站身份运行并限制部分功能。这是后端的站点开关，与本控制台右上角的「演示 / 真实 API」预览模式无关。
        </Callout>
      ) : null}
      <Card>
        <BoolField form={form} k="DefaultCollapseSidebar" label="默认折叠侧栏" desc="新用户首次进入控制台时侧栏为折叠状态" />
        <BoolField form={form} k="DemoSiteEnabled" label="演示站模式" desc="以受限功能的演示站方式运行" />
        <BoolField form={form} k="SelfUseModeEnabled" label="自用模式" desc="针对自托管单用户场景优化（例如不强制模型定价）" />
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== operations/alerts（模型性能指标） =============================== */

const PM = 'perf_metrics_setting.';

export function OpsAlerts() {
  const form = useOptionForm({
    id: 'operations/alerts',
    keys: [`${PM}enabled`, `${PM}flush_interval`, `${PM}bucket_time`, `${PM}retention_days`],
    defaults: { [`${PM}enabled`]: 'true', [`${PM}flush_interval`]: '5', [`${PM}bucket_time`]: 'hour', [`${PM}retention_days`]: '0' },
    validate: (x) =>
      collect([
        [`${PM}flush_interval`, v.int(x[`${PM}flush_interval`], { min: 1 })],
        [`${PM}bucket_time`, ['minute', '5min', 'hour'].includes(x[`${PM}bucket_time`]) ? null : '请选择聚合粒度'],
        [`${PM}retention_days`, v.int(x[`${PM}retention_days`], { min: 0 })],
      ]),
  });
  const on = form.bool(`${PM}enabled`);
  const days = Number(form.get(`${PM}retention_days`));
  return (
    <div className="kbq-s-page">
      <PageHeader title="性能指标" desc="采集转发延迟与成功率，用于模型广场的性能标记和数据看板的性能面板。" />
      <Card>
        <BoolField form={form} k={`${PM}enabled`} label="启用模型性能指标" />
        <Grid cols={3}>
          <TextField form={form} k={`${PM}flush_interval`} label="写入间隔" type="number" suffix="分钟" hint="内存中的指标多久落库一次（≥ 1）" disabled={!on} />
          <SelectField
            form={form}
            k={`${PM}bucket_time`}
            label="聚合粒度"
            options={[
              { value: 'minute', label: '1 分钟' },
              { value: '5min', label: '5 分钟' },
              { value: 'hour', label: '1 小时' },
            ]}
            hint="粒度越细，数据量越大"
          />
          <TextField form={form} k={`${PM}retention_days`} label="保留天数" type="number" suffix="天" hint={days === 0 ? '0 = 永久保留' : `超过 ${days} 天的指标会被清理`} disabled={!on} />
        </Grid>
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== operations/email =============================== */

const EMAIL_RE = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;

/** 与原版 parseResendSender 一致："Name" <mail> ⇄ { email, name } */
function parseSender(value: string) {
  const m = value.trim().match(/^(.*?)\s*<([^<>]+)>$/);
  if (!m) return { email: value.trim(), name: '' };
  let name = m[1].trim();
  if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replaceAll(/\\(.)/g, '$1');
  return { email: m[2].trim(), name };
}
function buildSender(email: string, name: string) {
  const n = name.trim();
  const esc = n.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return n ? `"${esc}" <${email.trim()}>` : email.trim();
}

export function OpsEmail() {
  const { secrets, options, adapter, toast } = useSettings();
  const resendConfigured = options.ResendKeyConfigured === 'true' || secrets.ResendApiKey === 'configured';
  const form = useOptionForm({
    id: 'operations/email',
    keys: [
      'SMTPServer',
      'SMTPPort',
      'SMTPAccount',
      'SMTPFrom',
      'SMTPSSLEnabled',
      'SMTPStartTLSEnabled',
      'SMTPInsecureSkipVerify',
      'SMTPForceAuthLogin',
      'ResendFrom',
      'QuotaRemindEnabled',
      'QuotaRemindThreshold',
      // 放在最后：先写新方式的配置，再切换发送方式（与原版顺序一致）
      'EmailProvider',
    ],
    secretKeys: ['SMTPToken', 'ResendApiKey'],
    defaults: {
      EmailProvider: 'smtp',
      SMTPPort: '587',
      SMTPSSLEnabled: 'false',
      SMTPStartTLSEnabled: 'false',
      SMTPInsecureSkipVerify: 'false',
      SMTPForceAuthLogin: 'false',
      QuotaRemindEnabled: 'false',
      QuotaRemindThreshold: '0',
    },
    validate: (x, s) => {
      if (x.EmailProvider === 'resend') {
        const sender = parseSender(x.ResendFrom);
        return collect([
          ['ResendApiKey', !resendConfigured && !(s.ResendApiKey ?? '').trim() ? '启用 Resend 前需先填写 API Key' : null],
          ['ResendFrom', !EMAIL_RE.test(sender.email) ? '请输入有效的发件邮箱' : /[\r\n\0]/.test(sender.name) ? '发件人名称不能包含换行或空字符' : null],
          ['QuotaRemindThreshold', v.int(x.QuotaRemindThreshold, { min: 0, allowEmpty: true })],
        ]);
      }
      const port = x.SMTPPort.trim();
      return collect([
        ['SMTPPort', port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) ? '端口需为 1–65535 的整数' : null],
        ['SMTPFrom', x.SMTPFrom.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.SMTPFrom.trim()) ? '请输入有效邮箱或留空' : null],
        ['QuotaRemindThreshold', v.int(x.QuotaRemindThreshold, { min: 0, allowEmpty: true })],
      ]);
    },
    normalize: (x) => ({ ...x, SMTPServer: x.SMTPServer.trim(), SMTPAccount: x.SMTPAccount.trim(), SMTPFrom: x.SMTPFrom.trim(), QuotaRemindThreshold: x.QuotaRemindThreshold.trim() || '0' }),
  });
  const provider = form.get('EmailProvider') === 'resend' ? 'resend' : 'smtp';
  const security = form.bool('SMTPSSLEnabled') ? 'ssl_tls' : form.bool('SMTPStartTLSEnabled') ? 'starttls' : 'none';
  const sender = parseSender(form.get('ResendFrom'));
  // 后端不回显 ResendApiKey，只返回 ResendKeyConfigured
  const resendState = resendConfigured ? 'configured' : options.ResendKeyConfigured === 'false' ? 'empty' : secrets.ResendApiKey;
  const smtpReady = Boolean(form.get('SMTPServer').trim() && form.get('SMTPAccount').trim());
  const perUnit = Number(options.QuotaPerUnit || 500000) || 500000;
  const thr = Number(form.get('QuotaRemindThreshold') || 0);
  const [to, setTo] = useState('');
  const [testResult, setTestResult] = useState<{ tone: 'danger' | 'warning'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const ids = { from: useId(), name: useId(), to: useId() };

  const test = async () => {
    const e = v.email(to, false);
    if (e) {
      setTestResult({ tone: 'danger', text: `收件地址无效：${e}` });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const msg = await adapter.sendTestEmail(to.trim());
      toast(msg, 'success');
    } catch (err) {
      const text = err instanceof Error ? err.message : '发送失败';
      setTestResult({ tone: adapter.mode === 'demo' ? 'warning' : 'danger', text });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="邮件与通知" desc="注册验证、找回密码、余额提醒等邮件的发送方式。" />
      <Card title="发送方式">
        <Segmented
          label="邮件发送方式"
          value={provider}
          onChange={(x) => form.set('EmailProvider', x)}
          options={[
            { value: 'smtp', label: 'SMTP' },
            { value: 'resend', label: 'Resend' },
          ]}
        />
        <p className="kbq-s-muted kbq-s-small">切换方式只在保存后生效；另一种方式的配置会保留。</p>
      </Card>

      {provider === 'smtp' ? (
        <Card title="SMTP" desc={smtpReady ? undefined : '未填写服务器与用户名时，系统无法发送任何邮件。'}>
          <Grid>
            <TextField form={form} k="SMTPServer" label="SMTP 服务器" placeholder="smtp.example.com" hint="SMTP 服务商的主机名或 IP" />
            <TextField form={form} k="SMTPPort" label="端口" type="number" hint="常见 25 / 465 / 587" />
            <TextField form={form} k="SMTPAccount" label="用户名" placeholder="noreply@example.com" autoComplete="off" />
            <TextField form={form} k="SMTPFrom" label="发件地址" placeholder="noreply@example.com" hint="留空则使用用户名" />
          </Grid>
          <SecretField form={form} k="SMTPToken" label="密码 / 授权码" state={secrets.SMTPToken} hint="只写字段：已保存的值不会回显，留空 = 保持不变" />
          <Field label="传输加密" htmlFor="">
            <Segmented
              label="SMTP 传输加密"
              value={security}
              onChange={(m) => form.setMany({ SMTPSSLEnabled: m === 'ssl_tls' ? 'true' : 'false', SMTPStartTLSEnabled: m === 'starttls' ? 'true' : 'false' })}
              options={[
                { value: 'none', label: '不加密' },
                { value: 'ssl_tls', label: 'SSL/TLS' },
                { value: 'starttls', label: 'STARTTLS' },
              ]}
            />
          </Field>
          <BoolField form={form} k="SMTPInsecureSkipVerify" label="跳过 TLS 证书校验" desc="仅用于自签名证书的内网服务器；会降低安全性" />
          <BoolField form={form} k="SMTPForceAuthLogin" label="强制使用 AUTH LOGIN" desc="部分服务商（如 Outlook / Exchange）需要" />
          {form.bool('SMTPInsecureSkipVerify') ? <Callout tone="warning">已关闭证书校验，连接可能被中间人劫持。</Callout> : null}
        </Card>
      ) : (
        <Card title="Resend">
          <Grid>
            <Field label="发件邮箱" htmlFor={ids.from} error={form.errors.ResendFrom} hint="域名需已在 Resend 验证" optKey="ResendFrom">
              <input
                id={ids.from}
                className="kbq-s-input"
                type="email"
                value={sender.email}
                aria-invalid={form.errors.ResendFrom ? true : undefined}
                onChange={(e) => form.set('ResendFrom', buildSender(e.target.value, sender.name))}
              />
            </Field>
            <Field label="发件人名称" htmlFor={ids.name} hint="可选，显示在收件人客户端">
              <input id={ids.name} className="kbq-s-input" value={sender.name} onChange={(e) => form.set('ResendFrom', buildSender(sender.email, e.target.value))} />
            </Field>
          </Grid>
          <SecretField form={form} k="ResendApiKey" label="Resend API Key" state={resendState} />
        </Card>
      )}

      <Card title="测试发信">
        <Callout tone="info">
          {adapter.mode === 'demo'
            ? '演示模式不会发送任何邮件，测试将直接返回「已拦截」。'
            : '当前后端版本没有独立的测试发信接口，点击后会如实提示；可通过「忘记密码」流程实际验证配置。'}
        </Callout>
        <div className="kbq-s-row">
          <label htmlFor={ids.to} className="kbq-s-sr">
            测试收件地址
          </label>
          <input id={ids.to} className="kbq-s-input" type="email" placeholder="收件地址" value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" className="kbq-s-btn" disabled={testing || !to.trim()} onClick={() => void test()}>
            {testing ? '发送中…' : '发送测试邮件'}
          </button>
        </div>
        <div aria-live="polite">{testResult ? <Callout tone={testResult.tone} title="未发送">{testResult.text}</Callout> : null}</div>
      </Card>

      <Card title="余额提醒">
        <BoolField form={form} k="QuotaRemindEnabled" label="低余额邮件提醒" desc="用户余额低于阈值时发送提醒（需要可用的邮件配置）" />
        <TextField
          form={form}
          k="QuotaRemindThreshold"
          label="默认提醒阈值"
          type="number"
          suffix="额度"
          hint={`按额度单位存储；当前约合 $${(thr / perUnit).toFixed(2)}（${perUnit} 额度 = $1）`}
          disabled={!form.bool('QuotaRemindEnabled')}
        />
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== operations/worker =============================== */

export function OpsWorker() {
  const { secrets } = useSettings();
  const form = useOptionForm({
    id: 'operations/worker',
    keys: ['WorkerUrl', 'WorkerAllowHttpImageRequestEnabled'],
    secretKeys: ['WorkerValidKey'],
    defaults: { WorkerUrl: '', WorkerAllowHttpImageRequestEnabled: 'false' },
    validate: (x) => collect([['WorkerUrl', x.WorkerUrl.trim() ? (/^https?:\/\//i.test(x.WorkerUrl.trim()) ? v.url(x.WorkerUrl.trim()) : '需以 http:// 或 https:// 开头') : null]]),
    normalize: (x) => ({ ...x, WorkerUrl: x.WorkerUrl.trim().replace(/\/+$/, '') }),
  });
  const url = form.get('WorkerUrl').trim();
  return (
    <div className="kbq-s-page">
      <PageHeader title="Worker 代理" desc="把服务端发起的外部请求（图片下载、Webhook 等）转发给 Worker 执行，隐藏源站 IP。" />
      <Card>
        <TextField form={form} k="WorkerUrl" label="Worker 地址" type="url" wide placeholder="https://worker.example.workers.dev" hint="留空 = 不使用 Worker；末尾的 / 会自动去掉" />
        <SecretField form={form} k="WorkerValidKey" label="Worker 访问密钥" state={secrets.WorkerValidKey} hint="用于向 Worker 鉴权。只写字段，留空 = 保持不变" />
        <BoolField form={form} k="WorkerAllowHttpImageRequestEnabled" label="允许 HTTP 图片请求" desc="Worker 需要以 http:// 抓取图片时开启" />
        {url && url.startsWith('http://') ? <Callout tone="warning">Worker 地址使用 http://，密钥会以明文传输。</Callout> : null}
      </Card>
      <FormActions form={form} />
    </div>
  );
}
