import { useId, useState, type ReactNode } from 'react';
import { useSettings } from '../context';
import type { PasskeyDomainChange } from '../types';
import {
  Badge,
  BoolField,
  Callout,
  Card,
  ConfirmDialog,
  CopyField,
  Field,
  FormActions,
  Grid,
  PageHeader,
  SecretField,
  SelectField,
  SettingsLink,
  TextField,
} from '../ui';
import { collect, useOptionForm, v, type OptionForm } from '../useOptionForm';

/* ------------------------------------------------------------------ */
/* 共用小工具                                                           */
/* ------------------------------------------------------------------ */

/** 后端存逗号分隔，界面按行编辑；保存时去空、去重 */
const splitList = (raw: string) =>
  Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
const joinList = (raw: string) => splitList(raw).join(',');

/** 逗号串 ↔ 行编辑的文本框 */
function LinesField({
  form,
  k,
  label,
  hint,
  rows = 4,
  placeholder,
}: {
  form: OptionForm;
  k: string;
  label: string;
  hint?: string;
  rows?: number;
  placeholder?: string;
}) {
  const id = useId();
  const err = form.errors[k];
  return (
    <Field label={label} hint={hint} error={err} htmlFor={id} wide optKey={k}>
      <textarea
        id={id}
        className="kbq-s-textarea kbq-s-mono"
        rows={rows}
        spellCheck={false}
        placeholder={placeholder}
        value={form.get(k).replace(/,/g, '\n')}
        aria-invalid={err ? true : undefined}
        onChange={(e) => form.set(k, e.target.value.replace(/\n/g, ','))}
      />
    </Field>
  );
}

/** 与原版 oauth-callback-url.ts 一致：{站点}/oauth/{path} */
export function oauthCallbackUrl(serverAddress: string, path: string): string {
  const site = serverAddress.trim().replace(/\/+$/, '') || '<站点地址>';
  return `${site}/oauth/${path.replace(/^\/+/, '')}`;
}

const DOMAIN_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;

/**
 * 有密钥：已配置 / 状态未知（真实后端不回显密钥键，无法判断，交给后端校验）/ 本次已填写。
 * 只有明确为 'empty'（演示态可知）且未填写时才视为缺失。
 */
function hasSecret(secrets: Record<string, string>, drafts: Record<string, string>, k: string) {
  return (secrets[k] ?? 'unknown') !== 'empty' || (drafts[k] ?? '').trim().length > 0;
}

/* =============================== auth/basic-auth =============================== */

