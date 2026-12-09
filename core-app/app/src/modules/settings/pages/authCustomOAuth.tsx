import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { useSettings } from '../context';
import type { CustomOAuthProvider } from '../types';
import { Badge, Callout, Card, ConfirmDialog, CopyField, Empty, Field, Grid, Modal, PageHeader, Skeleton, Switch, TableWrap } from '../ui';
import { oauthCallbackUrl } from './auth';

/* 与原版 rc.52 auth/custom-oauth/types.ts 的预设一致（端点为相对路径，需拼接基础地址） */
const PRESETS = [
  { key: 'github-enterprise', name: 'GitHub Enterprise', icon: 'github', authorization_endpoint: '/login/oauth/authorize', token_endpoint: '/login/oauth/access_token', user_info_endpoint: '/api/v3/user', scopes: 'user:email', user_id_field: 'id', username_field: 'login', display_name_field: 'name', email_field: 'email' },
  { key: 'gitlab', name: 'GitLab', icon: 'gitlab', authorization_endpoint: '/oauth/authorize', token_endpoint: '/oauth/token', user_info_endpoint: '/api/v4/user', scopes: 'openid profile email', user_id_field: 'id', username_field: 'username', display_name_field: 'name', email_field: 'email' },
  { key: 'gitea', name: 'Gitea', icon: 'gitea', authorization_endpoint: '/login/oauth/authorize', token_endpoint: '/login/oauth/access_token', user_info_endpoint: '/api/v1/user', scopes: 'openid profile email', user_id_field: 'id', username_field: 'login', display_name_field: 'full_name', email_field: 'email' },
  { key: 'nextcloud', name: 'Nextcloud', icon: 'nextcloud', authorization_endpoint: '/apps/oauth2/authorize', token_endpoint: '/apps/oauth2/api/v1/token', user_info_endpoint: '/ocs/v2.php/cloud/user?format=json', scopes: 'openid profile email', user_id_field: 'ocs.data.id', username_field: 'ocs.data.id', display_name_field: 'ocs.data.displayname', email_field: 'ocs.data.email' },
  { key: 'keycloak', name: 'Keycloak', icon: 'keycloak', authorization_endpoint: '/realms/{realm}/protocol/openid-connect/auth', token_endpoint: '/realms/{realm}/protocol/openid-connect/token', user_info_endpoint: '/realms/{realm}/protocol/openid-connect/userinfo', scopes: 'openid profile email', user_id_field: 'sub', username_field: 'preferred_username', display_name_field: 'name', email_field: 'email' },
  { key: 'authentik', name: 'Authentik', icon: 'authentik', authorization_endpoint: '/application/o/authorize/', token_endpoint: '/application/o/token/', user_info_endpoint: '/application/o/userinfo/', scopes: 'openid profile email', user_id_field: 'sub', username_field: 'preferred_username', display_name_field: 'name', email_field: 'email' },
  { key: 'ory', name: 'ORY Hydra', icon: 'openid', authorization_endpoint: '/oauth2/auth', token_endpoint: '/oauth2/token', user_info_endpoint: '/userinfo', scopes: 'openid profile email', user_id_field: 'sub', username_field: 'preferred_username', display_name_field: 'name', email_field: 'email' },
] as const;

const POLICY_TEMPLATES: Record<string, { label: string; policy: string; message: string }> = {
  level: {
    label: '信任等级 ≥ 2 且账号活跃',
    policy: JSON.stringify({ logic: 'and', conditions: [{ field: 'trust_level', op: 'gte', value: 2 }, { field: 'active', op: 'eq', value: true }] }, null, 2),
    message: '需要等级 {{required}}，你当前的等级为 {{current}}（字段：{{field}}）。',
  },
  org: {
    label: '指定组织或角色',
    policy: JSON.stringify({ logic: 'or', conditions: [{ field: 'org', op: 'eq', value: 'core' }, { field: 'roles', op: 'contains', value: 'admin' }] }, null, 2),
    message: '仅允许指定组织或角色访问。组织：{{current.org}}；角色：{{current.roles}}。',
  },
};

const AUTH_STYLES = [
  { value: 0, label: '自动检测' },
  { value: 1, label: '参数（放在请求体）' },
  { value: 2, label: 'Header（Basic Auth）' },
];

