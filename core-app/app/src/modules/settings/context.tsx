import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createLiveAdapter, type SettingsAdapter, type Transport, configureSettingsTransport } from './api';
import { createDemoAdapter } from './demoData';
import { SECRET_KEYS } from './schema';
import type { OptionMap, SecretState, SettingsMode } from './types';

/* ------------------------------------------------------------------ */
/* 模块级配置：由主工程在启动时注入（路由跳转、角色、模式、传输层）       */
/* ------------------------------------------------------------------ */

export interface SettingsModuleConfig {
  /** 默认 'demo'：预览默认不向任何后端写数据 */
  mode: SettingsMode;
  /** 当前用户角色；39 个设置页要求 === 100 */
  getRole: () => number | null | undefined;
  /** 交给主路由跳转；未提供时用 history.pushState */
  navigate: (to: string) => void;
}

const config: SettingsModuleConfig = {
  mode: 'demo',
  getRole: () => 100,
  navigate: (to) => {
    if (typeof window === 'undefined') return;
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  },
};

export function configureSettingsModule(c: Partial<SettingsModuleConfig> & { transport?: Transport }): void {
  if (c.mode) config.mode = c.mode;
  if (c.getRole) config.getRole = c.getRole;
  if (c.navigate) config.navigate = c.navigate;
  if (c.transport) configureSettingsTransport(c.transport);
}

export function getSettingsConfig(): Readonly<SettingsModuleConfig> {
  return config;
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

export type ToastTone = 'success' | 'error' | 'info' | 'warning';
interface ToastItem {
  id: number;
  tone: ToastTone;
  text: string;
}

/* ------------------------------------------------------------------ */
/* Settings Context                                                    */
/* ------------------------------------------------------------------ */

type LoadState = 'loading' | 'ready' | 'error';

interface SettingsCtx {
  adapter: SettingsAdapter;
  mode: SettingsMode;
  loadState: LoadState;
  loadError: string;
  options: OptionMap;
  secrets: Record<string, SecretState>;
  reload: () => Promise<void>;
  /** 保存成功后同步本地快照 */
  commit: (patch: OptionMap, configuredSecrets?: string[]) => void;
  toast: (text: string, tone?: ToastTone) => void;
  /** 未保存守卫 */
  setDirty: (sectionId: string, dirty: boolean) => void;
  hasDirty: () => boolean;
}

const Ctx = createContext<SettingsCtx | null>(null);

export function useSettings(): SettingsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSettings 必须在 <SettingsProvider> 内使用');
  return c;
}

/** 演示/真实适配器在 Provider 生命周期内固定，切换模式需重新挂载（物理隔离） */
export function SettingsProvider({ children, mode: modeProp }: { children: ReactNode; mode?: SettingsMode }) {
  const mode = modeProp ?? config.mode;
  const adapter = useMemo<SettingsAdapter>(
    () => (mode === 'live' ? createLiveAdapter(SECRET_KEYS) : createDemoAdapter()),
    [mode],
  );
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [options, setOptions] = useState<OptionMap>({});
  const [secrets, setSecrets] = useState<Record<string, SecretState>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dirtyRef = useRef(new Set<string>());
  const toastSeq = useRef(0);

  const reload = useCallback(async () => {
    setLoadState('loading');
    setLoadError('');
    try {
      const snap = await adapter.loadOptions();
      setOptions(snap.options);
      setSecrets(snap.secrets);
      setLoadState('ready');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '加载失败');
      setLoadState('error');
    }
  }, [adapter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const commit = useCallback((patch: OptionMap, configured?: string[]) => {
    setOptions((o) => ({ ...o, ...patch }));
    if (configured?.length) {
      setSecrets((s) => {
        const n = { ...s };
        for (const k of configured) n[k] = 'configured';
        return n;
      });
    }
  }, []);

  const toast = useCallback((text: string, tone: ToastTone = 'info') => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t.slice(-3), { id, tone, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3800);
  }, []);

  const setDirty = useCallback((id: string, d: boolean) => {
    if (d) dirtyRef.current.add(id);
    else dirtyRef.current.delete(id);
  }, []);
  const hasDirty = useCallback(() => dirtyRef.current.size > 0, []);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  const value = useMemo<SettingsCtx>(
    () => ({ adapter, mode, loadState, loadError, options, secrets, reload, commit, toast, setDirty, hasDirty }),
    [adapter, mode, loadState, loadError, options, secrets, reload, commit, toast, setDirty, hasDirty],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="kbq-s-toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`kbq-s-toast kbq-s-toast--${t.tone}`}>
            <span className="kbq-s-toast__dot" aria-hidden="true" />
            <span>{t.text}</span>
            <button
              type="button"
              className="kbq-s-toast__x"
              aria-label="关闭提示"
              onClick={() => setToasts((x) => x.filter((i) => i.id !== t.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