export function AuthBasic() {
  const { options } = useSettings();
  const form = useOptionForm({
    id: 'auth/basic-auth',
    keys: [
      'PasswordLoginEnabled',
      'RegisterEnabled',
      'PasswordRegisterEnabled',
      'EmailVerificationEnabled',
      'EmailDomainWhitelist',
      'EmailDomainRestrictionEnabled',
      'EmailAliasRestrictionEnabled',
    ],
    defaults: {
      PasswordLoginEnabled: 'true',
      PasswordRegisterEnabled: 'true',
      EmailVerificationEnabled: 'false',
      RegisterEnabled: 'true',
      EmailDomainRestrictionEnabled: 'false',
      EmailAliasRestrictionEnabled: 'false',
      EmailDomainWhitelist: '',
    },
    validate: (x) => {
      const domains = splitList(x.EmailDomainWhitelist);
      const bad = domains.filter((d) => !DOMAIN_RE.test(d));
      return collect([
        [
          'EmailDomainWhitelist',
          bad.length
            ? `域名格式不正确：${bad.slice(0, 3).join('、')}`
            : x.EmailDomainRestrictionEnabled === 'true' && domains.length === 0
              ? '启用域名限制前必须至少填写一个允许的域名（后端同样会拒绝）'
              : null,
        ],
      ]);
    },
    normalize: (x) => ({ ...x, EmailDomainWhitelist: joinList(x.EmailDomainWhitelist) }),
  });

  const oauthOn = ['GitHubOAuthEnabled', 'discord.enabled', 'oidc.enabled', 'TelegramOAuthEnabled', 'LinuxDOOAuthEnabled', 'WeChatAuthEnabled'].some(
    (k) => options[k] === 'true',
  );
  const passkeyOn = options['passkey.enabled'] === 'true';
  const pwdOff = !form.bool('PasswordLoginEnabled');
  const regOff = !form.bool('RegisterEnabled');
  const verifyNeedsSmtp = form.bool('EmailVerificationEnabled') && !(options.SMTPServer ?? '').trim();
  const domainCount = splitList(form.get('EmailDomainWhitelist')).length;

  return (
    <div className="kbq-s-page">
      <PageHeader title="基础认证" desc="密码登录、注册入口与邮箱限制。修改后由 /api/status 下发到登录与注册页。" />

      {pwdOff && !oauthOn && !passkeyOn ? (
        <Callout tone="danger" title="将没有任何可用的登录方式">
          关闭密码登录前，请先在「OAuth 登录」或「Passkey」中启用至少一种其他方式，否则包括管理员在内的所有用户都可能无法登录。
        </Callout>
      ) : null}

      <Card title="登录与注册">
        <BoolField form={form} k="PasswordLoginEnabled" label="密码登录" desc="允许用户使用用户名/邮箱 + 密码登录" />
        <BoolField form={form} k="RegisterEnabled" label="开放注册" desc="关闭后 /sign-up 不再接受新用户（OAuth 首次登录同样受限）" />
        <BoolField
          form={form}
          k="PasswordRegisterEnabled"
          label="密码注册"
          desc={regOff ? '开放注册已关闭，此项暂不生效' : '允许通过填写密码的方式注册'}
          disabled={regOff}
        />
      </Card>

      <Card title="邮箱">
        <BoolField form={form} k="EmailVerificationEnabled" label="邮箱验证" desc="新账号需要通过邮件验证码验证邮箱" />
        {verifyNeedsSmtp ? (
          <Callout tone="warning">尚未配置 SMTP 服务器，验证码邮件无法发出。请到「运维 → 邮件 SMTP」配置。</Callout>
        ) : null}
        <BoolField form={form} k="EmailAliasRestrictionEnabled" label="禁止邮箱别名" desc="拒绝 user+alias@domain.com 这类别名地址" />
        <BoolField form={form} k="EmailDomainRestrictionEnabled" label="邮箱域名白名单" desc="只允许下列域名的邮箱注册" />
        <LinesField
          form={form}
          k="EmailDomainWhitelist"
          label={`允许的域名（${domainCount} 个）`}
          hint="每行一个域名；仅在启用域名白名单时生效。保存时以逗号分隔存储。"
          placeholder={'example.com\ncompany.com'}
        />
      </Card>

      <Card title="注册时的协议确认" desc="后端没有独立开关：协议正文非空即在注册页要求勾选（/api/status 的 user_agreement_enabled / privacy_policy_enabled）。">
        <dl className="kbq-s-kv">
          <dt>用户协议</dt>
          <dd>{(options['legal.user_agreement'] ?? '').trim() ? <Badge tone="ok">已启用（已填写正文）</Badge> : <Badge>未启用（正文为空）</Badge>}</dd>
          <dt>隐私政策</dt>
          <dd>{(options['legal.privacy_policy'] ?? '').trim() ? <Badge tone="ok">已启用（已填写正文）</Badge> : <Badge>未启用（正文为空）</Badge>}</dd>
        </dl>
        <p className="kbq-s-muted kbq-s-small">
          要开启或关闭，请到 <SettingsLink to="/system-settings/site/system-info">站点 → 站点信息 → 法律文本</SettingsLink> 填写或清空对应正文。
        </p>
      </Card>

      <FormActions form={form} />
    </div>
  );
}

/* =============================== auth/oauth =============================== */

type Provider = 'github' | 'discord' | 'oidc' | 'telegram' | 'linuxdo' | 'wechat';

const OAUTH_SECRETS = ['GitHubClientSecret', 'discord.client_secret', 'oidc.client_secret', 'telegram.client_secret', 'LinuxDOClientSecret', 'WeChatServerToken'];