const EMPTY: CustomOAuthProvider = {
  id: 0,
  name: '',
  slug: '',
  icon: '',
  enabled: true,
  client_id: '',
  client_secret: '',
  has_secret: false,
  authorization_endpoint: '',
  token_endpoint: '',
  user_info_endpoint: '',
  scopes: '',
  user_id_field: '',
  username_field: '',
  display_name_field: '',
  email_field: '',
  well_known: '',
  auth_style: 0,
  access_policy: '',
  access_denied_message: '',
};

type Errs = Partial<Record<keyof CustomOAuthProvider, string>>;

const isUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

/** 与原版 zod schema 对齐，另加 URL / JSON 格式检查 */
function validateProvider(p: CustomOAuthProvider, all: CustomOAuthProvider[]): Errs {
  const e: Errs = {};
  if (!p.name.trim()) e.name = '名称必填';
  if (!p.slug.trim()) e.slug = '标识必填';
  else if (!/^[a-z0-9-]+$/.test(p.slug)) e.slug = '只能包含小写字母、数字和连字符';
  else if (all.some((o) => o.slug === p.slug && o.id !== p.id)) e.slug = '该标识已被其他提供商使用';
  if (!p.client_id.trim()) e.client_id = 'Client ID 必填';
  for (const k of ['authorization_endpoint', 'token_endpoint', 'user_info_endpoint'] as const) {
    if (!p[k].trim()) e[k] = '必填';
    else if (!isUrl(p[k].trim())) e[k] = '必须是完整的 http(s) 地址';
  }
  if (p.well_known.trim() && !isUrl(p.well_known.trim())) e.well_known = '必须是完整的 http(s) 地址';
  if (!p.user_id_field.trim()) e.user_id_field = '用户 ID 字段必填';
  if (p.access_policy.trim()) {
    try {
      const j: unknown = JSON.parse(p.access_policy);
      if (!j || typeof j !== 'object' || Array.isArray(j)) e.access_policy = '访问策略必须是 JSON 对象';
    } catch {
      e.access_policy = 'JSON 语法错误';
    }
  }
  return e;
}

