import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useSettings } from '../context';
import {
  Badge,
  BoolField,
  Callout,
  Card,
  ConfirmDialog,
  Empty,
  Field,
  FormActions,
  Grid,
  JsonField,
  Modal,
  MoveBtns,
  PageHeader,
  Segmented,
  SelectField,
  SettingsLink,
  Skeleton,
  Switch,
  TableWrap,
  TextArea,
  TextField,
  ViewToggle,
  moveItem,
} from '../ui';
import type { AffinityCacheStats } from '../types';
import { collect, parseJson, useOptionForm, v, type Errors } from '../useOptionForm';
import { DecisionPreview } from './policy-decision';

/* ===================================================================
 *  HTTP 状态码规则（与原版 lib/http-status-code-rules 语义一致）
 *  "401, 403, 500-599" → 规范化 "401,403,500-599"
 * =================================================================== */

export function parseStatusRules(raw: string): { ok: boolean; normalized: string; invalid: string[] } {
  const tokens = raw
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const invalid: string[] = [];
  const out: string[] = [];
  for (const t of tokens) {
    const m = /^(\d{3})(?:-(\d{3}))?$/.exec(t);
    if (!m) {
      invalid.push(t);
      continue;
    }
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 100 || b > 599 || a > b) {
      invalid.push(t);
      continue;
    }
    out.push(a === b ? String(a) : `${a}-${b}`);
  }
  return { ok: invalid.length === 0, normalized: out.join(','), invalid };
}

const statusErr = (raw: string) => {
  const p = parseStatusRules(raw);
  return p.ok ? null : `无法识别：${p.invalid.join(', ')}（格式如 401, 429, 500-599）`;
};

/* ===================================================================
 *  会话亲和规则（channel_affinity_setting.rules，JSON 数组，不含 id）
 *  字段来自 rc.52 general/channel-affinity/types.ts
 * =================================================================== */

type KeySourceType = 'context_int' | 'context_string' | 'request_header' | 'gjson';
interface KeySource {
  type: KeySourceType;
  key?: string;
  path?: string;
}
type RuleMode = 'inherit' | 'off' | 'prefer' | 'strict';
interface AffinityRule {
  name: string;
  session_mode?: RuleMode;
  model_regex: string[];
  path_regex: string[];
  user_agent_include?: string[];
  key_sources: KeySource[];
  value_regex?: string;
  ttl_seconds: number;
  skip_retry_on_failure: boolean;
  include_using_group: boolean;
  include_model_name: boolean;
  include_rule_name: boolean;
  param_override_template?: Record<string, unknown> | null;
}

const KEY_SOURCE_TYPES: { value: KeySourceType; label: string }[] = [
  { value: 'gjson', label: 'gjson（请求体 JSON 路径）' },
  { value: 'request_header', label: 'request_header（请求头）' },
  { value: 'context_string', label: 'context_string（上下文字符串）' },
  { value: 'context_int', label: 'context_int（上下文整数）' },
];
const MODE_LABEL: Record<string, string> = { inherit: '继承全局', off: '关闭', prefer: '优先粘滞', strict: '严格粘滞', '': '优先粘滞' };

const CODEX_HEADERS = [
  'Originator', 'Session_id', 'Thread_id', 'Session-Id', 'Thread-Id', 'X-Client-Request-Id', 'User-Agent', 'X-Codex-Beta-Features',
  'X-Codex-Turn-State', 'X-Codex-Turn-Metadata', 'X-Codex-Window-Id', 'X-Codex-Parent-Thread-Id', 'X-OpenAI-Subagent',
  'X-OpenAI-Memgen-Request', 'X-ResponsesAPI-Include-Timing-Metrics', 'X-OpenAI-Internal-Codex-Responses-Lite',
];
const CLAUDE_HEADERS = [
  'X-Stainless-Arch', 'X-Stainless-Lang', 'X-Stainless-Os', 'X-Stainless-Package-Version', 'X-Stainless-Retry-Count', 'X-Stainless-Runtime',
  'X-Stainless-Runtime-Version', 'X-Stainless-Timeout', 'User-Agent', 'X-App', 'Anthropic-Beta', 'Anthropic-Dangerous-Direct-Browser-Access', 'Anthropic-Version',
];
const passHeaders = (h: string[]) => ({ operations: [{ mode: 'pass_headers', value: [...h], keep_origin: true }] });

