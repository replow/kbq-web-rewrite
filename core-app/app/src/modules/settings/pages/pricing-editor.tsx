import { useEffect, useId, useMemo, useState } from 'react';
import type { ModelPricingEntry, ModelPricingIssue, PricingValues } from '../types';
import { Badge, Callout, Field, Modal, MoveBtns, Segmented, moveItem } from '../ui';
import { EXPR_KEY, MODE_KEY, NUMERIC_FIELDS, PLUGIN_EXPR_KEY } from './pricing-core';
import { DIAG_LABEL, PRICE_VARS, buildRule, combineRules, compile, emptyTier, exprToTiers, splitRules, tiersToExpr, type RuleSource, type Tier, type TierCond } from './pricing-expr';
import { RequestSimulation } from './pricing-simulate';

type Kind = 'ratio' | 'price' | 'expr';

export const ISSUE_REASON: Record<ModelPricingIssue['reason'], string> = {
  unconfigured: '尚未设置价格',
  incompatible: '价格使用了插件已不再提供的用量字段',
  stale: '插件已不再提供此模型',
};
const ISSUE_FIX: Record<ModelPricingIssue['reason'], string> = {
  unconfigured: '在下方「任务计费」中为该插件填写表达式后应用并保存。',
  incompatible: '按插件当前的用量字段重写表达式后应用并保存。',
  stale: '清空该插件的已保存表达式后应用并保存。',
};

const str = (x: unknown) => (x === undefined || x === null ? '' : String(x));
const badNum = (s: string) => s.trim() !== '' && (!Number.isFinite(Number(s)) || Number(s) < 0);

/**
 * 单个模型的计费编辑器（原版 model-pricing-sheet / tiered-pricing-editor / task-usage-pricing-editor 的功能子集）：
 * 按 Token 倍率 / 按次 / 表达式（可视化阶梯或源码 + 请求附加倍率）/ 任务插件表达式，并可模拟一次请求。
 * 「应用」只写入页面草稿，点击页面底部「保存设置」才提交 PATCH /api/option/model_pricing。
 */
