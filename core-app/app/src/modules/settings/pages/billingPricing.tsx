import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettings } from '../context';
import { SettingsApiError, type ModelPricingSnapshot, type PricingValues, type RatioType, type UpstreamChannel, type UpstreamRatiosResult } from '../types';
import { EXPR_KEY, KIND_LABEL, MODE_KEY, PLUGIN_EXPR_KEY, PRICING_KEYS, billingKind, buildPricingChanges, replaceModel, splitPluginKey, valuesByModel, type BillingKind } from './pricing-core';
import { BillingEditor } from './pricing-editor';
import { PricingIssueAlert, UnsetModels, usePricingSnapshot } from './pricing-extra';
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
  PageHeader,
  Segmented,
  Skeleton,
  TableWrap,
  TextField,
  ViewToggle,
} from '../ui';
import { collect, parseJson, useOptionForm, v, type OptionForm } from '../useOptionForm';

/* ------------------------------------------------------------------ */
/* 通用：JSON 映射校验与读写                                              */
/* ------------------------------------------------------------------ */

type NumMap = Record<string, number>;

function numMapError(raw: string, opt: { min?: number } = {}): string | null {
  const e = v.json(raw, 'object');
  if (e || !raw.trim()) return e;
  for (const [k, n] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return `「${k}」的值必须是数字`;
    if (opt.min !== undefined && n < opt.min) return `「${k}」的值不能小于 ${opt.min}`;
  }
  return null;
}

const readMap = (form: OptionForm, k: string): NumMap => parseJson<NumMap>(form.get(k), {});
const pretty = (x: unknown) => JSON.stringify(x, null, 2);
const compact = (raw: string) => {
  if (!raw.trim()) return raw;
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw;
  }
};

/* =============================== billing/model-pricing =============================== */

const RATIO_KEYS = [
  { k: 'ModelRatio', label: '模型倍率', short: '输入', type: 'model_ratio' },
  { k: 'CompletionRatio', label: '补全倍率', short: '输出×', type: 'completion_ratio' },
  { k: 'CacheRatio', label: '缓存读取倍率', short: '缓存读×', type: 'cache_ratio' },
  { k: 'CreateCacheRatio', label: '缓存写入倍率', short: '缓存写×', type: 'create_cache_ratio' },
  { k: 'ImageRatio', label: '图像输入倍率', short: '图像×', type: 'image_ratio' },
  { k: 'AudioRatio', label: '音频输入倍率', short: '音频×', type: 'audio_ratio' },
  { k: 'AudioCompletionRatio', label: '音频输出倍率', short: '音频出×', type: 'audio_completion_ratio' },
  { k: 'ModelPrice', label: '按次价格（USD）', short: '按次 $', type: 'model_price' },
] as const;
type RatioKey = (typeof RATIO_KEYS)[number]['k'];
const TYPE_TO_KEY: Partial<Record<RatioType, RatioKey>> = Object.fromEntries(RATIO_KEYS.map((r) => [r.type, r.k]));

