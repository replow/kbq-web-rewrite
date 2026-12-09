/**
 * 模型定价的纯数据逻辑（无 React、无网络）。
 * 语义对照 rc.52：web/src/features/model-pricing/{api,pricing}.ts、
 * system-settings/models/model-pricing-snapshots.ts、model/model_pricing_config.go。
 */
import type { ModelPricingChange, ModelPricingSnapshot, PricingValues } from '../types';

export const PLUGIN_EXPR_KEY = 'billing_setting.plugin_billing_expr';
export const MODE_KEY = 'billing_setting.billing_mode';
export const EXPR_KEY = 'billing_setting.billing_expr';

/** 与后端 modelPricingOptionKeys 相同的 11 张表 */
export const PRICING_KEYS = [
  'ModelPrice',
  'ModelRatio',
  'CompletionRatio',
  'CacheRatio',
  'CreateCacheRatio',
  'ImageRatio',
  'AudioRatio',
  'AudioCompletionRatio',
  MODE_KEY,
  EXPR_KEY,
  PLUGIN_EXPR_KEY,
] as const;
export type PricingKey = (typeof PRICING_KEYS)[number];

/** 数值型倍率 / 价格字段（顺序即编辑器顺序） */
export const NUMERIC_FIELDS: { k: PricingKey; label: string }[] = [
  { k: 'ModelRatio', label: '模型倍率（输入）' },
  { k: 'CompletionRatio', label: '补全倍率' },
  { k: 'CacheRatio', label: '缓存读取倍率' },
  { k: 'CreateCacheRatio', label: '缓存写入倍率' },
  { k: 'ImageRatio', label: '图像输入倍率' },
  { k: 'AudioRatio', label: '音频输入倍率' },
  { k: 'AudioCompletionRatio', label: '音频输出倍率' },
];

/** 插件表达式在存储中的键：`插件键::模型名`（billing_setting.PluginBillingExprKey） */
export function splitPluginKey(key: string): [string, string] | null {
  const i = key.indexOf('::');
  if (i <= 0 || i >= key.length - 2) return null;
  return [key.slice(0, i), key.slice(i + 2)];
}

function parseObject(raw: string | undefined, key: string): Record<string, unknown> {
  const text = (raw ?? '').trim() || '{}';
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new Error(`「${key}」不是合法 JSON：${e instanceof Error ? e.message : ''}`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`「${key}」必须是 JSON 对象`);
  return v as Record<string, unknown>;
}

/** 把 11 张表拆成「模型 → 定价值」；格式错误时抛出可读错误 */
export function valuesByModel(options: Record<string, string | undefined>): Map<string, PricingValues> {
  const out = new Map<string, PricingValues>();
  for (const key of PRICING_KEYS) {
    const map = parseObject(options[key], key);
    for (const [name, value] of Object.entries(map)) {
      if (key === PLUGIN_EXPR_KEY) {
        const parts = splitPluginKey(name);
        if (!parts || typeof value !== 'string') throw new Error(`「${key}」中的「${name}」格式无效（应为 插件::模型 → 表达式）`);
        const m = out.get(parts[1]) ?? {};
        m[key] = { ...((m[key] as Record<string, string>) ?? {}), [parts[0]]: value };
        out.set(parts[1], m);
        continue;
      }
      if (typeof value !== 'number' && typeof value !== 'string') throw new Error(`「${key}」中「${name}」的值类型无效`);
      const m = out.get(name) ?? {};
      m[key] = value;
      out.set(name, m);
    }
  }
  return out;
}

/** 把一个模型的完整定价写回 11 张表（插件表达式展开为 插件::模型） */
export function replaceModel(options: Record<string, string>, name: string, values: PricingValues): Record<string, string> {
  const next: Record<string, string> = {};
  for (const key of PRICING_KEYS) {
    const map = parseObject(options[key], key);
    if (key === PLUGIN_EXPR_KEY) {
      for (const k of Object.keys(map)) if (splitPluginKey(k)?.[1] === name) delete map[k];
      const variants = (values[key] as Record<string, string> | undefined) ?? {};
      for (const [plugin, expr] of Object.entries(variants)) map[`${plugin}::${name}`] = expr;
    } else {
      delete map[name];
      if (values[key] !== undefined) map[name] = values[key];
    }
    next[key] = JSON.stringify(map);
  }
  return next;
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function samePlugin(a: unknown, b: unknown) {
  const norm = (x: unknown) => Object.entries((x as Record<string, string>) ?? {}).sort(([p], [q]) => p.localeCompare(q));
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * 只提交草稿中真正改动的模型与字段（原版 buildPricingChanges）。
 * 其余字段以快照中的 configured 为基础，内置表达式等显示默认值不会被写成管理员覆盖。
 */
export function buildPricingChanges(snapshot: ModelPricingSnapshot, before: Record<string, string>, after: Record<string, string>): ModelPricingChange[] {
  const prev = valuesByModel(before);
  const next = valuesByModel(after);
  const entries = new Map(snapshot.entries.map((e) => [e.model_name, e]));
  const changes: ModelPricingChange[] = [];
  for (const name of new Set([...prev.keys(), ...next.keys()])) {
    const o = prev.get(name) ?? {};
    const n = next.get(name) ?? {};
    const dirty = PRICING_KEYS.filter((k) => (k === PLUGIN_EXPR_KEY ? !samePlugin(o[k], n[k]) : !sameValue(o[k], n[k])));
    if (!dirty.length) continue;
    const entry = entries.get(name);
    const pricing: PricingValues = { ...(entry?.configured ?? {}) };
    for (const k of dirty) {
      delete pricing[k];
      if (n[k] !== undefined) pricing[k] = n[k];
    }
    if (n[MODE_KEY] === 'tiered_expr') {
      pricing[MODE_KEY] = 'tiered_expr';
      if (n[EXPR_KEY] !== undefined) pricing[EXPR_KEY] = n[EXPR_KEY];
    }
    changes.push({ model_name: name, expected_version: entry?.version ?? snapshot.empty_version, pricing });
  }
  return changes;
}

export type BillingKind = 'ratio' | 'price' | 'expr' | 'unset';

/** 判断一个模型当前的计费方式（显示用） */
export function billingKind(v: PricingValues | undefined): BillingKind {
  if (!v) return 'unset';
  if (v[MODE_KEY] === 'tiered_expr') return 'expr';
  if (v.ModelPrice !== undefined && v.ModelPrice !== '') return 'price';
  if (v.ModelRatio !== undefined && v.ModelRatio !== '') return 'ratio';
  return 'unset';
}

/** 原版 isBasePricingUnset：非表达式且没有按次价与模型倍率 */
export const isBaseUnset = (v: PricingValues | undefined) => billingKind(v) === 'unset';

export const KIND_LABEL: Record<BillingKind, string> = {
  ratio: '按 Token 倍率',
  price: '按次',
  expr: '表达式',
  unset: '未定价',
};

/** 稳定哈希（仅用于演示适配器生成版本号；live 版本由后端 sha256 计算） */
export function demoVersion(values: PricingValues): string {
  const sorted = (x: unknown): unknown =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]))
      : x;
  const s = JSON.stringify(sorted(values));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `demo-${h.toString(16)}`;
}
