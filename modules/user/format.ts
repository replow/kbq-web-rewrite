import type { SiteStatus } from './types';

/** quota → 展示金额。遵循 quota_per_unit / quota_display_type，不硬编码美元。 */
export function formatQuota(quota: number, s: Pick<SiteStatus, 'quota_per_unit' | 'quota_display_type' | 'usd_exchange_rate' | 'custom_currency_symbol' | 'custom_currency_exchange_rate'>, digits = 2): string {
  if (!Number.isFinite(quota)) return '—';
  const per = s.quota_per_unit > 0 ? s.quota_per_unit : 500000;
  const usd = quota / per;
  switch (s.quota_display_type) {
    case 'TOKENS':
      return formatCompact(quota);
    case 'CNY':
      return '¥' + fixed(usd * (s.usd_exchange_rate || 7.2), digits);
    case 'CUSTOM':
      return (s.custom_currency_symbol || '¤') + fixed(usd * (s.custom_currency_exchange_rate || 1), digits);
    default:
      return '$' + fixed(usd, digits);
  }
}

/** 金额(展示货币) → quota 整数 */
export function amountToQuota(amount: number, s: Pick<SiteStatus, 'quota_per_unit' | 'quota_display_type' | 'usd_exchange_rate' | 'custom_currency_exchange_rate'>): number {
  const per = s.quota_per_unit > 0 ? s.quota_per_unit : 500000;
  let usd = amount;
  if (s.quota_display_type === 'CNY') usd = amount / (s.usd_exchange_rate || 7.2);
  if (s.quota_display_type === 'CUSTOM') usd = amount / (s.custom_currency_exchange_rate || 1);
  if (s.quota_display_type === 'TOKENS') return Math.round(amount);
  return Math.round(usd * per);
}

export function currencySymbol(s: Pick<SiteStatus, 'quota_display_type' | 'custom_currency_symbol'>): string {
  if (s.quota_display_type === 'CNY') return '¥';
  if (s.quota_display_type === 'CUSTOM') return s.custom_currency_symbol || '¤';
  if (s.quota_display_type === 'TOKENS') return '';
  return '$';
}

function fixed(n: number, d: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const dd = abs > 0 && abs < 0.01 ? 4 : d;
  return n.toLocaleString('zh-CN', { minimumFractionDigits: dd, maximumFractionDigits: dd });
}

export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.?0+$/, '') + 'K';
  return Math.round(n).toLocaleString('zh-CN');
}

export function formatNumber(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '0';
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(sec: number, withSec = true): string {
  if (!sec || sec <= 0) return '—';
  const d = new Date(sec * 1000);
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return withSec ? `${base}:${pad(d.getSeconds())}` : base;
}

export function formatDate(sec: number): string {
  if (!sec || sec <= 0) return '—';
  const d = new Date(sec * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatRelative(sec: number, now = Date.now() / 1000): string {
  if (!sec || sec <= 0) return '从未';
  const diff = now - sec;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return formatDate(sec);
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec < 1) return `${Math.round(sec * 1000)} ms`;
  if (sec < 60) return `${sec.toFixed(1)} s`;
  return `${Math.floor(sec / 60)} m ${Math.round(sec % 60)} s`;
}

/** <input type="datetime-local"> 值 ↔ unix 秒 */
export function toLocalInput(sec: number): string {
  if (!sec || sec <= 0) return '';
  const d = new Date(sec * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v: string): number {
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}

export function maskKey(masked: string): string {
  // 列表接口已返回掩码；这里只做展示统一：sk-前缀 + 中间省略
  if (!masked) return '—';
  if (masked.length <= 12) return masked;
  return masked.slice(0, 7) + '••••••••' + masked.slice(-4);
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function uid(prefix = 'id'): string {
  return prefix + '-' + Math.random().toString(36).slice(2, 10);
}

/** 简单 CSV 导出（仅本地，不上传） */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n');
}

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