const TEMPLATES: Record<'codexCli' | 'claudeCli', AffinityRule> = {
  codexCli: {
    name: 'codex cli trace',
    model_regex: ['^gpt-.*$'],
    path_regex: ['/v1/responses'],
    key_sources: [{ type: 'gjson', path: 'prompt_cache_key' }],
    param_override_template: passHeaders(CODEX_HEADERS),
    value_regex: '',
    ttl_seconds: 0,
    skip_retry_on_failure: true,
    include_using_group: true,
    include_model_name: false,
    include_rule_name: true,
  },
  claudeCli: {
    name: 'claude cli trace',
    model_regex: ['^claude-.*$'],
    path_regex: ['/v1/messages'],
    key_sources: [{ type: 'gjson', path: 'metadata.user_id' }],
    param_override_template: passHeaders(CLAUDE_HEADERS),
    value_regex: '',
    ttl_seconds: 0,
    skip_retry_on_failure: true,
    include_using_group: true,
    include_model_name: false,
    include_rule_name: true,
  },
};
const BLANK_RULE: AffinityRule = {
  name: '',
  session_mode: 'inherit',
  model_regex: [],
  path_regex: [],
  key_sources: [{ type: 'gjson', path: '' }],
  value_regex: '',
  ttl_seconds: 0,
  skip_retry_on_failure: false,
  include_using_group: true,
  include_model_name: false,
  include_rule_name: true,
};
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function uniqueName(existing: Set<string>, base: string) {
  const b = base.trim() || 'rule';
  if (!existing.has(b)) return b;
  for (let i = 2; i < 1000; i++) if (!existing.has(`${b}-${i}`)) return `${b}-${i}`;
  return `${b}-${Date.now()}`;
}

function parseRules(raw: string): AffinityRule[] {
  const p = parseJson<unknown>(raw || '[]', []);
  if (!Array.isArray(p)) return [];
  return p
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
    .map((r) => {
      const { id: _id, ...rest } = r;
      void _id;
      return {
        ...clone(BLANK_RULE),
        session_mode: undefined,
        ...(rest as Partial<AffinityRule>),
        model_regex: Array.isArray(rest.model_regex) ? (rest.model_regex as string[]) : [],
        path_regex: Array.isArray(rest.path_regex) ? (rest.path_regex as string[]) : [],
        key_sources: Array.isArray(rest.key_sources) ? (rest.key_sources as KeySource[]) : [],
      } as AffinityRule;
    });
}

const badRegex = (list: string[]) => {
  for (const r of list) {
    try {
      new RegExp(r);
    } catch {
      return r;
    }
  }
  return null;
};

function validateRule(r: AffinityRule, others: AffinityRule[], tplText: string): Errors {
  let tplErr: string | null = null;
  if (tplText.trim()) {
    try {
      const p: unknown = JSON.parse(tplText);
      if (!p || typeof p !== 'object' || Array.isArray(p)) tplErr = '参数覆盖模板必须是 JSON 对象';
    } catch {
      tplErr = '参数覆盖模板不是有效 JSON';
    }
  }
  const validSources = r.key_sources.filter((s) => (s.type === 'gjson' ? s.path?.trim() : s.key?.trim()));
  const br = badRegex([...r.model_regex, ...r.path_regex]);
  let vr: string | null = null;
  if (r.value_regex) {
    try {
      new RegExp(r.value_regex);
    } catch {
      vr = '不是有效的正则表达式';
    }
  }
  return collect([
    ['name', !r.name.trim() ? '规则名称不能为空' : others.some((o) => o.name === r.name.trim()) ? '规则名称已存在' : null],
    ['model_regex', r.model_regex.length === 0 ? '至少填写一条模型正则' : br ? `正则无效：${br}` : null],
    ['key_sources', validSources.length === 0 ? '至少需要一个有效的会话键来源' : null],
    ['value_regex', vr],
    ['ttl_seconds', !Number.isInteger(r.ttl_seconds) || r.ttl_seconds < 0 ? '必须是 ≥ 0 的整数' : null],
    ['param_override_template', tplErr],
  ]);
}

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/* ----------------------------- 规则编辑弹窗 ----------------------------- */

