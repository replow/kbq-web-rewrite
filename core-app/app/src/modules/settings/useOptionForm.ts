import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from './context';
import type { OptionMap } from './types';

export type Errors = Record<string, string>;

export interface OptionFormSpec {
  /** 子页唯一 id，用于未保存守卫 */
  id: string;
  /** 普通键（可读可写） */
  keys: readonly string[];
  /** 只写密钥键：表单中初始为空；留空 = 不修改 */
  secretKeys?: readonly string[];
  /** 后端尚无该键时的默认值 */
  defaults?: Readonly<Record<string, string>>;
  /** 返回 { key: 错误文案 }；空对象 = 通过 */
  validate?: (v: OptionMap, secrets: OptionMap) => Errors;
  /** 保存前规范化（如 JSON 压缩、去空白） */
  normalize?: (v: OptionMap) => OptionMap;
}

export interface OptionForm {
  values: OptionMap;
  initial: OptionMap;
  secretDraft: OptionMap;
  errors: Errors;
  dirty: boolean;
  saving: boolean;
  changedKeys: string[];
  get: (k: string) => string;
  bool: (k: string) => boolean;
  set: (k: string, v: string) => void;
  setBool: (k: string, v: boolean) => void;
  setMany: (patch: OptionMap) => void;
  setSecret: (k: string, v: string) => void;
  reset: () => void;
  save: () => Promise<boolean>;
  /** 校验但不保存，返回是否通过 */
  check: () => boolean;
}

/**
 * 单子页表单状态机：
 * 读取快照 → 编辑 → 计算差异 → 逐键 PUT /api/option/ → 局部失败时如实报告已写入的键。
 */