export function BillingEditor({
  model,
  values,
  entry,
  issues,
  onClose,
  onApply,
}: {
  model: string;
  values: PricingValues;
  entry?: ModelPricingEntry;
  issues: ModelPricingIssue[];
  onClose: () => void;
  onApply: (v: PricingValues) => void;
}) {
  const initialKind: Kind = values[MODE_KEY] === 'tiered_expr' ? 'expr' : values.ModelPrice !== undefined ? 'price' : 'ratio';
  const split = useMemo(() => splitRules(str(values[EXPR_KEY])), [values]);
  const [kind, setKind] = useState<Kind>(initialKind);
  const [nums, setNums] = useState<Record<string, string>>(() => Object.fromEntries(NUMERIC_FIELDS.map((f) => [f.k, str(values[f.k])])));
  const [price, setPrice] = useState(str(values.ModelPrice));
  const parsedTiers = useMemo(() => (split.base ? exprToTiers(split.base) : null), [split.base]);
  const [exprView, setExprView] = useState<'visual' | 'source'>(split.base && !parsedTiers ? 'source' : 'visual');
  const [tiers, setTiers] = useState<Tier[]>(() => parsedTiers ?? [emptyTier()]);
  const [source, setSource] = useState(split.base);
  const [rules, setRules] = useState(split.rules);
  const pluginKeys = useMemo(() => {
    const s = new Set<string>([...(entry?.plugin_variants ?? []).map((v) => v.plugin_key), ...Object.keys((values[PLUGIN_EXPR_KEY] as Record<string, string>) ?? {})]);
    return [...s].sort();
  }, [entry, values]);
  const [plugins, setPlugins] = useState<Record<string, string>>(() => ({ ...((values[PLUGIN_EXPR_KEY] as Record<string, string>) ?? {}) }));
  const [err, setErr] = useState('');

  // 可视化 ↔ 源码切换：可视化改动同步到源码；源码只有能无损解析时才回到可视化
  const visualExpr = useMemo(() => tiersToExpr(tiers), [tiers]);
  const baseExpr = exprView === 'visual' ? visualExpr : source;
  const fullExpr = combineRules(baseExpr, rules);
  const compiled = useMemo(() => (kind === 'expr' && fullExpr ? compile(fullExpr) : null), [kind, fullExpr]);

  const switchView = (v: string) => {
    if (v === 'source') {
      setSource(visualExpr);
      setExprView('source');
      return;
    }
    if (!source.trim()) {
      setTiers([emptyTier()]);
      setExprView('visual');
      return;
    }
    const t = exprToTiers(source);
    if (!t) {
      setErr('当前源码超出可视化阶梯能表达的形状（如 min/max、请求参数条件、嵌套分支），为避免丢失原文，保持源码编辑。');
      return;
    }
    setErr('');
    setTiers(t);
    setExprView('visual');
  };

  const apply = () => {
    setErr('');
    const out: PricingValues = {};
    const variants = Object.fromEntries(Object.entries(plugins).filter(([, e]) => e.trim() !== '').map(([k, e]) => [k, e.trim()]));
    for (const [k, e] of Object.entries(variants)) {
      const c = compile(e);
      if (c.status !== 'ready') return setErr(`插件「${k}」的表达式无效：${DIAG_LABEL[c.code]}（${c.detail}）`);
    }
    if (Object.keys(variants).length) out[PLUGIN_EXPR_KEY] = variants;
    const numsBad = NUMERIC_FIELDS.find((f) => badNum(nums[f.k] ?? ''));
    if (kind === 'price') {
      if (price.trim() === '' || badNum(price)) return setErr('按次价格必须是非负数（填 0 表示免费）');
      out[MODE_KEY] = 'ratio';
      out.ModelPrice = Number(price);
    } else {
      if (numsBad) return setErr(`「${numsBad.label}」必须是非负数`);
      if (kind === 'ratio' && !(nums.ModelRatio ?? '').trim()) return setErr('按 Token 倍率计费需要填写模型倍率');
      for (const f of NUMERIC_FIELDS) if ((nums[f.k] ?? '').trim() !== '') out[f.k] = Number(nums[f.k]);
      if (kind === 'expr') {
        if (exprView === 'visual') {
          const bad = tiers.find((t) => (t.unit === 'request' ? t.fixed.trim() === '' || badNum(t.fixed) : Object.values(t.prices).some((p) => badNum(p ?? ''))) || t.conditions.some((c) => c.value.trim() !== '' && badNum(c.value)));
          if (bad) return setErr(`档位「${bad.label || '未命名'}」有空缺或非法数值（按次价格需明确填写，0 表示免费）`);
        }
        if (!baseExpr.trim()) return setErr('表达式不能为空');
        if (!compiled || compiled.status !== 'ready') return setErr(compiled && compiled.status === 'invalid' ? `${DIAG_LABEL[compiled.code]}：${compiled.detail}` : '表达式无效');
        out[MODE_KEY] = 'tiered_expr';
        out[EXPR_KEY] = fullExpr;
      } else {
        out[MODE_KEY] = 'ratio';
      }
    }
    onApply(out);
  };

  return (
    <Modal
      open
      size="lg"
      variant="drawer"
      title={
        <>
          计费设置 <code className="kbq-s-mono">{model}</code>
        </>
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" className="kbq-s-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={apply}>
            应用到草稿
          </button>
        </>
      }
    >
      <div className="kbq-s-stack">
        {issues.length ? (
          <Callout tone="warning" title="此模型的价格需要处理">
            <ul className="kbq-s-list">
              {issues.map((i) => (
                <li key={i.plugin_key}>
                  <strong>{i.plugin_name}</strong>：{ISSUE_REASON[i.reason]}。{ISSUE_FIX[i.reason]}
                </li>
              ))}
            </ul>
          </Callout>
        ) : null}
        <Field label="计费方式" htmlFor="">
          <Segmented
            label="计费方式"
            value={kind}
            onChange={(x) => setKind(x as Kind)}
            options={[
              { value: 'ratio', label: '按 Token 倍率' },
              { value: 'price', label: '按次价格' },
              { value: 'expr', label: '表达式 / 阶梯' },
            ]}
          />
        </Field>

        {kind === 'price' ? (
          <NumInput label="按次价格（USD / 次）" value={price} onChange={setPrice} hint="明确填写 0 才表示免费" />
        ) : (
          <>
            {kind === 'expr' ? <p className="kbq-s-muted kbq-s-small">表达式模式下，下列倍率作为兼容字段一并保留（原版同样保存），实际按表达式扣费。</p> : null}
            <div className="kbq-s-grid kbq-s-grid--3">
              {NUMERIC_FIELDS.map((f) => (
                <NumInput
                  key={f.k}
                  label={f.label}
                  value={nums[f.k] ?? ''}
                  onChange={(x) => setNums((n) => ({ ...n, [f.k]: x }))}
                  hint={f.k === 'ModelRatio' && nums.ModelRatio && !badNum(nums.ModelRatio) ? `≈ $${(Number(nums.ModelRatio) * 2).toFixed(4).replace(/\.?0+$/, '')} / 百万输入 Token` : undefined}
                />
              ))}
            </div>
          </>
        )}

        {kind === 'expr' ? (
          <section className="kbq-s-subcard" aria-label="表达式计费">
            <div className="kbq-s-row">
              <strong>基础价格</strong>
              <Segmented
                label="表达式编辑方式"
                value={exprView}
                onChange={switchView}
                options={[
                  { value: 'visual', label: '可视化阶梯' },
                  { value: 'source', label: '源码' },
                ]}
              />
            </div>
            {exprView === 'visual' ? (
              <TierEditor tiers={tiers} onChange={setTiers} />
            ) : (
              <ExprArea label="基础表达式" value={source} onChange={setSource} rows={5} hint="例：len <= 200000 ? tier(&quot;标准&quot;, p * 1.25 + c * 10) : tier(&quot;长上下文&quot;, p * 2.5 + c * 15)；价格单位 USD / 百万 Token，fixed(x) 为 USD / 次" />
            )}
            <RuleEditor rules={rules} onChange={setRules} />
            <p className="kbq-s-small">
              最终表达式：<code className="kbq-s-mono kbq-s-break">{fullExpr || '（空）'}</code>
            </p>
            {compiled && compiled.status === 'invalid' ? (
              <Callout tone="danger">
                {DIAG_LABEL[compiled.code]}：{compiled.detail}
              </Callout>
            ) : null}
            {compiled && compiled.status === 'ready' ? <RequestSimulation key={fullExpr} expression={fullExpr} mode="token" /> : null}
          </section>
        ) : null}

        {pluginKeys.length ? (
          <section className="kbq-s-subcard" aria-label="任务计费">
            <strong>任务计费（插件表达式）</strong>
            <p className="kbq-s-muted kbq-s-small">任务插件按 u(&quot;字段&quot;) 读取用量计费；留空 = 不覆盖，插件使用模型级价格。</p>
            {pluginKeys.map((k) => {
              const variant = entry?.plugin_variants?.find((v) => v.plugin_key === k);
              const expr = plugins[k] ?? '';
              const c = expr.trim() ? compile(expr) : null;
              return (
                <div key={k} className="kbq-s-stack">
                  <div className="kbq-s-row">
                    <span>{variant?.plugin_name ?? k}</span>
                    {variant?.stale ? <Badge tone="warn">插件已不提供此模型</Badge> : null}
                    {variant && !variant.stale ? variant.compatible ? <Badge tone="ok">兼容</Badge> : <Badge tone="warn">需更新</Badge> : null}
                    {variant?.relay ? <Badge>同时转发模型</Badge> : null}
                  </div>
                  {variant && Object.keys(variant.usage_schema ?? {}).length ? (
                    <p className="kbq-s-small kbq-s-muted">
                      可用字段：
                      {Object.entries(variant.usage_schema).map(([f, s]) => (
                        <code key={f} className="kbq-s-mono">
                          {' '}
                          u(&quot;{f}&quot;){s.type ? `:${s.type}` : ''}
                        </code>
                      ))}
                    </p>
                  ) : null}
                  <ExprArea label={`${variant?.plugin_name ?? k} 的表达式`} value={expr} onChange={(x) => setPlugins((p) => ({ ...p, [k]: x }))} rows={2} hint={variant?.effective && !expr ? `当前生效：${variant.effective}` : undefined} />
                  {c && c.status === 'invalid' ? <p className="kbq-s-field__error">{DIAG_LABEL[c.code]}：{c.detail}</p> : null}
                  {c && c.status === 'ready' ? <RequestSimulation key={expr} expression={expr} mode="task" usageSchema={variant?.usage_schema} /> : null}
                </div>
              );
            })}
          </section>
        ) : null}

        {err ? (
          <Callout tone="danger" title="无法应用">
            {err}
          </Callout>
        ) : null}
      </div>
    </Modal>
  );
}