const OTHER_KEYS = ['ExposeRatioEnabled', 'tool_price_setting.prices'] as const;
const pickPricing = (src: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(PRICING_KEYS.map((k) => [k, src[k] || '{}']));

/** billing_setting.* 三张表：值必须是字符串（模式 / 表达式），插件表键为 插件::模型 */
function stringMapError(raw: string, key: string): string | null {
  const e = v.json(raw, 'object');
  if (e || !raw.trim()) return e;
  for (const [k, val] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) {
    if (typeof val !== 'string') return `「${k}」的值必须是字符串`;
    if (key === MODE_KEY && !['tiered_expr', 'ratio', ''].includes(val)) return `「${k}」的计费模式只能是 tiered_expr 或 ratio`;
    if (key === PLUGIN_EXPR_KEY && !splitPluginKey(k)) return `「${k}」应为「插件键::模型名」`;
  }
  return null;
}

const safeByModel = (src: Record<string, string>) => {
  try {
    return valuesByModel(src);
  } catch {
    return new Map<string, PricingValues>();
  }
};

export function BillingModelPricing() {
  const { adapter, commit, toast, mode } = useSettings();
  const form = useOptionForm({
    id: 'billing/model-pricing',
    keys: [...PRICING_KEYS, ...OTHER_KEYS],
    defaults: { ExposeRatioEnabled: 'false', 'tool_price_setting.prices': '{}', [MODE_KEY]: '{}', [EXPR_KEY]: '{}', [PLUGIN_EXPR_KEY]: '{}' },
    validate: (x) =>
      collect([
        ...RATIO_KEYS.map((r): [string, string | null] => [r.k, numMapError(x[r.k], { min: 0 })]),
        [MODE_KEY, stringMapError(x[MODE_KEY], MODE_KEY)],
        [EXPR_KEY, stringMapError(x[EXPR_KEY], EXPR_KEY)],
        [PLUGIN_EXPR_KEY, stringMapError(x[PLUGIN_EXPR_KEY], PLUGIN_EXPR_KEY)],
        ['tool_price_setting.prices', numMapError(x['tool_price_setting.prices'], { min: 0 })],
      ]),
  });
  const pricing = usePricingSnapshot();
  const { load: loadSnapshot } = pricing;
  const [tab, setTab] = useState<'models' | 'unset-models' | 'tool-prices' | 'upstream-sync'>('models');
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState('');
  const [confirmReload, setConfirmReload] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const errCount = [...RATIO_KEYS.map((r) => r.k), MODE_KEY, EXPR_KEY, PLUGIN_EXPR_KEY].filter((k) => form.errors[k]).length;

  /** 以后端快照为基线（含内置表达式这类显示默认值），未修改的字段不会被提交 */
  const adopt = useCallback(
    (snap: ModelPricingSnapshot) => {
      const patch = pickPricing(snap.options);
      commit(patch);
      return patch;
    },
    [commit],
  );
  useEffect(() => {
    void loadSnapshot().then((s) => s && adopt(s));
  }, [loadSnapshot, adopt]);

  const saved = useMemo(() => safeByModel(pickPricing(form.initial)), [form.initial]);
  const draft = useMemo(() => safeByModel(pickPricing(form.values)), [form.values]);
  const issuesFor = (m: string) => pricing.issues.filter((i) => i.model_name === m);

  const save = async (): Promise<boolean> => {
    if (!form.check()) {
      toast('有字段未通过校验，请检查标红项', 'error');
      return false;
    }
    if (!form.dirty) {
      toast('没有需要保存的修改', 'info');
      return true;
    }
    const snap = pricing.snapshot;
    if (!snap) {
      toast('定价快照未加载，无法进行版本检查。请先重新加载快照。', 'error');
      return false;
    }
    setSaving(true);
    setConflict('');
    let pricingDone = false;
    let models: string[] = [];
    try {
      const changes = buildPricingChanges(snap, pickPricing(form.initial), pickPricing(form.values));
      if (changes.length) models = await adapter.saveModelPricing(changes);
      pricingDone = true;
      const others: Record<string, string> = {};
      for (const k of OTHER_KEYS) {
        const val = k === 'tool_price_setting.prices' ? compact(form.values[k] ?? '') || '{}' : (form.values[k] ?? '');
        if (val !== (form.initial[k] ?? '')) {
          await adapter.putOption(k, val);
          others[k] = val;
        }
      }
      const fresh = await loadSnapshot();
      const patch = { ...(fresh ? pickPricing(fresh.options) : pickPricing(form.values)), ...others };
      commit(patch);
      form.setMany(patch);
      const n = models.length + Object.keys(others).length;
      toast(mode === 'demo' ? `演示模式：已在本地保存 ${n} 项（${models.length} 个模型；未写入任何服务器）` : `已保存：${models.length} 个模型定价${Object.keys(others).length ? `，${Object.keys(others).length} 项其他设置` : ''}`, 'success');
      return true;
    } catch (e) {
      const m = e instanceof Error ? e.message : '保存失败';
      if (e instanceof SettingsApiError && e.code === 'conflict') setConflict(m);
      if (pricingDone) {
        // 定价已写入但后续步骤失败：刷新定价基线，避免下次重复提交并触发版本冲突
        const fresh = await loadSnapshot();
        if (fresh) form.setMany(adopt(fresh));
        toast(`模型定价已保存（${models.length} 个），但其他设置保存失败：${m}`, 'error');
      } else {
        toast(`保存失败：${m}`, 'error');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };
  const pricingForm = { ...form, save, saving: saving || form.saving };

  const reloadLatest = async () => {
    setConfirmReload(false);
    const fresh = await loadSnapshot();
    if (fresh) {
      const patch = adopt(fresh);
      form.setMany(patch);
      setConflict('');
      toast('已加载最新定价，草稿中的定价修改已放弃', 'info');
    }
  };

  const kinds = useMemo(() => new Map([...draft].map(([k, val]) => [k, billingKind(val)])), [draft]);

  return (
    <div className="kbq-s-page">
      <PageHeader title="模型定价" desc="按模型设置倍率、按次价格或计费表达式。1 倍模型倍率 = $2 / 百万输入 Token；补全、缓存等倍率在模型倍率基础上相乘。">
        <Segmented
          label="定价视图"
          value={tab}
          onChange={(x) => setTab(x as typeof tab)}
          options={[
            { value: 'models', label: '模型价格' },
            { value: 'unset-models', label: '未定价模型' },
            { value: 'tool-prices', label: '工具价格' },
            { value: 'upstream-sync', label: '上游同步' },
          ]}
        />
      </PageHeader>
      <Callout tone="info">
        模型价格按模型版本化保存（PATCH /api/option/model_pricing）：只提交改动过的模型，后端校验每个模型的版本，若期间被其他会话修改会拒绝整批保存。对用户公开倍率与工具价格仍逐项写入。
      </Callout>
      {pricing.error ? (
        <Callout tone="danger" title="无法加载定价快照">
          {pricing.error}。在快照加载成功前无法保存模型价格。{' '}
          <button type="button" className="kbq-s-linkbtn" onClick={() => void loadSnapshot().then((s) => s && adopt(s))}>
            重试
          </button>
        </Callout>
      ) : null}
      {conflict ? (
        <Callout tone="danger" title="版本冲突，未保存任何模型价格">
          {conflict}{' '}
          <button type="button" className="kbq-s-linkbtn" onClick={() => setConfirmReload(true)}>
            重新加载最新定价
          </button>
        </Callout>
      ) : null}
      <PricingIssueAlert issues={pricing.issues} error={pricing.issuesError} onReview={setEditing} />
      {errCount ? <Callout tone="danger">有 {errCount} 张定价表无法通过校验，请切到 JSON 视图修复。</Callout> : null}
      {tab === 'models' ? (
        <RatioEditor
          form={form}
          extraModels={[...draft.keys()]}
          kinds={kinds}
          onEditBilling={setEditing}
          onRemove={(m) => form.setMany(replaceModel(pickPricing(form.values), m, {}))}
        />
      ) : null}
      {tab === 'unset-models' ? <UnsetModels saved={saved} draft={draft} onEdit={setEditing} /> : null}
      {tab === 'tool-prices' ? <ToolPrices form={form} /> : null}
      {tab === 'upstream-sync' ? <UpstreamSync form={form} onApplied={() => setTab('models')} /> : null}
      <FormActions form={pricingForm} />
      {editing ? (
        <BillingEditor
          key={editing}
          model={editing}
          values={draft.get(editing) ?? {}}
          entry={pricing.snapshot?.entries.find((e) => e.model_name === editing)}
          issues={issuesFor(editing)}
          onClose={() => setEditing(null)}
          onApply={(val) => {
            try {
              form.setMany(replaceModel(pickPricing(form.values), editing, val));
              toast(`已把「${editing}」的计费写入草稿，记得保存`, 'success');
              setEditing(null);
            } catch (e) {
              toast(e instanceof Error ? e.message : '写入草稿失败', 'error');
            }
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirmReload}
        title="重新加载最新定价？"
        body={<p>将从服务器读取最新的模型定价并放弃草稿中所有定价修改（工具价格与公开倍率开关的草稿保留）。</p>}
        confirmLabel="放弃草稿并加载"
        danger
        onCancel={() => setConfirmReload(false)}
        onConfirm={() => void reloadLatest()}
      />
    </div>
  );
}

function RatioEditor({
  form,
  extraModels,
  kinds,
  onEditBilling,
  onRemove,
}: {
  form: OptionForm;
  extraModels: string[];
  kinds: Map<string, BillingKind>;
  onEditBilling: (m: string) => void;
  onRemove: (m: string) => void;
}) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [jsonKey, setJsonKey] = useState<string>('ModelRatio');
  const [q, setQ] = useState('');
  const [newName, setNewName] = useState('');
  const [page, setPage] = useState(0);
  const [del, setDel] = useState<string | null>(null);
  const PAGE = 20;

  const maps = useMemo(() => Object.fromEntries(RATIO_KEYS.map((r) => [r.k, readMap(form, r.k)])) as Record<RatioKey, NumMap>, [form]);
  const models = useMemo(() => {
    const s = new Set<string>(extraModels);
    for (const r of RATIO_KEYS) Object.keys(maps[r.k]).forEach((m) => s.add(m));
    return [...s].sort();
  }, [maps, extraModels]);
  const shown = models.filter((m) => m.toLowerCase().includes(q.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const slice = shown.slice(cur * PAGE, cur * PAGE + PAGE);

  const setCell = (k: RatioKey, model: string, raw: string) => {
    const m = { ...maps[k] };
    if (raw.trim() === '') delete m[model];
    else {
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      m[model] = n;
    }
    form.set(k, pretty(m));
  };
  const removeModel = (model: string) => onRemove(model);
  const addModel = () => {
    const name = newName.trim();
    if (!name || models.includes(name)) return;
    setCell('ModelRatio', name, '1');
    setNewName('');
    setQ(name);
  };
  const brokenAny = [...RATIO_KEYS.map((r) => r.k), MODE_KEY, EXPR_KEY, PLUGIN_EXPR_KEY].some((k) => v.json(form.get(k) || '{}', 'object') !== null);

  return (
    <Card title="模型价格" desc={`${models.length} 个模型`} aside={<ViewToggle value={view} onChange={setView} />}>
      <BoolField form={form} k="ExposeRatioEnabled" label="对用户公开倍率" desc="在定价页向普通用户展示倍率数值" />
      {view === 'json' ? (
        <>
          <Field label="编辑哪张表" htmlFor="kbq-s-ratio-key">
            <select id="kbq-s-ratio-key" className="kbq-s-select" value={jsonKey} onChange={(e) => setJsonKey(e.target.value)}>
              {[...RATIO_KEYS.map((r) => ({ k: r.k as string, label: r.label })), { k: MODE_KEY, label: '计费模式' }, { k: EXPR_KEY, label: '计费表达式' }, { k: PLUGIN_EXPR_KEY, label: '插件任务表达式' }].map((r) => (
                <option key={r.k} value={r.k}>
                  {r.label}（{r.k}）{form.errors[r.k] ? ' ⚠' : ''}
                </option>
              ))}
            </select>
          </Field>
          <JsonField key={jsonKey} form={form} k={jsonKey} label={jsonKey} rows={16} hint={jsonKey.startsWith('billing_setting.') ? '{ 模型名（插件表为 插件::模型）: 字符串 }' : '{ 模型名: 数值 }；留空 = 清空该表'} />
        </>
      ) : brokenAny ? (
        <Callout tone="danger">至少一张表的 JSON 无法解析，可视化编辑已停用。请切换到 JSON 视图修复。</Callout>
      ) : (
        <>
          <div className="kbq-s-toolbar">
            <input
              className="kbq-s-input"
              type="search"
              aria-label="搜索模型"
              placeholder="搜索模型名…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
            />
            <span className="kbq-s-inlineform">
              <input
                className="kbq-s-input kbq-s-mono"
                aria-label="新模型名"
                placeholder="新模型名"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addModel()}
              />
              <button type="button" className="kbq-s-btn" disabled={!newName.trim() || models.includes(newName.trim())} onClick={addModel}>
                添加模型
              </button>
            </span>
          </div>
          {shown.length === 0 ? (
            <Empty title={models.length ? '没有匹配的模型' : '还没有任何倍率'} desc={models.length ? undefined : '添加模型，或从「上游同步」导入。'} />
          ) : (
            <TableWrap label="模型倍率表">
              <table className="kbq-s-table kbq-s-table--dense">
                <thead>
                  <tr>
                    <th scope="col">模型</th>
                    <th scope="col">计费方式</th>
                    {RATIO_KEYS.map((r) => (
                      <th key={r.k} scope="col" title={r.label}>
                        {r.short}
                      </th>
                    ))}
                    <th scope="col" className="kbq-s-table__act">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((m) => (
                    <tr key={m}>
                      <th scope="row" className="kbq-s-mono">
                        {m}
                        {m in maps.ModelPrice && m in maps.ModelRatio ? <Badge tone="warn">按次与倍率并存</Badge> : null}
                      </th>
                      <td data-label="计费方式">
                        {(() => {
                          const k = kinds.get(m) ?? 'unset';
                          return <Badge tone={k === 'expr' ? 'accent' : k === 'unset' ? 'warn' : undefined}>{KIND_LABEL[k]}</Badge>;
                        })()}
                      </td>
                      {RATIO_KEYS.map((r) => (
                        <td key={r.k} data-label={r.label}>
                          <CellInput value={maps[r.k][m]} label={`${m} ${r.label}`} onCommit={(raw) => setCell(r.k, m, raw)} />
                        </td>
                      ))}
                      <td className="kbq-s-table__act">
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => onEditBilling(m)}>
                          计费…
                        </button>
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" onClick={() => setDel(m)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          {pages > 1 ? (
            <nav className="kbq-s-pager" aria-label="分页">
              <button type="button" className="kbq-s-btn kbq-s-btn--sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>
                上一页
              </button>
              <span aria-live="polite">
                {cur + 1} / {pages}（共 {shown.length} 个）
              </span>
              <button type="button" className="kbq-s-btn kbq-s-btn--sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
                下一页
              </button>
            </nav>
          ) : null}
          <p className="kbq-s-muted kbq-s-small">清空单元格 = 从该表移除此模型。设置了按次价格的模型按次计费，倍率不再生效；表达式计费的模型以表达式为准，点「计费…」编辑阶梯、附加倍率、任务价格并模拟请求。</p>
        </>
      )}
      <ConfirmDialog
        open={del !== null}
        title="从所有倍率表中删除该模型？"
        body={<p>将删除「{del}」在全部定价表（倍率、按次价、计费表达式、插件任务表达式）中的配置（保存后生效）。之后该模型会回落到系统内置价格或变为未定价。</p>}
        confirmLabel="删除"
        danger
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (del) removeModel(del);
          setDel(null);
        }}
      />
    </Card>
  );
}

/** 失焦时提交的数字单元格（输入过程中允许中间态） */
function CellInput({ value, label, onCommit }: { value: number | undefined; label: string; onCommit: (raw: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined ? '' : String(value));
  const bad = draft !== null && draft.trim() !== '' && (!Number.isFinite(Number(draft)) || Number(draft) < 0);
  return (
    <input
      className="kbq-s-input kbq-s-input--cell kbq-s-mono"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={bad || undefined}
      value={shown}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && !bad) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

function ToolPrices({ form }: { form: OptionForm }) {
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [name, setName] = useState('');
  const k = 'tool_price_setting.prices';
  const broken = v.json(form.get(k), 'object') !== null;
  const map = readMap(form, k);
  const write = (m: NumMap) => form.set(k, pretty(m));
  return (
    <Card title="工具价格" desc="内置工具（如联网搜索）的按次附加价格，单位 USD / 次" aside={<ViewToggle value={view} onChange={setView} />}>
      {view === 'json' || broken ? (
        <JsonField form={form} k={k} label="工具价格" rows={8} example={pretty({ web_search: 0.01, file_search: 0.0025 })} hint="{ 工具名: 价格 }；后端会再次校验" />
      ) : (
        <>
          {Object.keys(map).length === 0 ? (
            <Empty title="未设置工具价格" />
          ) : (
            <TableWrap label="工具价格">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">工具</th>
                    <th scope="col">价格（USD / 次）</th>
                    <th scope="col" className="kbq-s-table__act">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(map).map(([t, p]) => (
                    <tr key={t}>
                      <th scope="row" className="kbq-s-mono">
                        {t}
                      </th>
                      <td>
                        <CellInput value={p} label={`${t} 价格`} onCommit={(raw) => (raw.trim() === '' ? null : write({ ...map, [t]: Number(raw) }))} />
                      </td>
                      <td className="kbq-s-table__act">
                        <button
                          type="button"
                          className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger"
                          onClick={() => {
                            const n = { ...map };
                            delete n[t];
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
          )}
          <div className="kbq-s-inlineform">
            <input className="kbq-s-input kbq-s-mono" aria-label="工具名" placeholder="工具名，如 web_search" value={name} onChange={(e) => setName(e.target.value)} />
            <button
              type="button"
              className="kbq-s-btn"
              disabled={!name.trim() || name.trim() in map}
              onClick={() => {
                write({ ...map, [name.trim()]: 0 });
                setName('');
              }}
            >
              添加工具
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

/* ------------------------------ 上游同步 ------------------------------ */

const OFFICIAL_ID = -100;
const MODELS_DEV_ID = -101;
const defaultEndpoint = (c: UpstreamChannel) =>
  c.id === OFFICIAL_ID ? '/llm-metadata/api/newapi/ratio_config-v1-base.json' : c.id === MODELS_DEV_ID ? 'https://models.dev/api.json' : c.type === 20 ? 'openrouter' : '/api/pricing';

interface DiffRow {
  id: string;
  model: string;
  type: RatioType;
  key: RatioKey | undefined;
  current: number | string | null;
  sources: { name: string; value: number | string; same: boolean }[];
}

function UpstreamSync({ form, onApplied }: { form: OptionForm; onApplied: () => void }) {
  const { adapter, toast, mode } = useSettings();
  const [channels, setChannels] = useState<UpstreamChannel[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [endpoints, setEndpoints] = useState<Record<number, string>>({});
  const [fetching, setFetching] = useState(false);
  const [result, setResult] = useState<UpstreamRatiosResult | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [confirm, setConfirm] = useState(false);

  const loadChannels = async () => {
    setLoadErr('');
    setChannels(null);
    try {
      setChannels(await adapter.listRatioSyncChannels());
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : '加载失败');
    }
  };

  const run = async () => {
    if (!channels) return;
    const sel = channels.filter((c) => picked.has(c.id));
    if (!sel.length) {
      toast('请至少选择一个上游', 'warning');
      return;
    }
    setFetching(true);
    setResult(null);
    setChoice({});
    try {
      const r = await adapter.fetchUpstreamRatios({
        upstreams: sel.map((c) => ({ id: c.id, name: c.name, base_url: c.base_url, endpoint: endpoints[c.id] || defaultEndpoint(c) })),
        timeout: 10,
        include_unchanged: true,
      });
      setResult(r);
      const fails = r.test_results.filter((t) => t.status === 'error');
      if (fails.length) toast(`${fails.length} 个上游获取失败：${fails.map((f) => f.name).join('、')}`, 'warning');
    } catch (e) {
      toast(`获取上游倍率失败：${e instanceof Error ? e.message : ''}`, 'error');
    } finally {
      setFetching(false);
    }
  };

  const rows: DiffRow[] = useMemo(() => {
    if (!result) return [];
    const out: DiffRow[] = [];
    for (const [model, types] of Object.entries(result.differences)) {
      for (const [type, d] of Object.entries(types ?? {})) {
        if (!d) continue;
        const sources = Object.entries(d.upstreams).map(([name, val]) => ({ name, value: val === 'same' ? (d.current ?? '') : val, same: val === 'same' }));
        out.push({ id: `${model}|${type}`, model, type: type as RatioType, key: TYPE_TO_KEY[type as RatioType], current: d.current, sources });
      }
    }
    return out.sort((a, b) => a.model.localeCompare(b.model));
  }, [result]);
  const visible = onlyDiff ? rows.filter((r) => r.sources.some((s) => !s.same)) : rows;
  const chosen = Object.entries(choice).filter(([, s]) => s);
  const overwrites = chosen.filter(([id]) => rows.find((r) => r.id === id)?.current !== null).length;

  const apply = () => {
    const patch: Record<RatioKey, NumMap> = Object.fromEntries(RATIO_KEYS.map((r) => [r.k, readMap(form, r.k)])) as Record<RatioKey, NumMap>;
    const touched = new Set<RatioKey>();
    for (const [id, src] of chosen) {
      const row = rows.find((r) => r.id === id);
      const s = row?.sources.find((x) => x.name === src);
      if (!row?.key || !s || typeof s.value !== 'number') continue;
      patch[row.key][row.model] = s.value;
      touched.add(row.key);
    }
    const out: Record<string, string> = {};
    for (const k of touched) out[k] = pretty(patch[k]);
    form.setMany(out);
    toast(`已把 ${chosen.length} 项上游值写入草稿，检查无误后点击「保存设置」`, 'success');
    setConfirm(false);
    setChoice({});
    onApplied();
  };

  return (
    <>
      <Card title="选择上游" desc="从其他实例或公开价格预设拉取倍率，对比后选择性写入草稿">
        {mode === 'demo' ? <Callout tone="warning">演示模式不会访问任何上游；对比结果为本地生成的示例数据。</Callout> : null}
        {channels === null && !loadErr ? (
          <button type="button" className="kbq-s-btn" onClick={() => void loadChannels()}>
            加载可同步的上游
          </button>
        ) : loadErr ? (
          <div className="kbq-s-errorbox" role="alert">
            <p>无法加载上游列表：{loadErr}</p>
            <button type="button" className="kbq-s-btn" onClick={() => void loadChannels()}>
              重试
            </button>
          </div>
        ) : channels && channels.length === 0 ? (
          <Empty title="没有可同步的上游" desc="后端未返回任何渠道或预设。" />
        ) : channels ? (
          <>
            <ul className="kbq-s-checklist">
              {channels.map((c) => (
                <li key={c.id} className="kbq-s-checklist__item">
                  <label className="kbq-s-check">
                    <input
                      type="checkbox"
                      checked={picked.has(c.id)}
                      onChange={(e) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (e.target.checked) n.add(c.id);
                          else n.delete(c.id);
                          return n;
                        })
                      }
                    />
                    <span>
                      {c.id === OFFICIAL_ID ? '官方倍率预设' : c.id === MODELS_DEV_ID ? 'models.dev 价格预设' : c.name}
                      <span className="kbq-s-muted kbq-s-small"> {c.base_url}</span>
                    </span>
                  </label>
                  {c.id > 0 ? (
                    <input
                      className="kbq-s-input kbq-s-mono kbq-s-input--sm"
                      aria-label={`${c.name} 的接口路径`}
                      value={endpoints[c.id] ?? defaultEndpoint(c)}
                      onChange={(e) => setEndpoints((x) => ({ ...x, [c.id]: e.target.value }))}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={fetching || picked.size === 0} onClick={() => void run()}>
              {fetching ? '获取中…' : `获取并对比（${picked.size}）`}
            </button>
          </>
        ) : (
          <Skeleton rows={3} />
        )}
      </Card>

      {fetching ? <Skeleton rows={5} /> : null}
      {result ? (
        <Card
          title="对比结果"
          desc={`${rows.length} 项差异记录，已选择 ${chosen.length} 项`}
          aside={
            <label className="kbq-s-check">
              <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> 只看不同
            </label>
          }
        >
          {result.test_results.some((t) => t.status === 'error') ? (
            <Callout tone="warning" title="部分上游失败">
              {result.test_results
                .filter((t) => t.status === 'error')
                .map((t) => `${t.name}：${t.error ?? '未知错误'}`)
                .join('；')}
            </Callout>
          ) : null}
          {visible.length === 0 ? (
            <Empty title="没有差异" desc="所选上游的价格与本地一致。" />
          ) : (
            <TableWrap label="上游倍率对比">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">模型</th>
                    <th scope="col">类型</th>
                    <th scope="col">本地</th>
                    <th scope="col">选择上游值</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id}>
                      <th scope="row" className="kbq-s-mono">
                        {r.model}
                      </th>
                      <td>{RATIO_KEYS.find((x) => x.k === r.key)?.label ?? <span title="表达式计费需在原版高级编辑器中处理">{r.type}（不支持）</span>}</td>
                      <td className="kbq-s-mono">{r.current === null ? <Badge>未设置</Badge> : String(r.current)}</td>
                      <td>
                        <fieldset className="kbq-s-radios" disabled={!r.key}>
                          <legend className="kbq-s-sr">
                            {r.model} {r.type} 的来源
                          </legend>
                          <label className="kbq-s-check">
                            <input type="radio" name={r.id} checked={!choice[r.id]} onChange={() => setChoice((c) => ({ ...c, [r.id]: '' }))} /> 保留本地
                          </label>
                          {r.sources.map((s) => (
                            <label key={s.name} className="kbq-s-check">
                              <input
                                type="radio"
                                name={r.id}
                                disabled={s.same || typeof s.value !== 'number'}
                                checked={choice[r.id] === s.name}
                                onChange={() => setChoice((c) => ({ ...c, [r.id]: s.name }))}
                              />
                              <span className="kbq-s-mono">{s.same ? '相同' : String(s.value)}</span>
                              <span className="kbq-s-muted kbq-s-small">{s.name}</span>
                            </label>
                          ))}
                        </fieldset>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={!chosen.length} onClick={() => setConfirm(true)}>
              应用所选到草稿（{chosen.length}）
            </button>
          </div>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirm}
        title="应用上游价格？"
        body={
          <p>
            将把 {chosen.length} 项上游值写入本页草稿，其中 {overwrites} 项会覆盖已有的本地值。写入草稿后仍需点击「保存设置」才会生效。
          </p>
        }
        confirmLabel="写入草稿"
        danger={overwrites > 0}
        onCancel={() => setConfirm(false)}
        onConfirm={apply}
      />
    </>
  );
}

/* =============================== billing/group-pricing =============================== */

const GROUP_KEYS = [
  'GroupRatio',
  'TopupGroupRatio',
  'UserUsableGroups',
  'GroupGroupRatio',
  'AutoGroups',
  'MaxTokenAutoGroups',
  'DefaultUseAutoGroup',
  'group_ratio_setting.group_special_usable_group',
];

function groupErrors(x: Record<string, string>) {
  const ggr = (() => {
    const e = v.json(x.GroupGroupRatio, 'object');
    if (e || !x.GroupGroupRatio.trim()) return e;
    for (const [g, inner] of Object.entries(JSON.parse(x.GroupGroupRatio) as Record<string, unknown>)) {
      if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return `「${g}」的值必须是对象 { 分组: 倍率 }`;
      for (const [g2, n] of Object.entries(inner as Record<string, unknown>)) if (typeof n !== 'number' || n < 0) return `${g} → ${g2} 的倍率必须是非负数字`;
    }
    return null;
  })();
  const usable = (() => {
    const e = v.json(x.UserUsableGroups, 'object');
    if (e || !x.UserUsableGroups.trim()) return e;
    const bad = Object.entries(JSON.parse(x.UserUsableGroups) as Record<string, unknown>).find(([, d]) => typeof d !== 'string');
    return bad ? `「${bad[0]}」的描述必须是字符串` : null;
  })();
  const auto = (() => {
    const e = v.json(x.AutoGroups, 'array');
    if (e || !x.AutoGroups.trim()) return e;
    return (JSON.parse(x.AutoGroups) as unknown[]).every((s) => typeof s === 'string') ? null : '应为分组名字符串数组';
  })();
  const special = (() => {
    const k = 'group_ratio_setting.group_special_usable_group';
    const e = v.json(x[k], 'object');
    if (e || !x[k].trim()) return e;
    for (const [g, inner] of Object.entries(JSON.parse(x[k]) as Record<string, unknown>)) {
      if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return `「${g}」的值必须是对象`;
      for (const [rule, d] of Object.entries(inner as Record<string, unknown>)) {
        if (typeof d !== 'string') return `${g} → ${rule} 的描述必须是字符串`;
        if (/^[+-]:$/.test(rule)) return `${g} 中的规则「${rule}」缺少分组名`;
      }
    }
    return null;
  })();
  return collect([
    ['GroupRatio', numMapError(x.GroupRatio, { min: 0 })],
    ['TopupGroupRatio', numMapError(x.TopupGroupRatio, { min: 0 })],
    ['UserUsableGroups', usable],
    ['GroupGroupRatio', ggr],
    ['AutoGroups', auto],
    ['MaxTokenAutoGroups', v.int(x.MaxTokenAutoGroups, { min: 1 })],
    ['group_ratio_setting.group_special_usable_group', special],
  ]);
}

export function BillingGroupPricing() {
  const { toast } = useSettings();
  const form = useOptionForm({
    id: 'billing/group-pricing',
    keys: GROUP_KEYS,
    defaults: { MaxTokenAutoGroups: '5', DefaultUseAutoGroup: 'false', 'group_ratio_setting.group_special_usable_group': '{}' },
    validate: groupErrors,
    normalize: (x) => {
      const o = { ...x };
      for (const k of ['GroupRatio', 'TopupGroupRatio', 'UserUsableGroups', 'GroupGroupRatio', 'AutoGroups', 'group_ratio_setting.group_special_usable_group']) o[k] = compact(x[k]);
      return o;
    },
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [newGroup, setNewGroup] = useState('');
  const [del, setDel] = useState<string | null>(null);
  const [io, setIo] = useState<'none' | 'export' | 'import'>('none');
  const [importText, setImportText] = useState('');

  const ratio = readMap(form, 'GroupRatio');
  const topup = readMap(form, 'TopupGroupRatio');
  const usable = parseJson<Record<string, string>>(form.get('UserUsableGroups'), {});
  const auto = parseJson<string[]>(form.get('AutoGroups'), []);
  const groups = [...new Set([...Object.keys(ratio), ...Object.keys(usable), ...Object.keys(topup)])];
  const broken = ['GroupRatio', 'TopupGroupRatio', 'UserUsableGroups', 'AutoGroups'].some((k) => v.json(form.get(k), k === 'AutoGroups' ? 'array' : 'object') !== null);
  const autoUnknown = auto.filter((g) => !(g in ratio));

  const setMapVal = (k: string, map: Record<string, unknown>, g: string, val: unknown | undefined) => {
    const m = { ...map };
    if (val === undefined) delete m[g];
    else m[g] = val;
    form.set(k, pretty(m));
  };
  const toggleUsable = (g: string, on: boolean) => setMapVal('UserUsableGroups', usable, g, on ? (usable[g] ?? g) : undefined);
  const toggleAuto = (g: string, on: boolean) => form.set('AutoGroups', JSON.stringify(on ? [...auto, g] : auto.filter((x) => x !== g)));
  const addGroup = () => {
    const g = newGroup.trim();
    if (!g || g in ratio) return;
    setMapVal('GroupRatio', ratio, g, 1);
    setNewGroup('');
  };
  const removeGroup = (g: string) => {
    const r = { ...ratio };
    delete r[g];
    const t = { ...topup };
    delete t[g];
    const u = { ...usable };
    delete u[g];
    form.setMany({ GroupRatio: pretty(r), TopupGroupRatio: pretty(t), UserUsableGroups: pretty(u), AutoGroups: JSON.stringify(auto.filter((x) => x !== g)) });
  };
  const exportText = pretty(Object.fromEntries(GROUP_KEYS.map((k) => [k, form.get(k)])));
  const doImport = () => {
    const p = parseJson<Record<string, unknown> | null>(importText, null);
    if (!p || typeof p !== 'object') {
      toast('导入内容不是有效 JSON 对象', 'error');
      return;
    }
    const patch: Record<string, string> = {};
    for (const k of GROUP_KEYS) if (k in p) patch[k] = typeof p[k] === 'string' ? (p[k] as string) : JSON.stringify(p[k]);
    if (!Object.keys(patch).length) {
      toast('导入内容中没有可识别的分组键', 'error');
      return;
    }
    form.setMany(patch);
    toast(`已导入 ${Object.keys(patch).length} 项到草稿，检查后保存`, 'success');
    setIo('none');
    setImportText('');
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="分组定价" desc="分组倍率、用户可选分组、自动分组与分组间特殊倍率。实际扣费 = 模型价格 × 分组倍率。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      {autoUnknown.length ? <Callout tone="warning">自动分组中的 {autoUnknown.join('、')} 没有设置分组倍率。</Callout> : null}

      {view === 'json' ? (
        <Card>
          <JsonField form={form} k="GroupRatio" label="分组倍率 GroupRatio" rows={6} hint="{ 分组: 倍率 }" />
          <JsonField form={form} k="TopupGroupRatio" label="充值分组倍率 TopupGroupRatio" rows={5} hint="{ 分组: 倍率 }，影响充值到账额度" />
          <JsonField form={form} k="UserUsableGroups" label="用户可选分组 UserUsableGroups" rows={5} hint="{ 分组: 描述 }" />
          <JsonField form={form} k="AutoGroups" label="自动分组 AutoGroups" rows={4} hint="分组名数组，按顺序尝试" />
        </Card>
      ) : broken ? (
        <Callout tone="danger">分组 JSON 无法解析，可视化编辑已停用。请切换到 JSON 视图修复。</Callout>
      ) : (
        <Card title="分组" desc={`${groups.length} 个分组`}>
          {groups.length === 0 ? (
            <Empty title="还没有分组" />
          ) : (
            <TableWrap label="分组定价">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">分组</th>
                    <th scope="col">倍率</th>
                    <th scope="col">充值倍率</th>
                    <th scope="col">用户可选 / 描述</th>
                    <th scope="col">自动分组</th>
                    <th scope="col" className="kbq-s-table__act">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g}>
                      <th scope="row" className="kbq-s-mono">
                        {g}
                        {!(g in ratio) ? <Badge tone="warn">无倍率</Badge> : null}
                      </th>
                      <td>
                        <CellInput value={ratio[g]} label={`${g} 倍率`} onCommit={(raw) => setMapVal('GroupRatio', ratio, g, raw.trim() === '' ? undefined : Number(raw))} />
                      </td>
                      <td>
                        <CellInput value={topup[g]} label={`${g} 充值倍率`} onCommit={(raw) => setMapVal('TopupGroupRatio', topup, g, raw.trim() === '' ? undefined : Number(raw))} />
                      </td>
                      <td>
                        <span className="kbq-s-inlineform">
                          <input type="checkbox" aria-label={`${g} 用户可选`} checked={g in usable} onChange={(e) => toggleUsable(g, e.target.checked)} />
                          <input
                            className="kbq-s-input kbq-s-input--sm"
                            aria-label={`${g} 描述`}
                            disabled={!(g in usable)}
                            value={usable[g] ?? ''}
                            onChange={(e) => setMapVal('UserUsableGroups', usable, g, e.target.value)}
                          />
                        </span>
                      </td>
                      <td>
                        <input type="checkbox" aria-label={`${g} 加入自动分组`} checked={auto.includes(g)} onChange={(e) => toggleAuto(g, e.target.checked)} />
                        {auto.includes(g) ? <span className="kbq-s-muted kbq-s-small"> 第 {auto.indexOf(g) + 1} 位</span> : null}
                      </td>
                      <td className="kbq-s-table__act">
                        <button type="button" className="kbq-s-btn kbq-s-btn--sm kbq-s-btn--danger" disabled={g === 'default'} onClick={() => setDel(g)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <div className="kbq-s-inlineform">
            <input
              className="kbq-s-input kbq-s-mono"
              aria-label="新分组名"
              placeholder="新分组名"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addGroup()}
            />
            <button type="button" className="kbq-s-btn" disabled={!newGroup.trim() || newGroup.trim() in ratio} onClick={addGroup}>
              添加分组
            </button>
          </div>
        </Card>
      )}

      <Card title="自动分组">
        <BoolField form={form} k="DefaultUseAutoGroup" label="新令牌默认使用自动分组" desc="令牌分组为 auto 时按自动分组顺序选择可用渠道" />
        <Grid>
          <TextField form={form} k="MaxTokenAutoGroups" label="自动分组最多尝试数" type="number" inputMode="numeric" />
        </Grid>
      </Card>

      <Card title="分组间特殊倍率" desc="某用户分组使用另一分组时的专用倍率">
        <JsonField form={form} k="GroupGroupRatio" label="GroupGroupRatio" rows={6} example={pretty({ vip: { default: 0.9 } })} hint="{ 用户分组: { 使用分组: 倍率 } }" />
      </Card>
      <Card title="特殊可用分组" desc="为某些用户分组额外开放（+:）或隐藏（-:）可选分组">
        <JsonField
          form={form}
          k="group_ratio_setting.group_special_usable_group"
          label="group_special_usable_group"
          rows={6}
          example={pretty({ vip: { '+:svip': 'SVIP 限时', '-:default': '隐藏默认' } })}
          hint="{ 用户分组: { '+:分组' | '-:分组' | 分组: 描述 } }"
        />
      </Card>

      <Card title="导入 / 导出">
        <div className="kbq-s-row">
          <button type="button" className="kbq-s-btn" onClick={() => setIo(io === 'export' ? 'none' : 'export')}>
            {io === 'export' ? '收起导出' : '导出当前草稿'}
          </button>
          <button type="button" className="kbq-s-btn" onClick={() => setIo(io === 'import' ? 'none' : 'import')}>
            {io === 'import' ? '取消导入' : '从 JSON 导入'}
          </button>
        </div>
        {io === 'export' ? (
          <Field label="导出内容（可复制）" htmlFor="kbq-s-group-export" wide>
            <textarea id="kbq-s-group-export" className="kbq-s-textarea kbq-s-mono" rows={10} readOnly value={exportText} onFocus={(e) => e.currentTarget.select()} />
          </Field>
        ) : null}
        {io === 'import' ? (
          <>
            <Field label="粘贴导出的 JSON" htmlFor="kbq-s-group-import" hint="只会写入草稿，需再点保存" wide>
              <textarea id="kbq-s-group-import" className="kbq-s-textarea kbq-s-mono" rows={8} value={importText} onChange={(e) => setImportText(e.target.value)} />
            </Field>
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={!importText.trim()} onClick={doImport}>
              导入到草稿
            </button>
          </>
        ) : null}
      </Card>

      <FormActions form={form} />
      <ConfirmDialog
        open={del !== null}
        title="删除分组？"
        body={<p>将从分组倍率、充值倍率、可选分组与自动分组中移除「{del}」（保存后生效）。仍使用该分组的用户与令牌将无法正常计费，请先迁移。</p>}
        confirmLabel="删除分组"
        requireText={del ?? undefined}
        danger
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (del) removeGroup(del);
          setDel(null);
        }}
      />
    </div>
  );
}