export function useOptionForm(spec: OptionFormSpec): OptionForm {
  const { options, adapter, commit, toast, setDirty } = useSettings();
  const { id, keys, secretKeys = [], defaults = {}, validate, normalize } = spec;

  const keySig = keys.join('|');
  const initial = useMemo(() => {
    const o: OptionMap = {};
    for (const k of keys) o[k] = options[k] ?? defaults[k] ?? '';
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, keySig]);

  const [values, setValues] = useState<OptionMap>(initial);
  const [secretDraft, setSecretDraft] = useState<OptionMap>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const initialRef = useRef(initial);

  // 远端快照变化（首次加载/其他页保存）时，若本页未修改则同步
  useEffect(() => {
    setValues((cur) => {
      const wasPristine = keys.every((k) => cur[k] === initialRef.current[k]);
      initialRef.current = initial;
      return wasPristine ? initial : cur;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const changedKeys = useMemo(() => keys.filter((k) => (values[k] ?? '') !== (initial[k] ?? '')), [keys, values, initial]);
  const changedSecrets = useMemo(() => secretKeys.filter((k) => (secretDraft[k] ?? '').length > 0), [secretKeys, secretDraft]);
  const dirty = changedKeys.length > 0 || changedSecrets.length > 0;

  useEffect(() => {
    setDirty(id, dirty);
    return () => setDirty(id, false);
  }, [id, dirty, setDirty]);

  const set = useCallback((k: string, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => {
      if (!e[k]) return e;
      const n = { ...e };
      delete n[k];
      return n;
    });
  }, []);
  const setBool = useCallback((k: string, v: boolean) => set(k, v ? 'true' : 'false'), [set]);
  const setMany = useCallback((patch: OptionMap) => setValues((s) => ({ ...s, ...patch })), []);
  const setSecret = useCallback((k: string, v: string) => setSecretDraft((s) => ({ ...s, [k]: v })), []);

  const check = useCallback(() => {
    const errs = validate ? validate(values, secretDraft) : {};
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }, [validate, values, secretDraft]);

  const reset = useCallback(() => {
    setValues(initial);
    setSecretDraft({});
    setErrors({});
  }, [initial]);

  const save = useCallback(async () => {
    const errs = validate ? validate(values, secretDraft) : {};
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast(`有 ${Object.keys(errs).length} 项未通过校验，请检查标红字段`, 'error');
      return false;
    }
    if (!dirty) {
      toast('没有需要保存的修改', 'info');
      return true;
    }
    const out = normalize ? normalize(values) : values;
    const toWrite = keys.filter((k) => (out[k] ?? '') !== (initial[k] ?? ''));
    setSaving(true);
    const done: string[] = [];
    const doneSecrets: string[] = [];
    try {
      for (const k of toWrite) {
        await adapter.putOption(k, out[k] ?? '');
        done.push(k);
      }
      for (const k of changedSecrets) {
        await adapter.putOption(k, secretDraft[k] ?? '');
        doneSecrets.push(k);
      }
      const patch: OptionMap = {};
      for (const k of done) patch[k] = out[k] ?? '';
      commit(patch, doneSecrets);
      setValues((v) => ({ ...v, ...patch }));
      setSecretDraft({});
      toast(
        adapter.mode === 'demo'
          ? `演示模式：已在本地保存 ${done.length + doneSecrets.length} 项（未写入任何服务器）`
          : `已保存 ${done.length + doneSecrets.length} 项设置`,
        'success',
      );
      return true;
    } catch (e) {
      const patch: OptionMap = {};
      for (const k of done) patch[k] = out[k] ?? '';
      if (done.length || doneSecrets.length) commit(patch, doneSecrets);
      const msg = e instanceof Error ? e.message : '保存失败';
      const failedAt = toWrite[done.length] ?? changedSecrets[doneSecrets.length] ?? '';
      toast(
        done.length + doneSecrets.length > 0
          ? `部分保存：已写入 ${done.length + doneSecrets.length} 项，在「${failedAt}」失败：${msg}`
          : `保存失败（${failedAt}）：${msg}`,
        'error',
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [validate, values, secretDraft, dirty, normalize, keys, initial, changedSecrets, adapter, commit, toast]);

  const get = useCallback((k: string) => values[k] ?? '', [values]);
  const bool = useCallback((k: string) => values[k] === 'true', [values]);

  return {
    values,
    initial,
    secretDraft,
    errors,
    dirty,
    saving,
    changedKeys: [...changedKeys, ...changedSecrets],
    get,
    bool,
    set,
    setBool,
    setMany,
    setSecret,
    reset,
    save,
    check,
  };
}

/* ------------------------- 常用校验器 ------------------------- */

export const v = {
  int(val: string, opt: { min?: number; max?: number; allowEmpty?: boolean } = {}): string | null {
    if (val.trim() === '') return opt.allowEmpty ? null : '必填';
    if (!/^-?\d+$/.test(val.trim())) return '必须是整数';
    const n = Number(val);
    if (opt.min !== undefined && n < opt.min) return `不能小于 ${opt.min}`;
    if (opt.max !== undefined && n > opt.max) return `不能大于 ${opt.max}`;
    return null;
  },
  num(val: string, opt: { min?: number; max?: number; allowEmpty?: boolean; gt?: number } = {}): string | null {
    if (val.trim() === '') return opt.allowEmpty ? null : '必填';
    const n = Number(val);
    if (!Number.isFinite(n)) return '必须是数字';
    if (opt.gt !== undefined && !(n > opt.gt)) return `必须大于 ${opt.gt}`;
    if (opt.min !== undefined && n < opt.min) return `不能小于 ${opt.min}`;
    if (opt.max !== undefined && n > opt.max) return `不能大于 ${opt.max}`;
    return null;
  },
  url(val: string, opt: { allowEmpty?: boolean; https?: boolean } = {}): string | null {
    if (val.trim() === '') return opt.allowEmpty ? null : '必填';
    try {
      const u = new URL(val.trim());
      if (!['http:', 'https:'].includes(u.protocol)) return '仅支持 http/https';
      if (opt.https && u.protocol !== 'https:') return '必须使用 https';
      return null;
    } catch {
      return '不是有效的 URL';
    }
  },
  json(val: string, shape?: 'object' | 'array', allowEmpty = true): string | null {
    if (val.trim() === '') return allowEmpty ? null : '必填';
    try {
      const p: unknown = JSON.parse(val);
      if (shape === 'object' && (p === null || typeof p !== 'object' || Array.isArray(p))) return 'JSON 顶层必须是对象 {}';
      if (shape === 'array' && !Array.isArray(p)) return 'JSON 顶层必须是数组 []';
      return null;
    } catch (e) {
      return `JSON 语法错误：${e instanceof Error ? e.message : ''}`;
    }
  },
  email(val: string, allowEmpty = true): string | null {
    if (val.trim() === '') return allowEmpty ? null : '必填';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim()) ? null : '邮箱格式不正确';
  },
};

/** 收集校验结果：传入 [key, 错误|null] 列表 */
export function collect(pairs: [string, string | null][]): Errors {
  const e: Errors = {};
  for (const [k, m] of pairs) if (m) e[k] = m;
  return e;
}

/** 安全解析 JSON，失败返回 fallback */
export function parseJson<T>(raw: string, fallback: T): T {
  try {
    const p = JSON.parse(raw) as T;
    return p ?? fallback;
  } catch {
    return fallback;
  }
}
