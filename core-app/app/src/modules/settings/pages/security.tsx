import { useEffect, useId, useState } from 'react';
import {
  BoolField,
  Callout,
  Card,
  ConfirmDialog,
  Empty,
  Field,
  FormActions,
  Grid,
  JsonField,
  PageHeader,
  SelectField,
  TableWrap,
  TextField,
  ViewToggle,
} from '../ui';
import { collect, parseJson, useOptionForm, v, type OptionForm } from '../useOptionForm';

/* =============================== security/rate-limit =============================== */

const INT32 = 2147483647;
const RL_GROUP = 'ModelRequestRateLimitGroup';

/** 与原版 rate-limit-section.tsx isValidJSON 一致：{ group: [maxRequests>=0, maxSuccess>=1] } */
function rateGroupError(raw: string): string | null {
  if (!raw.trim()) return null;
  const base = v.json(raw, 'object');
  if (base) return base;
  const obj = JSON.parse(raw) as Record<string, unknown>;
  for (const [g, val] of Object.entries(obj)) {
    if (!Array.isArray(val) || val.length !== 2 || typeof val[0] !== 'number' || typeof val[1] !== 'number') return `分组「${g}」必须是 [最大请求数, 最大成功数]`;
    if (!Number.isInteger(val[0]) || !Number.isInteger(val[1])) return `分组「${g}」的值必须是整数`;
    if (val[0] < 0 || val[1] < 1) return `分组「${g}」：最大请求数 ≥ 0，最大成功数 ≥ 1`;
    if (val[0] > INT32 || val[1] > INT32) return `分组「${g}」的值不能超过 ${INT32}`;
  }
  return null;
}

interface GroupRow {
  group: string;
  total: string;
  success: string;
}

