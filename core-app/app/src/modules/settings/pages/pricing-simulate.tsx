import { useId, useMemo, useState } from 'react';
import { Badge, Callout, Field } from '../ui';
import { DIAG_LABEL, PRICE_VARS, compile, evaluate, type SimContext, type TokenVar } from './pricing-expr';
import type { PricingUsageField } from '../types';

/**
 * 请求模拟（原版 models/request-simulation.tsx）：
 * 计算完整表达式（含请求附加规则），不含分组倍率；只在界面状态中保存上下文，不写配置、不发请求。
 */
export function RequestSimulation({
  expression,
  mode,
  usageSchema,
}: {
  expression: string;
  /** token：结果除以 1,000,000 得到 USD；task：表达式直接返回单次费用 */
  mode: 'token' | 'task';
  usageSchema?: Record<string, PricingUsageField>;
}) {
  const ids = { body: useId(), headers: useId(), time: useId(), fixed: useId(), usage: useId(), img: useId() };
  const [open, setOpen] = useState(false);
  const compiled = useMemo(() => compile(expression), [expression]);
  const used = compiled.status === 'ready' ? compiled.vars : new Set<string>();
  const [tokens, setTokens] = useState<Partial<Record<TokenVar, string>>>({ p: '1000', c: '500' });
  const [lenOverride, setLenOverride] = useState('');
  const [imageCount, setImageCount] = useState('1');
  const [body, setBody] = useState('{}');
  const [headers, setHeaders] = useState('{}');
  const [usage, setUsage] = useState(() => {
    const sample: Record<string, unknown> = {};
    for (const [k, f] of Object.entries(usageSchema ?? {})) sample[k] = f.type === 'boolean' ? false : f.type === 'string' ? '' : 1;
    return JSON.stringify(sample, null, 2);
  });
  const [timeMode, setTimeMode] = useState<'current' | 'fixed'>('current');
  const [fixedTime, setFixedTime] = useState(() => new Date().toISOString());

  const shownVars = PRICE_VARS.filter((x) => x.v === 'p' || x.v === 'c' || used.has(x.v));

  const result = useMemo(() => {
    if (!open) return null;
    const parseObj = (raw: string, what: string): Record<string, unknown> | string => {
      try {
        const v = JSON.parse(raw.trim() || '{}') as unknown;
        if (!v || typeof v !== 'object' || Array.isArray(v)) return `${what}必须是 JSON 对象`;
        return v as Record<string, unknown>;
      } catch {
        return `${what}必须是 JSON 对象`;
      }
    };
    const b = parseObj(body, '模拟请求体');
    if (typeof b === 'string') return { inputError: b };
    const h = parseObj(headers, '模拟请求头');
    if (typeof h === 'string') return { inputError: h };
    if (Object.values(h).some((x) => typeof x !== 'string')) return { inputError: '请求头的值必须全部是字符串' };
    let now = new Date();
    if (timeMode === 'fixed') {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(fixedTime) || !Number.isFinite(new Date(fixedTime).getTime())) {
        return { inputError: '请输入带时区偏移的 ISO 日期时间，例如 2026-09-07T09:00:00+08:00' };
      }
      now = new Date(fixedTime);
    }
    const tk: Partial<Record<TokenVar, number>> = {};
    for (const pv of PRICE_VARS) {
      const raw = tokens[pv.v];
      const n = raw === undefined || raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(n) || n < 0) return { inputError: `「${pv.label}」Token 数必须是非负数` };
      tk[pv.v] = n;
    }
    // 与原版基础预估一致：len 默认 = p + cr + cc + cc1h + cc12h + img + img_cr + ai，可手动覆盖
    tk.len = lenOverride.trim() ? Number(lenOverride) : (tk.p ?? 0) + (tk.cr ?? 0) + (tk.cc ?? 0) + (tk.cc1h ?? 0) + (tk.cc12h ?? 0) + (tk.img ?? 0) + (tk.img_cr ?? 0) + (tk.ai ?? 0);
    if (!Number.isFinite(tk.len) || (tk.len ?? 0) < 0) return { inputError: '输入长度 len 必须是非负数' };
    const ctx: SimContext = { tokens: tk, imageCount: Number(imageCount), request: { body: b, headers: h as Record<string, string> }, now };
    if (mode === 'task') {
      const u = parseObj(usage, '任务用量');
      if (typeof u === 'string') return { inputError: u };
      ctx.usage = u;
    }
    return evaluate(expression, ctx);
  }, [open, body, headers, timeMode, fixedTime, tokens, lenOverride, imageCount, usage, mode, expression]);

  let error = '';
  if (result && 'inputError' in result) error = result.inputError;
  else if (result && result.status !== 'success') error = `${DIAG_LABEL[result.code]}：${result.detail}`;
  const ok = result && 'status' in result && result.status === 'success' ? result : null;
  const usd = ok ? (ok.billingUnit === 'request' || mode === 'token' ? ok.cost / 1_000_000 : ok.cost) : 0;

  return (
    <div className="kbq-s-sim">
      <button type="button" className="kbq-s-btn" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        {open ? '收起请求模拟' : '请求模拟'}
      </button>
      {open ? (
        <div className="kbq-s-sim__body">
          <p className="kbq-s-muted kbq-s-small">
            模拟一次请求的费用：包含请求附加倍率，不含分组倍率；不修改配置、不发送请求、不扣费。实际扣费以后端计算为准。空对象表示一个没有任何字段的请求。
          </p>
          {mode === 'token' ? (
            <div className="kbq-s-grid kbq-s-grid--3">
              {shownVars.map((pv) => (
                <SimNum key={pv.v} label={`${pv.label} Token（${pv.v}）`} value={tokens[pv.v] ?? ''} onChange={(x) => setTokens((t) => ({ ...t, [pv.v]: x }))} />
              ))}
              {used.has('len') ? <SimNum label="输入长度 len（留空自动求和）" value={lenOverride} onChange={setLenOverride} /> : null}
            </div>
          ) : (
            <Field label="任务用量（u() 字段，JSON）" htmlFor={ids.usage} hint={usageSchema && Object.keys(usageSchema).length ? `插件声明的字段：${Object.keys(usageSchema).join('、')}` : '插件未声明用量字段'}>
              <textarea id={ids.usage} className="kbq-s-textarea kbq-s-mono" rows={4} spellCheck={false} value={usage} onChange={(e) => setUsage(e.target.value)} />
            </Field>
          )}
          {used.has('image_count') ? <SimNum label="计费图片数（image_count，1–128）" value={imageCount} onChange={setImageCount} /> : null}
          <div className="kbq-s-grid kbq-s-grid--2">
            <Field label="模拟请求体（JSON）" htmlFor={ids.body}>
              <textarea id={ids.body} className="kbq-s-textarea kbq-s-mono" rows={5} spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <Field label="模拟请求头（JSON，值为字符串）" htmlFor={ids.headers}>
              <textarea id={ids.headers} className="kbq-s-textarea kbq-s-mono" rows={5} spellCheck={false} value={headers} onChange={(e) => setHeaders(e.target.value)} />
            </Field>
          </div>
          <div className="kbq-s-grid kbq-s-grid--2">
            <Field label="模拟时间" htmlFor={ids.time} hint="时间函数使用表达式中写明的时区">
              <select id={ids.time} className="kbq-s-select" value={timeMode} onChange={(e) => setTimeMode(e.target.value as 'current' | 'fixed')}>
                <option value="current">当前时间</option>
                <option value="fixed">指定时间</option>
              </select>
            </Field>
            {timeMode === 'fixed' ? (
              <Field label="指定时间（ISO，含时区）" htmlFor={ids.fixed}>
                <input id={ids.fixed} className="kbq-s-input kbq-s-mono" value={fixedTime} placeholder="2026-09-07T09:00:00+08:00" onChange={(e) => setFixedTime(e.target.value)} />
              </Field>
            ) : null}
          </div>
          <div aria-live="polite">
            {error ? (
              <Callout tone="danger" title="无法模拟">
                {error}
              </Callout>
            ) : null}
            {ok ? (
              <div className="kbq-s-sim__result" role="status">
                <p>
                  <strong>模拟费用：${formatUsd(usd)}</strong>
                  {ok.billingUnit === 'request' ? ' / 次' : ''} <Badge>模拟</Badge>
                </p>
                {ok.matchedTier ? <p className="kbq-s-small">命中档位：{ok.matchedTier}</p> : null}
                {ok.rules.length ? (
                  <ul className="kbq-s-list kbq-s-small">
                    {ok.rules.map((r, i) => (
                      <li key={`${r.cond}-${i}`}>
                        {r.matched ? <Badge tone="accent">命中</Badge> : <Badge>未命中</Badge>} ×{r.multiplier} <code className="kbq-s-mono">{r.cond}</code>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const formatUsd = (n: number) => (n === 0 ? '0' : Math.abs(n) >= 0.01 ? n.toFixed(6).replace(/\.?0+$/, '') : n.toPrecision(4));

function SimNum({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const bad = value.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0);
  return (
    <Field label={label} htmlFor={id} error={bad ? '必须是非负数' : undefined}>
      <input id={id} className="kbq-s-input kbq-s-mono" inputMode="decimal" value={value} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}