function RuleDialog({
  open,
  initial,
  others,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: AffinityRule | null;
  others: AffinityRule[];
  onClose: () => void;
  onSave: (r: AffinityRule) => void;
}) {
  const [r, setR] = useState<AffinityRule>(clone(BLANK_RULE));
  const [models, setModels] = useState('');
  const [paths, setPaths] = useState('');
  const [uas, setUas] = useState('');
  const [tpl, setTpl] = useState('');
  const [err, setErr] = useState<Errors>({});
  const ids = { m: useId(), p: useId(), u: useId(), t: useId(), ttl: useId(), vr: useId(), n: useId() };

  useEffect(() => {
    if (!open || !initial) return;
    const c = clone(initial);
    setR(c);
    setModels(c.model_regex.join('\n'));
    setPaths(c.path_regex.join('\n'));
    setUas((c.user_agent_include ?? []).join('\n'));
    setTpl(c.param_override_template ? JSON.stringify(c.param_override_template, null, 2) : '');
    setErr({});
  }, [open, initial]);

  const save = () => {
    const next: AffinityRule = {
      ...r,
      name: r.name.trim(),
      model_regex: lines(models),
      path_regex: lines(paths),
      user_agent_include: lines(uas),
      key_sources: r.key_sources.filter((s) => (s.type === 'gjson' ? s.path?.trim() : s.key?.trim())).map((s) => (s.type === 'gjson' ? { type: s.type, path: s.path?.trim() } : { type: s.type, key: s.key?.trim() })),
    };
    const e = validateRule({ ...next, key_sources: r.key_sources }, others, tpl);
    setErr(e);
    if (Object.keys(e).length) return;
    next.param_override_template = tpl.trim() ? (JSON.parse(tpl) as Record<string, unknown>) : null;
    if (!next.user_agent_include?.length) delete next.user_agent_include;
    if (next.session_mode === 'inherit') delete next.session_mode;
    onSave(next);
  };
  const setSrc = (i: number, p: Partial<KeySource>) => setR((x) => ({ ...x, key_sources: x.key_sources.map((s, j) => (j === i ? { ...s, ...p } : s)) }));

  return (
    <Modal
      open={open}
      size="lg"
      title={initial?.name ? `编辑规则：${initial.name}` : '添加会话规则'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="kbq-s-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={save}>
            保存规则
          </button>
        </>
      }
    >
      <div className="kbq-s-stack">
        <Grid>
          <Field label="规则名称" htmlFor={ids.n} error={err.name}>
            <input id={ids.n} className="kbq-s-input" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} aria-invalid={err.name ? true : undefined} />
          </Field>
          <Field label="会话行为" htmlFor="">
            <Segmented
              label="会话行为"
              value={r.session_mode ?? 'inherit'}
              onChange={(x) => setR({ ...r, session_mode: x as RuleMode })}
              options={(['inherit', 'off', 'prefer', 'strict'] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
            />
          </Field>
        </Grid>
        <Grid>
          <Field label="模型正则（每行一条）" htmlFor={ids.m} error={err.model_regex} hint="至少一条，例如 ^claude-.*$">
            <textarea id={ids.m} className="kbq-s-textarea kbq-s-mono" rows={3} value={models} onChange={(e) => setModels(e.target.value)} spellCheck={false} />
          </Field>
          <Field label="路径正则（每行一条，可空）" htmlFor={ids.p} hint="例如 /v1/responses；空 = 所有路径">
            <textarea id={ids.p} className="kbq-s-textarea kbq-s-mono" rows={3} value={paths} onChange={(e) => setPaths(e.target.value)} spellCheck={false} />
          </Field>
        </Grid>
        <Field label="User-Agent 包含（每行一条，可空）" htmlFor={ids.u} hint="任一子串匹配即命中">
          <textarea id={ids.u} className="kbq-s-textarea kbq-s-mono" rows={2} value={uas} onChange={(e) => setUas(e.target.value)} spellCheck={false} />
        </Field>

        <fieldset className="kbq-s-fieldset">
          <legend>会话键来源（按顺序取第一个非空值）</legend>
          {err.key_sources ? (
            <p className="kbq-s-field__error" role="alert">
              {err.key_sources}
            </p>
          ) : null}
          {r.key_sources.map((s, i) => (
            <div key={i} className="kbq-s-row kbq-s-keysrc">
              <select className="kbq-s-select" aria-label={`来源 ${i + 1} 类型`} value={s.type} onChange={(e) => setSrc(i, { type: e.target.value as KeySourceType })}>
                {KEY_SOURCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <input
                className="kbq-s-input kbq-s-mono"
                aria-label={`来源 ${i + 1} ${s.type === 'gjson' ? '路径' : '键名'}`}
                placeholder={s.type === 'gjson' ? '例如 metadata.user_id' : s.type === 'request_header' ? '例如 X-Session-Id' : '上下文键名'}
                value={(s.type === 'gjson' ? s.path : s.key) ?? ''}
                onChange={(e) => setSrc(i, s.type === 'gjson' ? { path: e.target.value } : { key: e.target.value })}
              />
              <MoveBtns index={i} length={r.key_sources.length} label={`来源 ${i + 1}`} onMove={(a, b) => setR({ ...r, key_sources: moveItem(r.key_sources, a, b) })} />
              <button type="button" className="kbq-s-iconbtn" aria-label={`移除来源 ${i + 1}`} onClick={() => setR({ ...r, key_sources: r.key_sources.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button type="button" className="kbq-s-linkbtn" onClick={() => setR({ ...r, key_sources: [...r.key_sources, { type: 'request_header', key: '' }] })}>
            + 添加来源
          </button>
        </fieldset>

        <Grid>
          <Field label="会话值正则（可空）" htmlFor={ids.vr} error={err.value_regex} hint="值不匹配时不建立绑定，例如 ^[-0-9A-Za-z._:]{1,128}$">
            <input id={ids.vr} className="kbq-s-input kbq-s-mono" value={r.value_regex ?? ''} onChange={(e) => setR({ ...r, value_regex: e.target.value })} />
          </Field>
          <Field label="会话有效期（秒）" htmlFor={ids.ttl} error={err.ttl_seconds} hint="0 = 使用全局默认">
            <input id={ids.ttl} className="kbq-s-input" inputMode="numeric" value={String(r.ttl_seconds)} onChange={(e) => setR({ ...r, ttl_seconds: e.target.value.trim() === '' ? 0 : Number(e.target.value) })} />
          </Field>
        </Grid>
        <Switch label="失败时不重试其他渠道" desc="命中会话的请求失败后直接返回，避免会话漂移" checked={r.skip_retry_on_failure} onChange={(b) => setR({ ...r, skip_retry_on_failure: b })} />
        <Switch label="缓存键包含分组" checked={r.include_using_group} onChange={(b) => setR({ ...r, include_using_group: b })} />
        <Switch label="缓存键包含模型名" checked={r.include_model_name} onChange={(b) => setR({ ...r, include_model_name: b })} />
        <Switch label="缓存键包含规则名" desc="关闭后无法按规则统计或清理缓存" checked={r.include_rule_name} onChange={(b) => setR({ ...r, include_rule_name: b })} />
        <Field label="参数覆盖模板（JSON 对象，可空）" htmlFor={ids.t} error={err.param_override_template} hint="命中后对请求应用的覆盖操作，例如透传请求头">
          <textarea id={ids.t} className="kbq-s-textarea kbq-s-mono" rows={6} value={tpl} onChange={(e) => setTpl(e.target.value)} spellCheck={false} />
        </Field>
      </div>
    </Modal>
  );
}

/* ----------------------------- 亲和缓存统计 ----------------------------- */

function useAffinityStats() {
  const { adapter } = useSettings();
  const [stats, setStats] = useState<AffinityCacheStats | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setStats(await adapter.affinityCacheStats());
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [adapter]);
  useEffect(() => {
    void load();
  }, [load]);
  return { stats, error, loading, load };
}

/* =============================== request-policies/routing =============================== */

const AFF = 'channel_affinity_setting.';
const RULES = `${AFF}rules`;

export function PolicyRouting() {
  const { adapter, toast } = useSettings();
  const form = useOptionForm({
    id: 'request-policies/routing',
    keys: ['RetryTimes', 'AutomaticRetryStatusCodes', `${AFF}enabled`, `${AFF}session_mode`, `${AFF}switch_on_success`, `${AFF}keep_on_channel_disabled`, `${AFF}max_entries`, `${AFF}default_ttl_seconds`, RULES],
    defaults: {
      RetryTimes: '0',
      AutomaticRetryStatusCodes: '100-199,300-399,401-407,409-499,500-503,505-523,525-599',
      [`${AFF}enabled`]: 'false',
      [`${AFF}session_mode`]: '',
      [`${AFF}switch_on_success`]: 'true',
      [`${AFF}keep_on_channel_disabled`]: 'false',
      [`${AFF}max_entries`]: '100000',
      [`${AFF}default_ttl_seconds`]: '3600',
      [RULES]: '[]',
    },
    validate: (x) =>
      collect([
        ['RetryTimes', v.int(x.RetryTimes, { min: 0, max: 99 })],
        ['AutomaticRetryStatusCodes', statusErr(x.AutomaticRetryStatusCodes)],
        [`${AFF}session_mode`, ['', 'off', 'prefer', 'strict'].includes(x[`${AFF}session_mode`]) ? null : '取值无效'],
        [`${AFF}max_entries`, v.int(x[`${AFF}max_entries`], { min: 0 })],
        [`${AFF}default_ttl_seconds`, v.int(x[`${AFF}default_ttl_seconds`], { min: 0 })],
        [RULES, v.json(x[RULES] || '[]', 'array')],
      ]),
    normalize: (x) => ({
      ...x,
      AutomaticRetryStatusCodes: parseStatusRules(x.AutomaticRetryStatusCodes).normalized,
      [RULES]: JSON.stringify(parseRules(x[RULES])),
    }),
  });
  const { stats, error: statsErr, loading: statsLoading, load } = useAffinityStats();
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [editing, setEditing] = useState<{ index: number; rule: AffinityRule } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [clearTarget, setClearTarget] = useState<string | null | undefined>(undefined); // undefined=关闭，null=全部
  const [clearing, setClearing] = useState(false);
  const [confirmTpl, setConfirmTpl] = useState(false);

  const enabled = form.bool(`${AFF}enabled`);
  const mode = form.get(`${AFF}session_mode`) || 'prefer';
  const rulesRaw = form.get(RULES);
  const rulesBroken = v.json(rulesRaw || '[]', 'array') !== null;
  const rules = useMemo(() => parseRules(rulesRaw), [rulesRaw]);
  const savedRules = useMemo(() => parseRules(form.initial[RULES] ?? '[]'), [form.initial]);
  const writeRules = (next: AffinityRule[]) => form.set(RULES, JSON.stringify(next, null, 2));
  const retryParsed = parseStatusRules(form.get('AutomaticRetryStatusCodes'));

  const appendTemplates = () => {
    const names = new Set(rules.map((r) => r.name));
    const add = Object.values(TEMPLATES).map((t) => {
      const c = clone(t);
      c.name = uniqueName(names, c.name);
      names.add(c.name);
      return c;
    });
    writeRules([...rules, ...add]);
    toast('已追加 Codex CLI 与 Claude CLI 模板规则（保存后生效）', 'success');
    setConfirmTpl(false);
  };

  const doClear = async () => {
    setClearing(true);
    try {
      await adapter.clearAffinityCache(clearTarget ?? undefined);
      toast(adapter.mode === 'demo' ? '演示：已清空本地模拟的亲和缓存' : clearTarget ? `已清空规则「${clearTarget}」的亲和缓存` : '已清空全部亲和缓存', 'success');
      setClearTarget(undefined);
      void load();
    } catch (e) {
      toast(`清理失败：${e instanceof Error ? e.message : ''}`, 'error');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="路由与重试" desc="会话亲和（同一会话固定走同一渠道，提高上游缓存命中）与失败重试预算。" />

      <Card title="会话默认值" desc="规则可继承或覆盖这些默认值。">
        <BoolField form={form} k={`${AFF}enabled`} label="启用会话亲和" />
        <Field label="全局会话行为" htmlFor="">
          <Segmented
            label="全局会话行为"
            value={mode}
            onChange={(x) => form.set(`${AFF}session_mode`, x)}
            options={[
              { value: 'off', label: '关闭' },
              { value: 'prefer', label: '优先粘滞（渠道不可用时可切换）' },
              { value: 'strict', label: '严格粘滞' },
            ]}
          />
        </Field>
        <BoolField form={form} k={`${AFF}switch_on_success`} label="切换成功后更新会话绑定" desc="后续请求跟随新渠道" disabled={!enabled} />
        <BoolField form={form} k={`${AFF}keep_on_channel_disabled`} label="渠道不可用时保留绑定" desc="关闭则渠道被禁用时移除绑定" disabled={!enabled} />
        <Grid>
          <TextField form={form} k={`${AFF}max_entries`} label="最大缓存会话数" type="number" hint="0 = 不限制" />
          <TextField form={form} k={`${AFF}default_ttl_seconds`} label="默认会话有效期" type="number" suffix="秒" />
        </Grid>
      </Card>

      <Card
        title={`会话规则（${rules.length}）`}
        desc="如何识别一个会话，以及该会话固定在哪个渠道。规则按顺序匹配。"
        aside={<ViewToggle value={view} onChange={setView} />}
      >
        {!enabled ? <Callout tone="warning">会话亲和当前已关闭，规则保存后不会生效。</Callout> : null}
        {view === 'visual' ? (
          <>
            {rulesBroken ? <Callout tone="danger" title="规则 JSON 无法解析">请切到 JSON 视图修复。</Callout> : null}
            <div className="kbq-s-row kbq-s-listbar">
              <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => setEditing({ index: -1, rule: clone(BLANK_RULE) })}>
                添加空白规则
              </button>
              <button type="button" className="kbq-s-btn" onClick={() => setEditing({ index: -1, rule: { ...clone(TEMPLATES.codexCli), name: uniqueName(new Set(rules.map((r) => r.name)), 'codex cli trace') } })}>
                从 Codex CLI 模板
              </button>
              <button type="button" className="kbq-s-btn" onClick={() => setEditing({ index: -1, rule: { ...clone(TEMPLATES.claudeCli), name: uniqueName(new Set(rules.map((r) => r.name)), 'claude cli trace') } })}>
                从 Claude CLI 模板
              </button>
              <button type="button" className="kbq-s-btn" onClick={() => (rules.length ? setConfirmTpl(true) : appendTemplates())}>
                一键填充模板
              </button>
            </div>
            {rules.length === 0 ? (
              <Empty title="还没有会话规则" desc="可以一键填充 CLI 模板，或添加空白规则。" />
            ) : (
              <TableWrap label="会话规则">
                <table className="kbq-s-table">
                  <thead>
                    <tr>
                      <th scope="col">名称</th>
                      <th scope="col">模型 / 路径</th>
                      <th scope="col">会话键来源</th>
                      <th scope="col">行为</th>
                      <th scope="col">有效期</th>
                      <th scope="col">缓存条目</th>
                      <th scope="col" className="kbq-s-table__actions">
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rules.map((r, i) => {
                      const saved = savedRules.some((s) => s.name === r.name);
                      const count = stats?.by_rule_name?.[r.name];
                      return (
                        <tr key={`${r.name}-${i}`}>
                          <td>
                            <strong>{r.name}</strong>
                            {r.skip_retry_on_failure ? <div className="kbq-s-muted kbq-s-small">失败不重试</div> : null}
                          </td>
                          <td>
                            <code className="kbq-s-mono kbq-s-small">{r.model_regex.join(' · ') || '全部模型'}</code>
                            {r.path_regex.length ? <div className="kbq-s-muted kbq-s-small">{r.path_regex.join(' · ')}</div> : null}
                          </td>
                          <td className="kbq-s-small">
                            {r.key_sources.map((s, j) => (
                              <div key={j}>
                                <Badge>{s.type}</Badge> <code className="kbq-s-mono">{s.path ?? s.key}</code>
                              </div>
                            ))}
                          </td>
                          <td>
                            {!enabled ? <Badge>全局关闭</Badge> : r.session_mode && r.session_mode !== 'inherit' ? <Badge tone="accent">{MODE_LABEL[r.session_mode]}</Badge> : <span className="kbq-s-muted">继承（{MODE_LABEL[mode]}）</span>}
                          </td>
                          <td className="kbq-s-num">{r.ttl_seconds > 0 ? `${r.ttl_seconds} 秒` : '全局默认'}</td>
                          <td className="kbq-s-num">{!r.include_rule_name ? '不适用' : count ?? (statsLoading ? '…' : 0)}</td>
                          <td className="kbq-s-table__actions">
                            <MoveBtns index={i} length={rules.length} label={r.name} onMove={(a, b) => writeRules(moveItem(rules, a, b))} />
                            <button type="button" className="kbq-s-linkbtn" onClick={() => setEditing({ index: i, rule: r })}>
                              编辑
                            </button>
                            <button
                              type="button"
                              className="kbq-s-linkbtn"
                              disabled={!saved || !r.include_rule_name}
                              title={!saved ? '请先保存此规则再清理缓存' : !r.include_rule_name ? '缓存键未包含规则名，无法按规则清理' : undefined}
                              onClick={() => setClearTarget(r.name)}
                            >
                              清缓存
                            </button>
                            <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" onClick={() => setDeleting(i)}>
                              删除
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </>
        ) : (
          <JsonField form={form} k={RULES} label="规则 JSON" rows={16} hint="数组；字段见可视化编辑器。保存时会去掉 id 字段。" />
        )}
      </Card>

      <Card
        title="亲和缓存"
        desc="当前内存中的会话绑定。修改规则后旧绑定仍会保留到过期，必要时手动清理。"
        aside={
          <button type="button" className="kbq-s-btn" onClick={() => void load()} disabled={statsLoading}>
            {statsLoading ? '刷新中…' : '刷新'}
          </button>
        }
      >
        {statsLoading && !stats ? (
          <Skeleton rows={3} />
        ) : statsErr ? (
          <Callout tone="danger" title="无法读取缓存统计">
            {statsErr}
          </Callout>
        ) : stats ? (
          <>
            {adapter.mode === 'demo' ? <p className="kbq-s-muted kbq-s-small">演示数据（本地模拟，不代表真实服务器）</p> : null}
            <dl className="kbq-s-kv">
              <dt>状态</dt>
              <dd>{stats.enabled ? '运行中' : '未启用'}</dd>
              <dt>缓存条目</dt>
              <dd className="kbq-s-num">
                {stats.total.toLocaleString()} / {stats.cache_capacity ? stats.cache_capacity.toLocaleString() : '不限'}
              </dd>
              <dt>未归属规则</dt>
              <dd className="kbq-s-num">{stats.unknown.toLocaleString()}</dd>
              <dt>淘汰算法</dt>
              <dd>{stats.cache_algo || '—'}</dd>
            </dl>
            <div className="kbq-s-row">
              <button type="button" className="kbq-s-btn kbq-s-btn--danger" disabled={stats.total === 0} onClick={() => setClearTarget(null)}>
                清空全部亲和缓存
              </button>
            </div>
          </>
        ) : null}
      </Card>

      <Card title="重试预算">
        <Grid>
          <TextField form={form} k="RetryTimes" label="最大重试次数" type="number" hint="不含首次请求，按分组计（0–99）" />
          <TextField
            form={form}
            k="AutomaticRetryStatusCodes"
            label="自动重试状态码"
            placeholder="例如 401, 403, 429, 500-599"
            hint={retryParsed.ok && retryParsed.normalized !== form.get('AutomaticRetryStatusCodes').trim() ? `保存时规范化为：${retryParsed.normalized}` : '2xx、504、524 始终不重试'}
          />
        </Grid>
      </Card>
      <DecisionPreview
        retryTimes={Number(form.get('RetryTimes')) || 0}
        statusRules={retryParsed.normalized}
        affinityEnabled={enabled}
        globalMode={mode}
        rules={rules.map((r) => ({ name: r.name, session_mode: r.session_mode, skip_retry_on_failure: r.skip_retry_on_failure }))}
      />
      <p className="kbq-s-muted kbq-s-small">
        渠道自动禁用与恢复规则见 <SettingsLink to="/system-settings/request-policies/health">请求策略 → 渠道健康</SettingsLink>。
      </p>

      <FormActions form={form} />

      <RuleDialog
        open={editing !== null}
        initial={editing?.rule ?? null}
        others={rules.filter((_, i) => i !== editing?.index)}
        onClose={() => setEditing(null)}
        onSave={(r) => {
          if (!editing) return;
          writeRules(editing.index < 0 ? [...rules, r] : rules.map((x, i) => (i === editing.index ? r : x)));
          setEditing(null);
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="删除会话规则？"
        body={<p>规则「{deleting !== null ? rules[deleting]?.name : ''}」将被移除；保存后生效，已有缓存绑定需另行清理。</p>}
        confirmLabel="删除"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting !== null) writeRules(rules.filter((_, i) => i !== deleting));
          setDeleting(null);
        }}
      />
      <ConfirmDialog
        open={confirmTpl}
        title="追加模板规则？"
        body={<p>将在现有 {rules.length} 条规则后追加 Codex CLI 与 Claude CLI 两条模板（重名会自动加后缀）。</p>}
        confirmLabel="追加"
        onCancel={() => setConfirmTpl(false)}
        onConfirm={appendTemplates}
      />
      <ConfirmDialog
        open={clearTarget !== undefined}
        title={clearTarget ? `清空规则「${clearTarget}」的缓存？` : '清空全部亲和缓存？'}
        body={<p>{clearTarget ? '该规则下的会话绑定会被移除，后续请求重新选择渠道。' : `将移除全部 ${stats?.total ?? 0} 条会话绑定，正在进行的会话会重新选路，上游缓存命中率会短暂下降。`}</p>}
        confirmLabel="清空"
        danger
        requireText={clearTarget ? undefined : '清空'}
        busy={clearing}
        onCancel={() => setClearTarget(undefined)}
        onConfirm={() => void doClear()}
      />
    </div>
  );
}

/* =============================== request-policies/health =============================== */

const MON = 'monitor_setting.';
const TEST_MODES = [
  { value: 'scheduled_all', label: '主动检测全部渠道', desc: '定期检测除手动禁用外的所有渠道，发现故障并自动恢复。' },
  { value: 'auto_ban_only', label: '仅检测开启自动禁用的渠道', desc: '定期只检测启用了「自动禁用」的渠道，不含手动禁用的渠道。' },
  { value: 'passive_recovery', label: '仅检测待恢复渠道', desc: '不检测健康渠道，只复测被自动禁用的渠道，恢复后重新启用。' },
];

export function PolicyHealth() {
  const form = useOptionForm({
    id: 'request-policies/health',
    keys: [
      'AutomaticDisableChannelEnabled',
      'AutomaticEnableChannelEnabled',
      'ChannelDisableThreshold',
      'AutomaticDisableStatusCodes',
      'AutomaticDisableKeywords',
      `${MON}auto_test_channel_enabled`,
      `${MON}auto_test_channel_minutes`,
      `${MON}channel_test_concurrency`,
      `${MON}channel_test_mode`,
    ],
    defaults: {
      AutomaticDisableChannelEnabled: 'false',
      AutomaticEnableChannelEnabled: 'false',
      ChannelDisableThreshold: '',
      AutomaticDisableStatusCodes: '401',
      AutomaticDisableKeywords: '',
      [`${MON}auto_test_channel_enabled`]: 'false',
      [`${MON}auto_test_channel_minutes`]: '10',
      [`${MON}channel_test_concurrency`]: '1',
      [`${MON}channel_test_mode`]: 'scheduled_all',
    },
    validate: (x) =>
      collect([
        ['ChannelDisableThreshold', x.ChannelDisableThreshold.trim() === '' ? null : v.num(x.ChannelDisableThreshold, { min: 0 })],
        ['AutomaticDisableStatusCodes', statusErr(x.AutomaticDisableStatusCodes)],
        [`${MON}auto_test_channel_minutes`, v.int(x[`${MON}auto_test_channel_minutes`], { min: 1 }) && '间隔至少 1 分钟（整数）'],
        [`${MON}channel_test_concurrency`, v.int(x[`${MON}channel_test_concurrency`], { min: 1, max: 32 }) && '并发数需在 1–32 之间'],
        [`${MON}channel_test_mode`, TEST_MODES.some((m) => m.value === x[`${MON}channel_test_mode`]) ? null : '请选择检测模式'],
      ]),
    normalize: (x) => ({
      ...x,
      ChannelDisableThreshold: x.ChannelDisableThreshold.trim(),
      AutomaticDisableKeywords: x.AutomaticDisableKeywords.replaceAll('\r\n', '\n'),
      AutomaticDisableStatusCodes: parseStatusRules(x.AutomaticDisableStatusCodes).normalized,
    }),
  });
  const autoDisable = form.bool('AutomaticDisableChannelEnabled');
  const scheduled = form.bool(`${MON}auto_test_channel_enabled`);
  const modeVal = form.get(`${MON}channel_test_mode`);
  const mode = TEST_MODES.find((m) => m.value === modeVal) ?? TEST_MODES[0];
  const codes = parseStatusRules(form.get('AutomaticDisableStatusCodes'));
  const keywordCount = form.get('AutomaticDisableKeywords').split('\n').filter((s) => s.trim()).length;

  return (
    <div className="kbq-s-page">
      <PageHeader title="渠道健康" desc="渠道失败时自动禁用、定时检测与自动恢复。全局设置，保存后生效。" />
      <Callout tone={autoDisable ? 'info' : 'warning'}>
        {autoDisable ? '渠道自身也需开启「自动禁用」，全局规则才会对其生效。' : '当前设置下，所有渠道都不会被自动禁用。'}
        {form.bool('AutomaticEnableChannelEnabled') && !scheduled ? ' 定时检测已关闭：只有手动批量测试才能恢复被自动禁用的渠道。' : ''}
      </Callout>

      <Card title="定时检测">
        <BoolField form={form} k={`${MON}auto_test_channel_enabled`} label="定时检测渠道" desc="按所选模式在后台定期测试渠道" />
        <SelectField form={form} k={`${MON}channel_test_mode`} label="检测模式" hint={mode.desc} options={TEST_MODES.map(({ value, label }) => ({ value, label }))} />
        <Grid>
          <TextField
            form={form}
            k={`${MON}auto_test_channel_minutes`}
            label="检测间隔"
            type="number"
            suffix="分钟"
            hint={modeVal === 'passive_recovery' ? '多久复测一次被自动禁用的渠道' : '两次定时检测之间的间隔'}
            disabled={!scheduled}
          />
          <TextField form={form} k={`${MON}channel_test_concurrency`} label="检测并发数" type="number" hint="同时测试的渠道数（1–32）" />
        </Grid>
        <BoolField form={form} k="AutomaticEnableChannelEnabled" label="检测成功后自动恢复" desc="定时或批量检测成功时重新启用被自动禁用的渠道；手动禁用的渠道保持禁用" />
      </Card>

      <Card title="自动禁用规则">
        <BoolField form={form} k="AutomaticDisableChannelEnabled" label="失败时自动禁用" desc="对上游请求错误与定时/批量检测应用以下规则" />
        <Grid>
          <TextField
            form={form}
            k="ChannelDisableThreshold"
            label="检测超时阈值"
            type="number"
            suffix="秒"
            hint="检测耗时超过此值时禁用渠道（需全局与渠道均开启自动禁用）；留空 = 不按耗时禁用"
            disabled={!autoDisable}
          />
          <TextField
            form={form}
            k="AutomaticDisableStatusCodes"
            label="触发禁用的状态码"
            placeholder="例如 401, 403, 429, 500-599"
            hint={codes.ok && codes.normalized !== form.get('AutomaticDisableStatusCodes').trim() ? `规范化：${codes.normalized}` : '逗号分隔，支持闭区间'}
            disabled={!autoDisable}
          />
        </Grid>
        <TextArea
          form={form}
          k="AutomaticDisableKeywords"
          label={`失败关键词（${keywordCount} 个）`}
          rows={6}
          mono
          placeholder="每行一个关键词"
          hint="上游错误信息包含任一关键词（不区分大小写）时禁用渠道"
        />
      </Card>
      <p className="kbq-s-muted kbq-s-small">
        重试次数与重试状态码见 <SettingsLink to="/system-settings/request-policies/routing">请求策略 → 路由与重试</SettingsLink>。
      </p>
      <FormActions form={form} />
    </div>
  );
}