export function AuthCustomOAuth() {
  const { adapter, toast, options } = useSettings();
  const server = options.ServerAddress ?? '';
  const [list, setList] = useState<CustomOAuthProvider[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<CustomOAuthProvider | null>(null);
  const [deleting, setDeleting] = useState<CustomOAuthProvider | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    setList(null);
    try {
      setList(await adapter.listCustomOAuth());
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    }
  }, [adapter]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (p: CustomOAuthProvider) => {
    setBusy(true);
    try {
      const saved = await adapter.saveCustomOAuth({ ...p, enabled: !p.enabled, client_secret: '' });
      setList((l) => (l ?? []).map((x) => (x.id === p.id ? saved : x)));
      toast(`${adapter.mode === 'demo' ? '演示模式：' : ''}已${saved.enabled ? '启用' : '停用'}「${p.name}」`, 'success');
    } catch (e) {
      toast(`操作失败：${e instanceof Error ? e.message : ''}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await adapter.deleteCustomOAuth(deleting.id);
      setList((l) => (l ?? []).filter((x) => x.id !== deleting.id));
      toast(`${adapter.mode === 'demo' ? '演示模式：' : ''}已删除「${deleting.name}」`, 'success');
      setDeleting(null);
    } catch (e) {
      toast(`删除失败：${e instanceof Error ? e.message : ''}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const callbackPattern = oauthCallbackUrl(server, '{slug}');

  return (
    <div className="kbq-s-page">
      <PageHeader title="自定义 OAuth" desc="接入任意 OAuth 2.0 / OIDC 提供商。启用的提供商会出现在登录页，回调走 /oauth/{slug}。">
        <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => setEditing({ ...EMPTY })} disabled={list === null}>
          新增提供商
        </button>
      </PageHeader>

      <Callout tone="info" title="回调地址格式">
        在第三方平台登记应用时使用：<code className="kbq-s-code">{callbackPattern}</code>
      </Callout>

      <Card title="提供商列表" aside={<button type="button" className="kbq-s-btn kbq-s-btn--ghost" onClick={() => void load()}>刷新</button>}>
        {error ? (
          <div className="kbq-s-errorbox" role="alert">
            <p>无法加载自定义 OAuth 提供商：{error}</p>
            <button type="button" className="kbq-s-btn" onClick={() => void load()}>
              重试
            </button>
          </div>
        ) : list === null ? (
          <Skeleton rows={3} />
        ) : list.length === 0 ? (
          <Empty
            title="还没有自定义提供商"
            desc="可从 GitLab、Keycloak、Authentik 等预设开始。"
            action={
              <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => setEditing({ ...EMPTY })}>
                新增提供商
              </button>
            }
          />
        ) : (
          <TableWrap label="自定义 OAuth 提供商">
            <table className="kbq-s-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">标识</th>
                  <th scope="col">状态</th>
                  <th scope="col">Client Secret</th>
                  <th scope="col">回调地址</th>
                  <th scope="col" className="kbq-s-table__act">操作</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id}>
                    <td data-label="名称">{p.name}</td>
                    <td data-label="标识" className="kbq-s-mono">{p.slug}</td>
                    <td data-label="状态">{p.enabled ? <Badge tone="ok">已启用</Badge> : <Badge>已停用</Badge>}</td>
                    <td data-label="Client Secret">{p.has_secret ? <Badge tone="ok">已配置</Badge> : <Badge>未知/未配置</Badge>}</td>
                    <td data-label="回调地址" className="kbq-s-mono kbq-s-ellipsis" title={oauthCallbackUrl(server, p.slug)}>
                      {oauthCallbackUrl(server, p.slug)}
                    </td>
                    <td className="kbq-s-table__act">
                      <span className="kbq-s-rowbtns">
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm" disabled={busy} onClick={() => void toggle(p)}>
                          {p.enabled ? '停用' : '启用'}
                        </button>
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => setEditing({ ...p, client_secret: '' })}>
                          编辑
                        </button>
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" onClick={() => setDeleting(p)}>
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
      </Card>

      {editing ? (
        <ProviderDialog
          initial={editing}
          all={list ?? []}
          server={server}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            setList((l) => {
              const cur = l ?? [];
              return cur.some((x) => x.id === p.id) ? cur.map((x) => (x.id === p.id ? p : x)) : [...cur, p];
            });
            setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title="删除自定义 OAuth 提供商？"
        danger
        busy={busy}
        confirmLabel="删除"
        requireText={deleting?.slug}
        body={
          <p>
            删除「{deleting?.name}」后，登录页不再显示该入口，已通过它绑定的用户将无法再用它登录。此操作不可撤销。
          </p>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => void doDelete()}
      />
    </div>
  );
}

/* ------------------------------ 编辑弹窗 ------------------------------ */

function ProviderDialog({
  initial,
  all,
  server,
  onClose,
  onSaved,
}: {
  initial: CustomOAuthProvider;
  all: CustomOAuthProvider[];
  server: string;
  onClose: () => void;
  onSaved: (p: CustomOAuthProvider) => void;
}) {
  const { adapter, toast, setDirty } = useSettings();
  const [p, setP] = useState<CustomOAuthProvider>(initial);
  const [errs, setErrs] = useState<Errs>({});
  const [saving, setSaving] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [presetKey, setPresetKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const isEdit = initial.id > 0;
  const dirty = JSON.stringify(p) !== JSON.stringify(initial);
  // 接入壳层的未保存守卫（切换设置页 / 关闭标签页时提示）
  useEffect(() => {
    setDirty('auth/custom-oauth/dialog', dirty);
    return () => setDirty('auth/custom-oauth/dialog', false);
  }, [dirty, setDirty]);

  const set = <K extends keyof CustomOAuthProvider>(k: K, val: CustomOAuthProvider[K]) => {
    setP((x) => ({ ...x, [k]: val }));
    setErrs((e) => {
      if (!e[k]) return e;
      const n = { ...e };
      delete n[k];
      return n;
    });
  };

  const applyPreset = () => {
    const pr = PRESETS.find((x) => x.key === presetKey);
    if (!pr) return;
    const base = baseUrl.trim().replace(/\/+$/, '');
    if (!isUrl(base)) {
      toast('请先填写提供商的基础地址，例如 https://gitlab.example.com', 'error');
      return;
    }
    setP((x) => ({
      ...x,
      name: x.name || pr.name,
      slug: x.slug || pr.key,
      icon: pr.icon,
      authorization_endpoint: base + pr.authorization_endpoint,
      token_endpoint: base + pr.token_endpoint,
      user_info_endpoint: base + pr.user_info_endpoint,
      scopes: pr.scopes,
      user_id_field: pr.user_id_field,
      username_field: pr.username_field,
      display_name_field: pr.display_name_field,
      email_field: pr.email_field,
    }));
    toast(pr.key === 'keycloak' ? '已填入预设；请把端点中的 {realm} 替换为实际 Realm' : `已填入 ${pr.name} 预设`, 'info');
  };

  const discover = async () => {
    const url = p.well_known.trim();
    if (!isUrl(url)) {
      setErrs((e) => ({ ...e, well_known: '请填写完整的 Well-Known 地址' }));
      return;
    }
    setDiscovering(true);
    try {
      const d = await adapter.discoverOidc(url);
      if (!d.authorization_endpoint && !d.token_endpoint) throw new Error('发现文档中没有端点信息');
      setP((x) => ({
        ...x,
        authorization_endpoint: d.authorization_endpoint || x.authorization_endpoint,
        token_endpoint: d.token_endpoint || x.token_endpoint,
        user_info_endpoint: d.userinfo_endpoint || x.user_info_endpoint,
        scopes: x.scopes || (d.scopes_supported ?? []).filter((s) => ['openid', 'profile', 'email'].includes(s)).join(' '),
        user_id_field: x.user_id_field || 'sub',
      }));
      toast('已从发现文档填入端点', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'OIDC 发现失败', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const save = async () => {
    const e = validateProvider(p, all);
    setErrs(e);
    if (Object.keys(e).length) {
      toast(`有 ${Object.keys(e).length} 项未通过校验`, 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await adapter.saveCustomOAuth({ ...p, slug: p.slug.trim(), name: p.name.trim() });
      toast(`${adapter.mode === 'demo' ? '演示模式：已在本地' : '已'}${isEdit ? '更新' : '创建'}「${saved.name}」`, 'success');
      onSaved(saved);
    } catch (err) {
      toast(`保存失败：${err instanceof Error ? err.message : ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  const txt = (k: keyof CustomOAuthProvider, label: string, opt: { hint?: ReactNode; placeholder?: string; mono?: boolean; wide?: boolean } = {}) => (
    <PField label={label} hint={opt.hint} error={errs[k]} wide={opt.wide}>
      {(id, desc) => (
        <input
          id={id}
          className={`kbq-s-input${opt.mono ? ' kbq-s-mono' : ''}`}
          value={String(p[k] ?? '')}
          placeholder={opt.placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={errs[k] ? true : undefined}
          aria-describedby={desc}
          onChange={(e) => set(k, e.target.value as never)}
        />
      )}
    </PField>
  );

  return (
    <>
      <Modal
        open
        size="lg"
        title={isEdit ? `编辑提供商：${initial.name}` : '新增自定义 OAuth 提供商'}
        onClose={requestClose}
        footer={
          <>
            <button type="button" className="kbq-s-btn" onClick={requestClose}>
              取消
            </button>
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={saving} onClick={() => void save()}>
              {saving ? '保存中…' : isEdit ? '保存修改' : '创建'}
            </button>
          </>
        }
      >
        <div className="kbq-s-stack">
          {!isEdit ? (
            <section className="kbq-s-subcard" aria-label="从预设开始">
              <p className="kbq-s-subcard__title">从预设开始（可选）</p>
              <Grid>
                <PField label="预设">
                  {(id) => (
                    <select id={id} className="kbq-s-select" value={presetKey} onChange={(e) => setPresetKey(e.target.value)}>
                      <option value="">不使用预设</option>
                      {PRESETS.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  )}
                </PField>
                <PField label="提供商基础地址">
                  {(id) => <input id={id} className="kbq-s-input" type="url" value={baseUrl} placeholder="https://gitlab.example.com" onChange={(e) => setBaseUrl(e.target.value)} />}
                </PField>
              </Grid>
              <button type="button" className="kbq-s-btn" disabled={!presetKey} onClick={applyPreset}>
                填入预设
              </button>
            </section>
          ) : null}

          <Grid>
            {txt('name', '显示名称', { placeholder: '例如：公司 GitLab' })}
            {txt('slug', '标识（slug）', { hint: '小写字母、数字、连字符；用于回调路径', mono: true })}
            {txt('icon', '图标', { hint: '图标名或图片 URL，可留空' })}
          </Grid>
          <Switch label="启用" desc="启用后出现在登录页" checked={p.enabled} onChange={(b) => set('enabled', b)} />
          <CopyField label="本提供商的回调地址" value={oauthCallbackUrl(server, p.slug.trim() || '{slug}')} />

          <Grid>
            {txt('client_id', 'Client ID', { mono: true })}
            <PField
              label={
                <>
                  Client Secret {isEdit ? p.has_secret ? <Badge tone="ok">已配置</Badge> : <Badge>状态未知</Badge> : null}
                </>
              }
              hint={isEdit ? '只写字段：不会回显已保存的值。留空 = 保持不变。' : '只写字段：保存后不会再回显。'}
            >
              {(id, desc) => (
                <input
                  id={id}
                  className="kbq-s-input kbq-s-mono"
                  type="password"
                  autoComplete="new-password"
                  value={p.client_secret ?? ''}
                  placeholder={isEdit ? '••••••••（留空不修改）' : ''}
                  aria-describedby={desc}
                  onChange={(e) => set('client_secret', e.target.value)}
                />
              )}
            </PField>
          </Grid>

          <section className="kbq-s-subcard" aria-label="端点">
            <p className="kbq-s-subcard__title">端点</p>
            <div className="kbq-s-inlineform">
              {txt('well_known', 'Well-Known URL（OIDC 可选）', { placeholder: 'https://sso.example.com/.well-known/openid-configuration', wide: true, mono: true })}
              <button type="button" className="kbq-s-btn" disabled={discovering} onClick={() => void discover()}>
                {discovering ? '发现中…' : '自动发现'}
              </button>
            </div>
            <p className="kbq-s-muted kbq-s-small">发现文档由后端代为请求；演示模式不会访问外部地址。</p>
            {txt('authorization_endpoint', 'Authorization 端点', { wide: true, mono: true })}
            {txt('token_endpoint', 'Token 端点', { wide: true, mono: true })}
            {txt('user_info_endpoint', 'UserInfo 端点', { wide: true, mono: true })}
            <Grid>
              {txt('scopes', 'Scopes', { placeholder: 'openid profile email', hint: '空格分隔' })}
              <PField label="Token 认证方式">
                {(id) => (
                  <select id={id} className="kbq-s-select" value={p.auth_style} onChange={(e) => set('auth_style', Number(e.target.value))}>
                    {AUTH_STYLES.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </PField>
            </Grid>
          </section>

          <section className="kbq-s-subcard" aria-label="用户字段映射">
            <p className="kbq-s-subcard__title">用户字段映射</p>
            <p className="kbq-s-muted kbq-s-small">从 UserInfo 响应中取值，支持 a.b.c 形式的嵌套路径。</p>
            <Grid>
              {txt('user_id_field', '用户 ID 字段', { placeholder: 'sub', mono: true })}
              {txt('username_field', '用户名字段', { placeholder: 'preferred_username', mono: true })}
              {txt('display_name_field', '显示名字段', { placeholder: 'name', mono: true })}
              {txt('email_field', '邮箱字段', { placeholder: 'email', mono: true })}
            </Grid>
          </section>

          <section className="kbq-s-subcard" aria-label="访问策略">
            <p className="kbq-s-subcard__title">访问策略（可选）</p>
            <div className="kbq-s-row">
              {Object.entries(POLICY_TEMPLATES).map(([k, t]) => (
                <button
                  key={k}
                  type="button"
                  className="kbq-s-btn kbq-s-btn--sm"
                  onClick={() => setP((x) => ({ ...x, access_policy: t.policy, access_denied_message: x.access_denied_message || t.message }))}
                >
                  模板：{t.label}
                </button>
              ))}
            </div>
            <PField label="策略 JSON" error={errs.access_policy} hint="留空 = 不限制。条件基于 UserInfo 字段。" wide>
              {(id, desc) => (
                <textarea
                  id={id}
                  className="kbq-s-textarea kbq-s-mono"
                  rows={6}
                  spellCheck={false}
                  value={p.access_policy}
                  aria-invalid={errs.access_policy ? true : undefined}
                  aria-describedby={desc}
                  onChange={(e) => set('access_policy', e.target.value)}
                />
              )}
            </PField>
            {txt('access_denied_message', '拒绝访问提示', { wide: true, hint: '可用 {{required}} {{current}} {{field}} 等占位符' })}
          </section>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmClose}
        title="放弃未保存的修改？"
        body="关闭后本次在弹窗中的修改将丢失。"
        confirmLabel="放弃"
        danger
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}
      />
    </>
  );
}

/** 弹窗内的字段：label 关联 + 提示/错误 */
function PField({
  label,
  hint,
  error,
  wide,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  wide?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} wide={wide}>
      {children(id, error ? `${id}-err` : hint ? `${id}-hint` : undefined)}
    </Field>
  );
}
