/**
 * Opus-User 模块上下文。
 * 集成时 Core 用 <UserModuleProvider mode navigate http role> 包裹路由出口即可；
 * 未包裹时默认演示模式 + window.location 导航，模块可独立预览。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createUserApi, defaultHttp, type HttpFn, type UserApi } from './api';
import { subscribeDemo } from './demoData';
import type { Role, RunMode, SiteStatus, UserSelf } from './types';

export type ToastKind = 'info' | 'success' | 'error' | 'demo';
export interface ToastItem { id: number; kind: ToastKind; text: string }

export interface UserModuleCtx {
  mode: RunMode;
  api: UserApi;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  /** 当前登录用户角色（由 Core 的 auth 提供；独立预览时取演示用户 role） */
  role: Role;
  status: SiteStatus | null;
  user: UserSelf | null;
  reloadUser: () => void;
  toast: (text: string, kind?: ToastKind) => void;
  /** 路由参数（$chatId / $error），由 Core 路由层传入 */
  params: Record<string, string>;
  /** 仅演示态：每次演示数据变化递增，用于触发重取 */
  demoTick: number;
}

const Ctx = createContext<UserModuleCtx | null>(null);

export interface ProviderProps {
  mode?: RunMode;
  http?: HttpFn;
  navigate?: (to: string, opts?: { replace?: boolean }) => void;
  role?: Role;
  params?: Record<string, string>;
  /** 由 Core 提供的 toast 时传入；否则使用模块内置 toast 区 */
  toast?: (text: string, kind?: ToastKind) => void;
  children: ReactNode;
}

function defaultNavigate(to: string, opts?: { replace?: boolean }) {
  if (typeof window === 'undefined') return;
  if (opts?.replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function UserModuleProvider({ mode = 'demo', http = defaultHttp, navigate = defaultNavigate, role, params = {}, toast: extToast, children }: ProviderProps) {
  const api = useMemo(() => createUserApi(mode, http), [mode, http]);
  const [status, setStatus] = useState<SiteStatus | null>(null);
  const [user, setUser] = useState<UserSelf | null>(null);
  const [demoTick, setDemoTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const toast = useCallback(
    (text: string, kind: ToastKind = 'info') => {
      if (extToast) return extToast(text, kind);
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-3), { id, kind, text }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 4000);
    },
    [extToast],
  );

  const reloadUser = useCallback(() => {
    api.self().then(setUser).catch(() => setUser(null));
  }, [api]);

  useEffect(() => {
    const ac = new AbortController();
    api.status(ac.signal).then(setStatus).catch(() => setStatus(null));
    api.self(ac.signal).then(setUser).catch(() => setUser(null));
    return () => ac.abort();
  }, [api]);

  useEffect(() => {
    if (mode !== 'demo') return;
    const off = subscribeDemo(() => {
      setDemoTick((n) => n + 1);
      api.self().then(setUser).catch(() => undefined);
    });
    return () => {
      off();
    };
  }, [mode, api]);

  const value: UserModuleCtx = {
    mode,
    api,
    navigate,
    role: role ?? (user?.role as Role) ?? 1,
    status,
    user,
    reloadUser,
    toast,
    params,
    demoTick,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {!extToast && (
        <div className="kbq-u-toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`kbq-u-toast kbq-u-toast--${t.kind}`}>
              {t.kind === 'demo' && <span className="kbq-u-badge kbq-u-badge--demo">演示</span>}
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}
    </Ctx.Provider>
  );
}

let fallback: UserModuleCtx | null = null;
export function useUserModule(): UserModuleCtx {
  const c = useContext(Ctx);
  if (c) return c;
  if (!fallback) throw new Error('Opus-User 页面必须包裹在 <UserModuleProvider> 内（见 index.ts 的 withUserModule）');
  return fallback;
}

/** 通用异步加载 hook：自动取消、loading/error/data 三态、可重试。deps 变化即重取。 */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    fn(ac.signal)
      .then((d) => {
        if (!ac.signal.aborted) setData(d);
      })
      .catch((e: Error) => {
        if (ac.signal.aborted || e.name === 'AbortError') return;
        setError(e.message || '加载失败');
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  return { data, error, loading, reload: () => setNonce((n) => n + 1), setData };
}

/** 写操作统一反馈：演示结果走 demo toast，真实成功走 success，失败走 error。 */
export function useMutation() {
  const { toast } = useUserModule();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <R,>(fn: () => Promise<R>, okText: string): Promise<R | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        const demo = r && typeof r === 'object' && (r as { demo?: boolean }).demo === true;
        const note = demo ? (r as { note?: string }).note : '';
        toast(demo ? `${okText}（演示：${note || '未提交后端'}）` : okText, demo ? 'demo' : 'success');
        return r;
      } catch (e) {
        toast((e as Error).message || '操作失败', 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, run };
}

/** 本地持久化偏好 */
export function usePersisted<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem('kbq-u:' + key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('kbq-u:' + key, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  }, [key, v]);
  return [v, setV] as const;
}

export function useClipboard() {
  const { toast } = useUserModule();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(
    async (text: string, id = 'default', label = '已复制') => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setCopied(id);
        toast(label, 'success');
        setTimeout(() => setCopied((c) => (c === id ? null : c)), 1600);
      } catch {
        toast('复制失败，请手动选择文本复制', 'error');
      }
    },
    [toast],
  );
  return { copied, copy };
}