export function AuthOAuth() {
  const { options, secrets, adapter, toast } = useSettings();
  const [tab, setTab] = useState<Provider>('github');
  const [discovering, setDiscovering] = useState(false);
  const server = options.ServerAddress ?? '';

  const form = useOptionForm({
    id: 'auth/oauth',
    keys: [
      'GitHubClientId',
      'GitHubOAuthEnabled',
      'discord.client_id',
      'discord.enabled',
      'oidc.display_name',
      'oidc.client_id',
      'oidc.well_known',
      'oidc.authorization_endpoint',
      'oidc.token_endpoint',
      'oidc.user_info_endpoint',
      'oidc.enabled',
      'telegram.client_id',
      'TelegramOAuthEnabled',
      'LinuxDOClientId',
      'LinuxDOMinimumTrustLevel',
      'LinuxDOOAuthEnabled',
      'WeChatServerAddress',
      'WeChatAccountQRCodeImageURL',
      'WeChatAuthEnabled',
    ],
    secretKeys: OAUTH_SECRETS,
    defaults: {
      GitHubOAuthEnabled: 'false',
      'discord.enabled': 'false',
      'oidc.enabled': 'false',
      TelegramOAuthEnabled: 'false',
      LinuxDOOAuthEnabled: 'false',
      LinuxDOMinimumTrustLevel: '0',
      WeChatAuthEnabled: 'false',
    },
    validate: (x, d) => {
      const need = (on: string, id: string, sec: string, name: string): string | null =>
        x[on] === 'true' && (!x[id].trim() || !hasSecret(secrets, d, sec)) ? `启用 ${name} 前需填写 Client ID 与 Client Secret` : null;
      return collect([
        ['GitHubOAuthEnabled', need('GitHubOAuthEnabled', 'GitHubClientId', 'GitHubClientSecret', 'GitHub')],
        ['discord.enabled', need('discord.enabled', 'discord.client_id', 'discord.client_secret', 'Discord')],
        ['oidc.enabled', need('oidc.enabled', 'oidc.client_id', 'oidc.client_secret', 'OIDC')],
        ['TelegramOAuthEnabled', need('TelegramOAuthEnabled', 'telegram.client_id', 'telegram.client_secret', 'Telegram')],
        ['LinuxDOOAuthEnabled', need('LinuxDOOAuthEnabled', 'LinuxDOClientId', 'LinuxDOClientSecret', 'LinuxDO')],
        ['oidc.well_known', x['oidc.well_known'].trim() && !/^https?:\/\//.test(x['oidc.well_known'].trim()) ? 'Well-Known URL 必须以 http:// 或 https:// 开头' : null],
        ['oidc.authorization_endpoint', v.url(x['oidc.authorization_endpoint'], { allowEmpty: true })],
        ['oidc.token_endpoint', v.url(x['oidc.token_endpoint'], { allowEmpty: true })],
        ['oidc.user_info_endpoint', v.url(x['oidc.user_info_endpoint'], { allowEmpty: true })],
        [
          'oidc.authorization_endpoint',
          x['oidc.enabled'] === 'true' && !x['oidc.well_known'].trim() && !x['oidc.authorization_endpoint'].trim() ? '启用 OIDC 需要 Well-Known URL 或手动填写端点' : null,
        ],
        ['LinuxDOMinimumTrustLevel', v.int(x.LinuxDOMinimumTrustLevel, { min: 0, max: 4 })],
        ['WeChatServerAddress', x.WeChatAuthEnabled === 'true' && !x.WeChatServerAddress.trim() ? '启用微信登录前需填写服务器地址' : v.url(x.WeChatServerAddress, { allowEmpty: true })],
        ['WeChatAccountQRCodeImageURL', v.url(x.WeChatAccountQRCodeImageURL, { allowEmpty: true })],
      ]);
    },
    normalize: (x) => ({
      ...x,
      WeChatServerAddress: x.WeChatServerAddress.trim().replace(/\/+$/, ''),
      'oidc.well_known': x['oidc.well_known'].trim(),
    }),
  });

  const discover = async () => {
    const url = form.get('oidc.well_known').trim();
    if (!/^https?:\/\//.test(url)) {
      toast('请先填写以 http(s):// 开头的 Well-Known URL', 'error');
      return;
    }
    setDiscovering(true);
    try {
      const d = await adapter.discoverOidc(url);
      if (!d.authorization_endpoint && !d.token_endpoint) throw new Error('发现文档中没有端点信息');
      form.setMany({
        'oidc.authorization_endpoint': d.authorization_endpoint ?? '',
        'oidc.token_endpoint': d.token_endpoint ?? '',
        'oidc.user_info_endpoint': d.userinfo_endpoint ?? '',
      });
      toast('已从发现文档填入端点（尚未保存）', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'OIDC 发现失败', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const on = (k: string) => form.bool(k);
  const tabs: { value: Provider; label: string; enabledKey: string }[] = [
    { value: 'github', label: 'GitHub', enabledKey: 'GitHubOAuthEnabled' },
    { value: 'discord', label: 'Discord', enabledKey: 'discord.enabled' },
    { value: 'oidc', label: 'OIDC', enabledKey: 'oidc.enabled' },
    { value: 'telegram', label: 'Telegram', enabledKey: 'TelegramOAuthEnabled' },
    { value: 'linuxdo', label: 'LinuxDO', enabledKey: 'LinuxDOOAuthEnabled' },
    { value: 'wechat', label: '微信', enabledKey: 'WeChatAuthEnabled' },
  ];
  const errTabs = new Set(
    tabs.filter((t) => Object.keys(form.errors).some((k) => keyTab(k) === t.value)).map((t) => t.value),
  );

  return (
    <div className="kbq-s-page">
      <PageHeader title="OAuth 登录" desc="第三方登录提供商。启用后对应按钮出现在登录页；回调地址基于「站点信息 → 服务器地址」生成。" />
      {!server.trim() ? (
        <Callout tone="warning" title="未设置服务器地址">
          回调地址无法确定。请先到「站点 → 站点信息」填写服务器地址，再在第三方平台登记回调。
        </Callout>
      ) : null}

      <div className="kbq-s-tabs" role="tablist" aria-label="OAuth 提供商">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            className={`kbq-s-tab${tab === t.value ? ' is-on' : ''}`}
            onClick={() => setTab(t.value)}
          >
            {t.label}
            {on(t.enabledKey) ? <span className="kbq-s-dot kbq-s-dot--ok" aria-label="已启用" /> : null}
            {errTabs.has(t.value) ? <span className="kbq-s-dot kbq-s-dot--danger" aria-label="有错误" /> : null}
          </button>
        ))}
      </div>

      {tab === 'github' ? (
        <Card title="GitHub" desc="在 GitHub → Settings → Developer settings → OAuth Apps 创建应用">
          <Grid>
            <CopyField label="Homepage URL" value={server.trim().replace(/\/+$/, '')} />
            <CopyField label="Authorization callback URL" value={oauthCallbackUrl(server, 'github')} />
          </Grid>
          <ErrSwitch form={form} k="GitHubOAuthEnabled" label="启用 GitHub 登录" desc="允许用户使用 GitHub 账号登录" />
          <Grid>
            <TextField form={form} k="GitHubClientId" label="Client ID" autoComplete="off" />
            <SecretField form={form} k="GitHubClientSecret" label="Client Secret" state={secrets.GitHubClientSecret} />
          </Grid>
        </Card>
      ) : null}

      {tab === 'discord' ? (
        <Card title="Discord" desc="在 Discord Developer Portal → OAuth2 中登记回调">
          <CopyField label="Redirect URL" value={oauthCallbackUrl(server, 'discord')} />
          <ErrSwitch form={form} k="discord.enabled" label="启用 Discord 登录" desc="允许用户使用 Discord 账号登录" />
          <Grid>
            <TextField form={form} k="discord.client_id" label="Client ID" autoComplete="off" />
            <SecretField form={form} k="discord.client_secret" label="Client Secret" state={secrets['discord.client_secret']} />
          </Grid>
        </Card>
      ) : null}

      {tab === 'oidc' ? (
        <Card title="OpenID Connect" desc="通用 OIDC 提供商（如企业 SSO）。填写 Well-Known 后可自动发现端点。">
          <CopyField label="Redirect URL" value={oauthCallbackUrl(server, 'oidc')} />
          <ErrSwitch form={form} k="oidc.enabled" label="启用 OIDC 登录" desc="允许用户使用 OpenID Connect 登录" />
          <Grid>
            <TextField form={form} k="oidc.display_name" label="按钮显示名" placeholder="例如：公司 SSO" hint="留空显示「OIDC」" />
            <TextField form={form} k="oidc.client_id" label="Client ID" autoComplete="off" />
            <SecretField form={form} k="oidc.client_secret" label="Client Secret" state={secrets['oidc.client_secret']} />
          </Grid>
          <TextField
            form={form}
            k="oidc.well_known"
            label="Well-Known URL"
            type="url"
            wide
            placeholder="https://sso.example.com/.well-known/openid-configuration"
            hint="由后端代为请求发现文档（不受浏览器 CORS 限制）。演示模式不会访问外部地址。"
          />
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn" onClick={() => void discover()} disabled={discovering}>
              {discovering ? '发现中…' : '从 Well-Known 自动填入端点'}
            </button>
          </div>
          <Grid>
            <TextField form={form} k="oidc.authorization_endpoint" label="Authorization 端点" type="url" hint="可选：覆盖自动发现结果" />
            <TextField form={form} k="oidc.token_endpoint" label="Token 端点" type="url" />
            <TextField form={form} k="oidc.user_info_endpoint" label="UserInfo 端点" type="url" />
          </Grid>
        </Card>
      ) : null}

      {tab === 'telegram' ? (
        <Card title="Telegram" desc="Client ID 与 Client Secret 由 BotFather 提供">
          <CopyField label="Authorization callback URL" value={oauthCallbackUrl(server, 'telegram')} />
          <ErrSwitch form={form} k="TelegramOAuthEnabled" label="启用 Telegram 登录" desc="允许用户使用 Telegram 登录" />
          <Grid>
            <TextField form={form} k="telegram.client_id" label="Client ID" autoComplete="off" />
            <SecretField form={form} k="telegram.client_secret" label="Client Secret" state={secrets['telegram.client_secret']} />
          </Grid>
        </Card>
      ) : null}

      {tab === 'linuxdo' ? (
        <Card title="LinuxDO" desc="在 connect.linux.do 管理 OAuth 应用">
          <CopyField label="Authorization callback URL" value={oauthCallbackUrl(server, 'linuxdo')} />
          <ErrSwitch form={form} k="LinuxDOOAuthEnabled" label="启用 LinuxDO 登录" desc="允许用户使用 LinuxDO 账号登录" />
          <Grid>
            <TextField form={form} k="LinuxDOClientId" label="Client ID" autoComplete="off" />
            <SecretField form={form} k="LinuxDOClientSecret" label="Client Secret" state={secrets.LinuxDOClientSecret} />
            <TextField form={form} k="LinuxDOMinimumTrustLevel" label="最低信任等级" type="number" inputMode="numeric" hint="0–4；低于该等级的 LinuxDO 用户无法登录" />
          </Grid>
        </Card>
      ) : null}

      {tab === 'wechat' ? (
        <Card title="微信" desc="需自建 WeChat Server 中转公众号扫码登录">
          <ErrSwitch form={form} k="WeChatAuthEnabled" label="启用微信登录" desc="允许用户通过公众号扫码登录" />
          <Grid>
            <TextField form={form} k="WeChatServerAddress" label="WeChat Server 地址" type="url" placeholder="https://wechat-server.example.com" />
            <SecretField form={form} k="WeChatServerToken" label="WeChat Server Token" state={secrets.WeChatServerToken} />
          </Grid>
          <TextField form={form} k="WeChatAccountQRCodeImageURL" label="公众号二维码图片 URL" type="url" wide placeholder="https://example.com/qr.png" />
        </Card>
      ) : null}

      <FormActions form={form} />
    </div>
  );
}

function keyTab(k: string): Provider | null {
  if (k.startsWith('GitHub')) return 'github';
  if (k.startsWith('discord.')) return 'discord';
  if (k.startsWith('oidc.')) return 'oidc';
  if (k.startsWith('telegram.') || k.startsWith('Telegram')) return 'telegram';
  if (k.startsWith('LinuxDO')) return 'linuxdo';
  if (k.startsWith('WeChat')) return 'wechat';
  return null;
}

/** 开关 + 校验错误展示（BoolField 本身不显示错误） */
function ErrSwitch({ form, k, label, desc }: { form: OptionForm; k: string; label: string; desc: string }) {
  return (
    <div>
      <BoolField form={form} k={k} label={label} desc={desc} />
      {form.errors[k] ? (
        <p className="kbq-s-field__error" role="alert">
          {form.errors[k]}
        </p>
      ) : null}
    </div>
  );
}

/* =============================== auth/passkey =============================== */

const PASSKEY_DOMAIN_KEYS = ['passkey.rp_id', 'passkey.legacy_rp_ids', 'passkey.origins'];

export function AuthPasskey() {
  const { adapter, commit, toast, options } = useSettings();
  const form = useOptionForm({
    id: 'auth/passkey',
    keys: [
      'passkey.enabled',
      'passkey.rp_display_name',
      'passkey.rp_id',
      'passkey.legacy_rp_ids',
      'passkey.origins',
      'passkey.allow_insecure_origin',
      'passkey.user_verification',
      'passkey.attachment_preference',
    ],
    defaults: {
      'passkey.enabled': 'false',
      'passkey.allow_insecure_origin': 'false',
      'passkey.user_verification': 'preferred',
      'passkey.attachment_preference': '',
    },
    validate: (x) => {
      const insecure = x['passkey.allow_insecure_origin'] === 'true';
      const badOrigins = splitList(x['passkey.origins']).filter((o) => {
        try {
          const u = new URL(o);
          if (u.origin !== o.replace(/\/+$/, '')) return true;
          return u.protocol !== 'https:' && !(insecure || u.hostname === 'localhost');
        } catch {
          return true;
        }
      });
      const rp = x['passkey.rp_id'].trim();
      const badLegacy = splitList(x['passkey.legacy_rp_ids']).filter((d) => !DOMAIN_RE.test(d) && d !== 'localhost');
      return collect([
        ['passkey.rp_id', rp && !DOMAIN_RE.test(rp) && rp !== 'localhost' ? '只填写域名，例如 example.com（不含协议、端口、路径）' : null],
        ['passkey.legacy_rp_ids', badLegacy.length ? `域名格式不正确：${badLegacy.join('、')}` : null],
        [
          'passkey.origins',
          badOrigins.length ? `以下来源无效${insecure ? '' : '（未允许不安全来源时必须 https）'}：${badOrigins.slice(0, 3).join('、')}` : null,
        ],
        ['passkey.rp_display_name', x['passkey.rp_display_name'].length > 64 ? '不超过 64 个字符' : null],
      ]);
    },
  });

  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<{ change: PasskeyDomainChange; notice?: string } | null>(null);

  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rpPreview = (form.get('passkey.rp_id').trim() || '').toLowerCase();
  const mismatch = rpPreview !== '' && host !== rpPreview && !host.endsWith(`.${rpPreview}`);
  const originMissing = form.get('passkey.origins').trim() !== '' && !splitList(form.get('passkey.origins')).includes(origin);

  const normalized = () => ({
    'passkey.rp_id': form.get('passkey.rp_id').trim(),
    'passkey.legacy_rp_ids': joinList(form.get('passkey.legacy_rp_ids')),
    'passkey.origins': joinList(form.get('passkey.origins')),
  });
  const domainsChanged = () => {
    const n = normalized();
    return PASSKEY_DOMAIN_KEYS.some((k) => n[k as keyof typeof n] !== (form.initial[k] ?? ''));
  };

  /** 写入非域名键 + 已确认的域名结果 */
  const finish = async (domainResult?: PasskeyDomainChange) => {
    const patch: Record<string, string> = {};
    if (domainResult) {
      patch['passkey.rp_id'] = domainResult.rp_id;
      patch['passkey.legacy_rp_ids'] = domainResult.legacy_rp_ids;
      patch['passkey.origins'] = domainResult.origins;
      commit({ ...patch });
    }
    const others = form.changedKeys.filter((k) => !PASSKEY_DOMAIN_KEYS.includes(k));
    const done: string[] = [];
    try {
      for (const k of others) {
        await adapter.putOption(k, form.get(k));
        done.push(k);
      }
    } finally {
      const p: Record<string, string> = {};
      for (const k of done) p[k] = form.get(k);
      if (done.length) commit(p);
    }
    form.setMany(patch);
    toast(
      adapter.mode === 'demo' ? `演示模式：已在本地保存 Passkey 设置（未写入任何服务器）` : `已保存 Passkey 设置`,
      'success',
    );
  };

  const submitDomains = async (confirmation?: string) => {
    const n = normalized();
    const r = await adapter.putPasskeyDomains({
      rp_id: n['passkey.rp_id'],
      legacy_rp_ids: n['passkey.legacy_rp_ids'],
      origins: n['passkey.origins'],
      preview: false,
      removal_confirmation: confirmation,
    });
    if (!r.ok) {
      setPending({ change: r.change, notice: r.message });
      return;
    }
    setPending(null);
    await finish(r.change);
  };

  const save = async () => {
    if (!form.check()) {
      toast('有字段未通过校验，请检查标红字段', 'error');
      return;
    }
    if (!form.dirty) {
      toast('没有需要保存的修改', 'info');
      return;
    }
    setSaving(true);
    try {
      if (!domainsChanged()) {
        await finish();
        return;
      }
      const n = normalized();
      const pv = await adapter.putPasskeyDomains({ rp_id: n['passkey.rp_id'], legacy_rp_ids: n['passkey.legacy_rp_ids'], origins: n['passkey.origins'], preview: true });
      const c = pv.change;
      const clearsPrimary = (form.initial['passkey.rp_id'] ?? '').trim() !== '' && n['passkey.rp_id'] === '';
      if (!pv.ok || c.previous_rp_id !== c.effective_rp_id || clearsPrimary || c.removed_rp_ids.length > 0 || c.confirmation_required) {
        setPending({ change: c, notice: pv.ok ? undefined : pv.message });
        return;
      }
      await submitDomains(c.removal_confirmation || undefined);
    } catch (e) {
      toast(`保存失败：${e instanceof Error ? e.message : '未知错误'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const removed = pending?.change.removed_rp_ids ?? [];

  return (
    <div className="kbq-s-page">
      <PageHeader title="Passkey" desc="WebAuthn 无密码登录。域名相关字段通过 /api/option/passkey/domains 两段式提交：先预览影响，必要时确认后再写入。" />

      <Card title="基础">
        <BoolField form={form} k="passkey.enabled" label="启用 Passkey" desc="允许用户注册并使用 Passkey 登录" />
        <TextField form={form} k="passkey.rp_display_name" label="显示名称" placeholder="例如：KBQ API 控制台" hint="系统 Passkey 弹窗中展示给用户的名称" maxLength={64} />
      </Card>

      <Card title="Passkey 域名" desc="新 Passkey 绑定主域名；兼容域名让旧 Passkey 继续可用">
        <Callout tone={rpPreview === '' || mismatch ? 'warning' : 'info'}>
          {rpPreview === ''
            ? `未设置主域名：将自动使用服务器地址的域名（${(options.ServerAddress || '未设置').replace(/^https?:\/\//, '')}）。`
            : mismatch
              ? `主域名「${rpPreview}」与当前网站「${host}」不匹配，在此网站上 Passkey 可能无法使用。`
              : '当前网站与主域名匹配。'}
        </Callout>
        <TextField form={form} k="passkey.rp_id" label="主域名（RP ID）" placeholder="example.com" hint="只填域名；修改会影响已注册的 Passkey" />
        {host && !form.get('passkey.rp_id') ? (
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn kbq-s-btn--ghost" onClick={() => form.set('passkey.rp_id', host)}>
              填入当前网站域名（{host}）
            </button>
          </div>
        ) : null}
        <LinesField form={form} k="passkey.legacy_rp_ids" label="兼容域名" hint="每行一个；更换主域名时把旧域名放这里，已有 Passkey 不会失效" rows={3} />
        <LinesField form={form} k="passkey.origins" label="允许的网站来源（Origins）" hint="每行一个完整来源，例如 https://api.example.com；留空 = 使用服务器地址" rows={3} />
        {originMissing ? <Callout tone="warning">当前网站来源 {origin} 不在列表中，在此页面注册/登录 Passkey 将失败。</Callout> : null}
        <BoolField form={form} k="passkey.allow_insecure_origin" label="允许不安全来源" desc="允许 http:// 来源，仅用于内网或开发环境" />
      </Card>

      <Card title="认证器偏好">
        <Grid>
          <SelectField
            form={form}
            k="passkey.user_verification"
            label="用户验证"
            hint="是否要求指纹/面容/PIN"
            options={[
              { value: 'required', label: '必须' },
              { value: 'preferred', label: '推荐（默认）' },
              { value: 'discouraged', label: '不要求' },
            ]}
          />
          <SelectField
            form={form}
            k="passkey.attachment_preference"
            label="设备类型偏好"
            options={[
              { value: '', label: '不限' },
              { value: 'platform', label: '内置设备（如 Touch ID）' },
              { value: 'cross-platform', label: '外部设备（如安全密钥）' },
            ]}
          />
        </Grid>
      </Card>

      <ActionBar form={form} saving={saving} onSave={() => void save()} extraStatus={domainsChanged() ? <Badge tone="warn">含域名变更</Badge> : null} />

      <ConfirmDialog
        open={pending !== null}
        title={removed.length ? '移除兼容 Passkey 域名？' : '更改 Passkey 域名？'}
        danger
        busy={saving}
        confirmLabel={removed.length ? '确认移除' : '确认更改'}
        requireText={removed.length ? '移除' : undefined}
        body={
          pending ? (
            <div className="kbq-s-stack">
              {pending.notice ? <p>{pending.notice}</p> : null}
              <p>
                {removed.length
                  ? '被移除域名上的 Passkey 将无法再登录。仅在受影响用户有其他登录方式时确认。'
                  : '新的 Passkey 将绑定到新域名；旧 Passkey 只有在兼容域名中保留旧域名时才能继续使用。'}
              </p>
              <dl className="kbq-s-kv">
                <dt>当前域名</dt>
                <dd className="kbq-s-mono">{pending.change.previous_rp_id || '未知'}</dd>
                <dt>新域名</dt>
                <dd className="kbq-s-mono">{pending.change.effective_rp_id || '自动（来自服务器地址）'}</dd>
                {removed.length ? (
                  <>
                    <dt>移除的域名</dt>
                    <dd className="kbq-s-mono">{removed.join('、')}</dd>
                    <dt>已知受影响</dt>
                    <dd>{pending.change.affected_credentials} 个 Passkey</dd>
                    <dt>可能受影响</dt>
                    <dd>{pending.change.unknown_credentials} 个（域名未知）</dd>
                  </>
                ) : null}
              </dl>
            </div>
          ) : null
        }
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const token = pending?.change.removal_confirmation || undefined;
          setSaving(true);
          void submitDomains(token)
            .catch((e) => toast(`保存失败：${e instanceof Error ? e.message : '未知错误'}`, 'error'))
            .finally(() => setSaving(false));
        }}
      />
    </div>
  );
}

/* =============================== auth/bot-protection =============================== */

export function AuthBotProtection() {
  const { secrets, adapter, commit, toast } = useSettings();
  const form = useOptionForm({
    id: 'auth/bot-protection',
    keys: ['TurnstileCheckEnabled'],
    secretKeys: ['TurnstileSiteKey', 'TurnstileSecretKey'],
    defaults: { TurnstileCheckEnabled: 'false' },
    validate: (x, d) =>
      collect([
        [
          'TurnstileSecretKey',
          x.TurnstileCheckEnabled === 'true' && !hasSecret(secrets, d, 'TurnstileSecretKey') ? '启用前请填写 Secret Key' : null,
        ],
      ]),
  });
  const [saving, setSaving] = useState(false);
  const enabling = form.bool('TurnstileCheckEnabled') && form.initial.TurnstileCheckEnabled !== 'true';

  /** 与原版一致：先写密钥，开关从关到开时最后写入（后端会校验 Site Key 已存在） */
  const save = async () => {
    if (!form.check()) {
      toast('有字段未通过校验，请检查标红字段', 'error');
      return;
    }
    if (!form.dirty) {
      toast('没有需要保存的修改', 'info');
      return;
    }
    setSaving(true);
    const doneSecrets: string[] = [];
    let wroteSwitch = false;
    try {
      for (const k of ['TurnstileSiteKey', 'TurnstileSecretKey']) {
        const val = (form.secretDraft[k] ?? '').trim();
        if (!val) continue;
        await adapter.putOption(k, val);
        doneSecrets.push(k);
      }
      if (form.get('TurnstileCheckEnabled') !== form.initial.TurnstileCheckEnabled) {
        await adapter.putOption('TurnstileCheckEnabled', form.get('TurnstileCheckEnabled'));
        wroteSwitch = true;
      }
      toast(adapter.mode === 'demo' ? '演示模式：已在本地保存人机验证设置（未写入任何服务器）' : '已保存人机验证设置', 'success');
    } catch (e) {
      toast(`保存失败：${e instanceof Error ? e.message : '未知错误'}${doneSecrets.length ? `（密钥 ${doneSecrets.join('、')} 已写入）` : ''}`, 'error');
    } finally {
      commit(wroteSwitch ? { TurnstileCheckEnabled: form.get('TurnstileCheckEnabled') } : {}, doneSecrets.filter((k) => k !== 'TurnstileSiteKey'));
      for (const k of doneSecrets) form.setSecret(k, '');
      setSaving(false);
    }
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="人机验证" desc="Cloudflare Turnstile。启用后登录、注册、找回密码等入口需要通过验证。" />
      <Card title="Turnstile">
        <BoolField form={form} k="TurnstileCheckEnabled" label="启用 Turnstile" desc="后端会拒绝在未配置 Site Key 时启用" />
        {enabling ? (
          <Callout tone="warning">
            启用前请确认 Site Key 与 Secret Key 都正确，否则所有受保护入口都会验证失败（包括管理员登录）。保存时先写入密钥，最后写入启用开关。
          </Callout>
        ) : null}
        <Grid>
          <SecretField
            form={form}
            k="TurnstileSiteKey"
            label="Site Key"
            state={undefined}
            hint="公开值，但后端列表接口不返回以 Key 结尾的键，所以这里无法显示当前值。留空 = 保持不变。"
          />
          <SecretField form={form} k="TurnstileSecretKey" label="Secret Key" state={secrets.TurnstileSecretKey} />
        </Grid>
      </Card>
      <ActionBar form={form} saving={saving} onSave={() => void save()} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 自定义保存流程的底部操作条（与 FormActions 同样式）                  */
/* ------------------------------------------------------------------ */

export function ActionBar({ form, saving, onSave, extraStatus }: { form: OptionForm; saving: boolean; onSave: () => void; extraStatus?: ReactNode }) {
  const [resetOpen, setResetOpen] = useState(false);
  return (
    <div className={`kbq-s-actions${form.dirty ? ' is-dirty' : ''}`}>
      <div className="kbq-s-actions__status" aria-live="polite">
        {form.dirty ? (
          <>
            <span className="kbq-s-dot kbq-s-dot--warn" aria-hidden="true" />
            {form.changedKeys.length} 项未保存 {extraStatus}
          </>
        ) : (
          <span className="kbq-s-muted">无未保存修改</span>
        )}
      </div>
      <div className="kbq-s-actions__btns">
        <button type="button" className="kbq-s-btn" disabled={!form.dirty || saving} onClick={() => setResetOpen(true)}>
          重置
        </button>
        <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={saving} onClick={onSave}>
          {saving ? '保存中…' : '保存设置'}
        </button>
      </div>
      <ConfirmDialog
        open={resetOpen}
        title="放弃未保存的修改？"
        body={`将撤销本页 ${form.changedKeys.length} 项修改，恢复为最后一次加载/保存的值。`}
        confirmLabel="放弃修改"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={() => {
          form.reset();
          setResetOpen(false);
        }}
      />
    </div>
  );
}