function GroupLimitEditor({ form }: { form: OptionForm }) {
  const raw = form.get(RL_GROUP);
  // 以 "[" 开头 = 可视化编辑中的未完成状态（见 commit），不是用户写坏的 JSON
  const draftMarker = raw.trim().startsWith('[');
  const broken = !draftMarker && raw.trim() !== '' && v.json(raw, 'object') !== null;
  const [rows, setRows] = useState<GroupRow[]>([]);
  const [del, setDel] = useState<number | null>(null);
  const [rowErr, setRowErr] = useState<string>('');
  const rowsKey = (rs: GroupRow[]) => JSON.stringify(rs.map((r) => [r.group.trim(), r.total, r.success]));

  // 外部变化（重置 / JSON 视图编辑）时同步；编辑中的未完成状态不回灌
  useEffect(() => {
    if (draftMarker || broken) return;
    const obj = parseJson<Record<string, unknown>>(raw || '{}', {});
    const next = Object.entries(obj).map(([group, val]) => ({ group, total: String(Array.isArray(val) ? val[0] : ''), success: String(Array.isArray(val) ? val[1] : '') }));
    setRows((cur) => (rowsKey(cur) === rowsKey(next) ? cur : next));
    if (!draftMarker) setRowErr('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);

  const commit = (next: GroupRow[]) => {
    setRows(next);
    const names = new Set<string>();
    let err = '';
    for (const r of next) {
      const g = r.group.trim();
      if (!g) err = '分组名不能为空';
      else if (names.has(g)) err = `分组「${g}」重复`;
      else if (!/^\d+$/.test(r.total) || !/^\d+$/.test(r.success)) err = `分组「${g}」的数值必须是非负整数`;
      if (err) break;
      names.add(g);
    }
    setRowErr(err);
    if (err) {
      // 写入数组形式使保存校验失败（不会把半成品当成合法配置保存）
      form.set(RL_GROUP, JSON.stringify(next.map((r) => [r.group, r.total, r.success])));
      return;
    }
    const obj: Record<string, [number, number]> = {};
    for (const r of next) obj[r.group.trim()] = [Number(r.total), Number(r.success)];
    form.set(RL_GROUP, JSON.stringify(obj));
  };
  const upd = (i: number, p: Partial<GroupRow>) => commit(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  if (broken) return <Callout tone="danger" title="JSON 无法解析">请切到 JSON 视图修复后再用可视化编辑。</Callout>;
  return (
    <>
      {rowErr ? (
        <p className="kbq-s-field__error" role="alert">
          {rowErr}
        </p>
      ) : form.errors[RL_GROUP] ? (
        <p className="kbq-s-field__error" role="alert">
          {form.errors[RL_GROUP]}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <Empty title="没有分组级限制" desc="所有分组共用上方的全局限制。" />
      ) : (
        <TableWrap label="分组限流">
          <table className="kbq-s-table">
            <thead>
              <tr>
                <th scope="col">分组</th>
                <th scope="col">最大请求数（含失败，0 = 不限）</th>
                <th scope="col">最大成功数（≥ 1）</th>
                <th scope="col" className="kbq-s-table__actions">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input className="kbq-s-input kbq-s-mono" aria-label={`第 ${i + 1} 行分组名`} value={r.group} onChange={(e) => upd(i, { group: e.target.value })} />
                  </td>
                  <td>
                    <input className="kbq-s-input" inputMode="numeric" aria-label={`${r.group || '该分组'} 最大请求数`} value={r.total} onChange={(e) => upd(i, { total: e.target.value.trim() })} />
                  </td>
                  <td>
                    <input className="kbq-s-input" inputMode="numeric" aria-label={`${r.group || '该分组'} 最大成功数`} value={r.success} onChange={(e) => upd(i, { success: e.target.value.trim() })} />
                  </td>
                  <td className="kbq-s-table__actions">
                    <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" onClick={() => setDel(i)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn" onClick={() => commit([...rows, { group: rows.some((r) => r.group === 'default') ? '' : 'default', total: '0', success: '1000' }])}>
          添加分组限制
        </button>
      </div>
      <ConfirmDialog
        open={del !== null}
        title="删除分组限制？"
        body={<p>分组「{del !== null ? rows[del]?.group : ''}」将改用全局限制。保存后生效。</p>}
        confirmLabel="删除"
        danger
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (del !== null) commit(rows.filter((_, j) => j !== del));
          setDel(null);
        }}
      />
    </>
  );
}

export function SecurityRateLimit() {
  const form = useOptionForm({
    id: 'security/rate-limit',
    keys: ['ModelRequestRateLimitEnabled', 'ModelRequestRateLimitDurationMinutes', 'ModelRequestRateLimitCount', 'ModelRequestRateLimitSuccessCount', RL_GROUP],
    defaults: {
      ModelRequestRateLimitEnabled: 'false',
      ModelRequestRateLimitDurationMinutes: '1',
      ModelRequestRateLimitCount: '0',
      ModelRequestRateLimitSuccessCount: '1000',
      [RL_GROUP]: '{}',
    },
    validate: (x) =>
      collect([
        ['ModelRequestRateLimitDurationMinutes', v.int(x.ModelRequestRateLimitDurationMinutes, { min: 0 })],
        ['ModelRequestRateLimitCount', v.int(x.ModelRequestRateLimitCount, { min: 0, max: 100000000 })],
        ['ModelRequestRateLimitSuccessCount', v.int(x.ModelRequestRateLimitSuccessCount, { min: 1, max: 100000000 })],
        [RL_GROUP, rateGroupError(x[RL_GROUP])],
      ]),
    normalize: (x) => ({ ...x, [RL_GROUP]: x[RL_GROUP].trim() ? JSON.stringify(JSON.parse(x[RL_GROUP])) : '{}' }),
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const on = form.bool('ModelRequestRateLimitEnabled');
  return (
    <div className="kbq-s-page">
      <PageHeader title="速率限制" desc="按用户限制模型请求频率。Web / API 路由的全局限流由环境变量控制，仍可能返回 429。" />
      <Card title="全局限制">
        <BoolField form={form} k="ModelRequestRateLimitEnabled" label="启用模型请求限流" />
        <Grid cols={3}>
          <TextField form={form} k="ModelRequestRateLimitDurationMinutes" label="统计周期" type="number" suffix="分钟" disabled={!on} />
          <TextField form={form} k="ModelRequestRateLimitCount" label="最大请求数" type="number" suffix="次" hint="含失败请求；0 = 不限" disabled={!on} />
          <TextField form={form} k="ModelRequestRateLimitSuccessCount" label="最大成功数" type="number" suffix="次" hint="仅计成功请求；≥ 1" disabled={!on} />
        </Grid>
      </Card>
      <Card title="分组限制" desc="分组配置覆盖全局限制，共用同一统计周期。" aside={<ViewToggle value={view} onChange={setView} />}>
        {view === 'visual' ? (
          <GroupLimitEditor form={form} />
        ) : (
          <JsonField form={form} k={RL_GROUP} label="分组限流 JSON" rows={8} example={'{\n  "default": [200, 100],\n  "vip": [0, 1000]\n}'} hint={`{"分组名": [最大请求数, 最大成功数]}；最大请求数 ≥ 0，最大成功数 ≥ 1，均 ≤ ${INT32}`} />
        )}
      </Card>
      <FormActions form={form} saveLabel="保存限流设置" />
    </div>
  );
}

/* =============================== security/ssrf =============================== */

const FS = 'fetch_setting.';

/** 存储为 JSON 字符串数组；编辑为多行/逗号文本（本地保留输入中的换行） */
function ListText({
  form,
  k,
  label,
  hint,
  sep,
  placeholder,
  disabled,
}: {
  form: OptionForm;
  k: string;
  label: string;
  hint: string;
  sep: '\n' | ',';
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const stored = form.get(k);
  const toText = (raw: string) => {
    const arr = parseJson<unknown>(raw || '[]', []);
    return Array.isArray(arr) ? arr.map(String).join(sep === ',' ? ', ' : '\n') : '';
  };
  const toJson = (text: string) =>
    JSON.stringify(
      text
        .split(sep === ',' ? /[,，\s]+/ : '\n')
        .map((s) => s.trim())
        .filter(Boolean),
    );
  const [text, setText] = useState(() => toText(stored));
  useEffect(() => {
    // 仅当存储值与当前文本语义不同（重置/外部修改）时才覆盖，避免吞掉正在输入的换行
    setText((t) => (toJson(t) === toJson(toText(stored)) ? t : toText(stored)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);
  const err = form.errors[k];
  const n = parseJson<unknown[]>(stored || '[]', []).length;
  return (
    <Field label={`${label}（${n}）`} hint={hint} error={err} htmlFor={id} wide optKey={k}>
      <textarea
        id={id}
        className="kbq-s-textarea kbq-s-mono"
        rows={sep === ',' ? 2 : 5}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        spellCheck={false}
        aria-invalid={err ? true : undefined}
        onChange={(e) => {
          setText(e.target.value);
          form.set(k, toJson(e.target.value));
        }}
      />
    </Field>
  );
}

const DOMAIN_RE = /^(\*\.)?([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
function ipOk(s: string): boolean {
  const [addr, mask, extra] = s.split('/');
  if (extra !== undefined) return false;
  if (IPV4.test(addr)) return mask === undefined || (/^\d+$/.test(mask) && Number(mask) <= 32);
  if (/^[0-9a-fA-F:]+$/.test(addr) && addr.includes(':')) return mask === undefined || (/^\d+$/.test(mask) && Number(mask) <= 128);
  return false;
}
function portOk(s: string): boolean {
  const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(s);
  if (!m) return false;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  return a >= 1 && b <= 65535 && a <= b;
}
function listErr(raw: string, ok: (s: string) => boolean, what: string): string | null {
  const base = v.json(raw || '[]', 'array');
  if (base) return base;
  const bad = (JSON.parse(raw || '[]') as unknown[]).map(String).filter((s) => !ok(s));
  return bad.length ? `无效${what}：${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ' …' : ''}` : null;
}

export function SecuritySsrf() {
  const form = useOptionForm({
    id: 'security/ssrf',
    keys: [`${FS}enable_ssrf_protection`, `${FS}allow_private_ip`, `${FS}domain_filter_mode`, `${FS}domain_list`, `${FS}ip_filter_mode`, `${FS}ip_list`, `${FS}allowed_ports`, `${FS}apply_ip_filter_for_domain`],
    defaults: {
      [`${FS}enable_ssrf_protection`]: 'true',
      [`${FS}allow_private_ip`]: 'false',
      [`${FS}domain_filter_mode`]: 'false',
      [`${FS}domain_list`]: '[]',
      [`${FS}ip_filter_mode`]: 'false',
      [`${FS}ip_list`]: '[]',
      [`${FS}allowed_ports`]: '["80","443","8080","8443"]',
      [`${FS}apply_ip_filter_for_domain`]: 'true',
    },
    validate: (x) =>
      collect([
        [`${FS}domain_list`, listErr(x[`${FS}domain_list`], (s) => DOMAIN_RE.test(s), '域名')],
        [`${FS}ip_list`, listErr(x[`${FS}ip_list`], ipOk, ' IP/CIDR')],
        [`${FS}allowed_ports`, listErr(x[`${FS}allowed_ports`], portOk, '端口（1–65535，或范围如 8000-9000）')],
      ]),
    normalize: (x) => {
      const arr = (k: string) => JSON.stringify((parseJson<unknown[]>(x[k] || '[]', []) as unknown[]).map(String));
      return { ...x, [`${FS}domain_list`]: arr(`${FS}domain_list`), [`${FS}ip_list`]: arr(`${FS}ip_list`), [`${FS}allowed_ports`]: arr(`${FS}allowed_ports`) };
    },
  });
  const on = form.bool(`${FS}enable_ssrf_protection`);
  const domWhite = form.get(`${FS}domain_filter_mode`) === 'true';
  const ipWhite = form.get(`${FS}ip_filter_mode`) === 'true';
  const domEmpty = parseJson<unknown[]>(form.get(`${FS}domain_list`) || '[]', []).length === 0;
  const ipEmpty = parseJson<unknown[]>(form.get(`${FS}ip_list`) || '[]', []).length === 0;
  const modes = (noun: string) => [
    { value: 'false', label: `黑名单（拦截列表中的${noun}）` },
    { value: 'true', label: `白名单（仅允许列表中的${noun}）` },
  ];

  return (
    <div className="kbq-s-page">
      <PageHeader title="SSRF 防护" desc="限制服务端代为访问的地址（图片 / 文件 URL、Webhook 等），防止被用来探测内网。" />
      {!on ? (
        <Callout tone="danger" title="SSRF 防护已关闭">
          服务器可能被诱导访问内网地址或云厂商元数据服务（如 169.254.169.254）。
        </Callout>
      ) : null}
      {on && ((domWhite && domEmpty) || (ipWhite && ipEmpty)) ? (
        <Callout tone="warning" title="白名单为空">
          白名单模式下列表为空会拒绝所有{domWhite && domEmpty ? '域名' : ' IP'}请求。
        </Callout>
      ) : null}
      <Card title="基础">
        <BoolField form={form} k={`${FS}enable_ssrf_protection`} label="启用 SSRF 防护" desc="防止服务端请求伪造攻击" />
        <BoolField form={form} k={`${FS}allow_private_ip`} label="允许访问私有 IP" desc="10.0.0.0/8、172.16.0.0/12、192.168.0.0/16 等" disabled={!on} />
        <BoolField form={form} k={`${FS}apply_ip_filter_for_domain`} label="对域名解析结果应用 IP 过滤" desc="实验性：域名解析出的 IP 也要通过 IP 规则" disabled={!on} />
      </Card>
      <Card title="域名过滤">
        <SelectField form={form} k={`${FS}domain_filter_mode`} label="过滤模式" options={modes('域名')} />
        <ListText form={form} k={`${FS}domain_list`} label={`域名${domWhite ? '白' : '黑'}名单`} hint="每行一个，支持 *.example.com 通配" sep={'\n'} placeholder={'example.com\n*.blocked-site.com'} disabled={!on} />
      </Card>
      <Card title="IP 过滤">
        <SelectField form={form} k={`${FS}ip_filter_mode`} label="过滤模式" options={modes(' IP')} />
        <ListText form={form} k={`${FS}ip_list`} label={`IP ${ipWhite ? '白' : '黑'}名单`} hint="每行一个 IP 或 CIDR" sep={'\n'} placeholder={'192.168.1.1\n10.0.0.0/8'} disabled={!on} />
      </Card>
      <Card title="端口">
        <ListText form={form} k={`${FS}allowed_ports`} label="允许的端口" hint="逗号分隔，支持范围如 8000-9000；留空 = 所有端口" sep="," placeholder="80, 443, 8080, 8443" disabled={!on} />
      </Card>
      <FormActions form={form} saveLabel="保存 SSRF 设置" />
    </div>
  );
}

/* =============================== security/token-limits =============================== */

export function SecurityTokenLimits() {
  const form = useOptionForm({
    id: 'security/token-limits',
    keys: ['token_setting.max_user_tokens'],
    defaults: { 'token_setting.max_user_tokens': '1000' },
    validate: (x) => collect([['token_setting.max_user_tokens', v.int(x['token_setting.max_user_tokens'], { min: 1, max: INT32 })]]),
  });
  return (
    <div className="kbq-s-page">
      <PageHeader title="令牌限制" desc="限制每个用户可创建的 API 令牌数量。" />
      <Card>
        <TextField form={form} k="token_setting.max_user_tokens" label="每用户最大令牌数" type="number" suffix="个" hint="≥ 1；已超出的用户不会被删除令牌，但无法再新建" />
      </Card>
      <FormActions form={form} />
    </div>
  );
}
