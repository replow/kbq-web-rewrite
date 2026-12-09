/**
 * 演示模式内存仓库 + localStorage 持久化。
 * - 键前缀 `kbq.admin.demo.`；每个集合一个键；SCHEMA_VERSION 变化时自动丢弃旧数据重新播种。
 * - 零网络请求；所有返回值都是深拷贝，页面修改返回对象不会污染仓库。
 */
import type { Paged } from '../types';

export const DEMO_PREFIX = 'kbq.admin.demo.';
const SCHEMA_VERSION = '1';
const VERSION_KEY = `${DEMO_PREFIX}__version`;

const memory = new Map<string, unknown>();

function storage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function checkVersion() {
  const s = storage();
  if (!s) return;
  try {
    if (s.getItem(VERSION_KEY) !== SCHEMA_VERSION) {
      clearStorage();
      s.setItem(VERSION_KEY, SCHEMA_VERSION);
    }
  } catch { /* 存储不可用时仅使用内存 */ }
}
let versionChecked = false;

function clearStorage() {
  const s = storage();
  if (!s) return;
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && k.startsWith(DEMO_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => s.removeItem(k));
}

export interface Collection<T> {
  /** 读取（深拷贝） */
  all(): T[];
  /** 直接读引用后修改并 commit：只在本目录内部使用 */
  mutate<R>(fn: (list: T[]) => R): R;
}

export function collection<T>(name: string, seed: () => T[]): Collection<T> {
  const key = DEMO_PREFIX + name;
  const load = (): T[] => {
    if (!versionChecked) { versionChecked = true; checkVersion(); }
    if (memory.has(key)) return memory.get(key) as T[];
    let list: T[] | null = null;
    const s = storage();
    if (s) {
      try {
        const raw = s.getItem(key);
        if (raw) { const v = JSON.parse(raw); if (Array.isArray(v)) list = v as T[]; }
      } catch { list = null; }
    }
    if (!list) { list = seed(); persist(list); }
    memory.set(key, list);
    return list;
  };
  const persist = (list: T[]) => {
    const s = storage();
    if (!s) return;
    try { s.setItem(key, JSON.stringify(list)); } catch { /* 配额满时只保留内存 */ }
  };
  return {
    all: () => clone(load()),
    mutate: (fn) => { const list = load(); const r = fn(list); persist(list); return clone(r); },
  };
}

/** 清空全部演示数据（下次读取时按种子重建） */
export function resetStore() {
  memory.clear();
  clearStorage();
  const s = storage();
  try { s?.setItem(VERSION_KEY, SCHEMA_VERSION); } catch { /* ignore */ }
}

export function clone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

/** 模拟 120–300ms 网络延迟 */
export function delay(): Promise<void> {
  return new Promise((r) => setTimeout(r, 120 + Math.floor(Math.random() * 181)));
}

/** 包装：先延迟再执行；同步异常转为 rejected Promise */
export async function run<T>(fn: () => T): Promise<T> {
  await delay();
  return fn();
}

export const nowSec = () => Math.floor(Date.now() / 1000);

export function paginate<T>(list: T[], page: number, pageSize: number): Paged<T> {
  const size = Math.max(1, Math.min(200, Math.floor(pageSize) || 10));
  const total = list.length;
  const maxPage = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), maxPage);
  return { items: clone(list.slice((p - 1) * size, p * size)), total, page: p, page_size: size };
}

export function nextId(list: { id: number }[]): number {
  return list.reduce((m, x) => Math.max(m, x.id), 0) + 1;
}

export function fail(message: string): never {
  throw new Error(message);
}

export const kw = (v?: string) => (v ?? '').trim().toLowerCase();
export const hit = (needle: string, ...hay: (string | number | undefined | null)[]) =>
  !needle || hay.some((h) => h !== undefined && h !== null && String(h).toLowerCase().includes(needle));

/** 可复现伪随机（种子数据用，保证 reset 后数据一致） */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SIMULATED_NOTE = '演示模式不连接上游';
export const QUOTA_PER_UNIT = 500000;