function NumInput({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} hint={hint} error={badNum(value) ? '必须是非负数' : undefined}>
      <input id={id} className="kbq-s-input kbq-s-mono" inputMode="decimal" value={value} placeholder="留空 = 不设置" aria-invalid={badNum(value) || undefined} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function ExprArea({ label, value, onChange, rows, hint }: { label: string; value: string; onChange: (v: string) => void; rows: number; hint?: string }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} hint={hint} wide>
      <textarea id={id} className="kbq-s-textarea kbq-s-mono" rows={rows} spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/* ------------------------------ 阶梯编辑 ------------------------------ */

function TierEditor({ tiers, onChange }: { tiers: Tier[]; onChange: (t: Tier[]) => void }) {
  const set = (i: number, patch: Partial<Tier>) => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="kbq-s-stack">
      {tiers.map((t, i) => {
        const isLast = i === tiers.length - 1 && tiers.length > 1;
        return (
          <fieldset key={i} className="kbq-s-tier">
            <legend>
              档位 {i + 1}
              {isLast ? '（兜底）' : ''}
            </legend>
            <div className="kbq-s-row">
              <TextIn label="档位名称" value={t.label} onChange={(x) => set(i, { label: x })} />
              <label className="kbq-s-check">
                计费单位
                <select className="kbq-s-select" value={t.unit} onChange={(e) => set(i, { unit: e.target.value as Tier['unit'] })}>
                  <option value="token">按 Token</option>
                  <option value="request">按次</option>
                </select>
              </label>
              <MoveBtns index={i} length={tiers.length} label={`档位 ${i + 1}`} onMove={(a, b) => onChange(moveItem(tiers, a, b))} />
              <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" disabled={tiers.length === 1} onClick={() => onChange(tiers.filter((_, j) => j !== i))}>
                删除档位
              </button>
            </div>
            {isLast ? (
              <p className="kbq-s-muted kbq-s-small">最后一档是前面条件都不满足时的兜底，自身条件不生效。</p>
            ) : (
              <CondList conds={t.conditions} onChange={(c) => set(i, { conditions: c })} />
            )}
            {t.unit === 'request' ? (
              <NumInput label="按次价格（USD / 次）" value={t.fixed} onChange={(x) => set(i, { fixed: x })} hint="必填；0 表示免费" />
            ) : (
              <div className="kbq-s-grid kbq-s-grid--3">
                {PRICE_VARS.map((pv) => (
                  <NumInput key={pv.v} label={`${pv.label}（${pv.v}）$/百万`} value={t.prices[pv.v] ?? ''} onChange={(x) => set(i, { prices: { ...t.prices, [pv.v]: x } })} />
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
      <button type="button" className="kbq-s-btn" onClick={() => onChange([...tiers, { ...emptyTier(`tier_${tiers.length + 1}`), prices: { ...(tiers[tiers.length - 1]?.prices ?? { p: '0', c: '0' }) } }])}>
        添加档位
      </button>
    </div>
  );
}

function CondList({ conds, onChange }: { conds: TierCond[]; onChange: (c: TierCond[]) => void }) {
  return (
    <div className="kbq-s-stack">
      {conds.length === 0 ? <p className="kbq-s-muted kbq-s-small">无条件：总是命中此档。</p> : null}
      {conds.map((c, i) => (
        <div key={i} className="kbq-s-row">
          <select className="kbq-s-select" aria-label="条件变量" value={c.v} onChange={(e) => onChange(conds.map((x, j) => (j === i ? { ...x, v: e.target.value as TierCond['v'] } : x)))}>
            <option value="len">输入长度 len</option>
            <option value="p">输入 Token p</option>
            <option value="c">输出 Token c</option>
          </select>
          <select className="kbq-s-select" aria-label="比较方式" value={c.op} onChange={(e) => onChange(conds.map((x, j) => (j === i ? { ...x, op: e.target.value as TierCond['op'] } : x)))}>
            {['<', '<=', '>', '>='].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <input className="kbq-s-input kbq-s-mono kbq-s-input--sm" aria-label="阈值" inputMode="numeric" value={c.value} aria-invalid={badNum(c.value) || undefined} onChange={(e) => onChange(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
          <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" onClick={() => onChange(conds.filter((_, j) => j !== i))}>
            移除
          </button>
        </div>
      ))}
      <button type="button" className="kbq-s-linkbtn" onClick={() => onChange([...conds, { v: 'len', op: '<=', value: '' }])}>
        + 添加条件（多个条件同时满足）
      </button>
    </div>
  );
}

function TextIn({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <input id={id} className="kbq-s-input" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/* ------------------------------ 请求附加倍率 ------------------------------ */

function RuleEditor({ rules, onChange }: { rules: string; onChange: (v: string) => void }) {
  const id = useId();
  const [d, setD] = useState({ source: 'param' as RuleSource, path: '', op: '==', value: '', tz: 'Asia/Shanghai', fn: 'hour', multiplier: '' });
  const [msg, setMsg] = useState('');
  useEffect(() => setMsg(''), [d]);
  const add = () => {
    const r = buildRule(d);
    if (!r) {
      setMsg(d.source === 'time' ? '请填写整数时间值和倍率' : '请填写路径和非负倍率');
      return;
    }
    onChange(rules.trim() ? `${rules.trim()} * ${r}` : r);
    setD({ ...d, path: '', value: '', multiplier: '' });
  };
  const ops = d.source === 'time' ? ['==', '!=', '>', '>=', '<', '<='] : ['==', '!=', '>', '>=', '<', '<=', 'contains', 'exists'];
  return (
    <div className="kbq-s-stack">
      <Field label="请求附加倍率（可选）" htmlFor={id} hint="每条形如 (条件 ? 倍率 : 1)，多条相乘；保存时与基础价格组合为 (基础) * 规则" wide>
        <textarea id={id} className="kbq-s-textarea kbq-s-mono" rows={2} spellCheck={false} value={rules} placeholder='(param("service_tier") == "priority" ? 2 : 1)' onChange={(e) => onChange(e.target.value)} />
      </Field>
      <div className="kbq-s-row" role="group" aria-label="添加附加倍率规则">
        <select className="kbq-s-select" aria-label="来源" value={d.source} onChange={(e) => setD({ ...d, source: e.target.value as RuleSource, op: '==' })}>
          <option value="param">请求体参数</option>
          <option value="header">请求头</option>
          <option value="time">时间</option>
        </select>
        {d.source === 'time' ? (
          <>
            <select className="kbq-s-select" aria-label="时间函数" value={d.fn} onChange={(e) => setD({ ...d, fn: e.target.value })}>
              <option value="hour">小时（0–23）</option>
              <option value="minute">分钟</option>
              <option value="weekday">星期（周日 = 0）</option>
              <option value="month">月份</option>
              <option value="day">日</option>
            </select>
            <input className="kbq-s-input kbq-s-input--sm kbq-s-mono" aria-label="时区" value={d.tz} onChange={(e) => setD({ ...d, tz: e.target.value })} />
          </>
        ) : (
          <input className="kbq-s-input kbq-s-input--sm kbq-s-mono" aria-label="路径" placeholder={d.source === 'param' ? 'service_tier' : 'X-Priority'} value={d.path} onChange={(e) => setD({ ...d, path: e.target.value })} />
        )}
        <select className="kbq-s-select" aria-label="比较" value={d.op} onChange={(e) => setD({ ...d, op: e.target.value })}>
          {ops.map((o) => (
            <option key={o} value={o}>
              {o === 'contains' ? '包含' : o === 'exists' ? '存在' : o}
            </option>
          ))}
        </select>
        {d.op !== 'exists' ? <input className="kbq-s-input kbq-s-input--sm kbq-s-mono" aria-label="比较值" value={d.value} onChange={(e) => setD({ ...d, value: e.target.value })} /> : null}
        <input className="kbq-s-input kbq-s-input--sm kbq-s-mono" aria-label="倍率" placeholder="倍率" inputMode="decimal" value={d.multiplier} onChange={(e) => setD({ ...d, multiplier: e.target.value })} />
        <button type="button" className="kbq-s-btn" onClick={add}>
          添加规则
        </button>
      </div>
      {msg ? (
        <p className="kbq-s-field__error" role="alert">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
