import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { getSettingsConfig, SettingsProvider, useSettings } from './context';
import { GROUPS, SECTIONS, findSection, resolveSettingsPath, type SectionDef } from './registry';
import { ConfirmDialog, Skeleton } from './ui';
import { resetDemoSettings } from './demoData';
import type { SettingsMode } from './types';
import './settings.css';

/* ===================================================================
 *  超管系统设置壳：左侧分组导航（桌面） / 单行头 + 抽屉（手机）
 *  - 权限：role === 100，否则渲染 403（主路由也应在 beforeLoad 守卫）
 *  - 非法 section 回落到分组默认页（与原版一致）
 * =================================================================== */

export interface SettingsShellProps {
  /** 当前完整路径，如 /system-settings/billing/payment */
  pathname: string;
  /** 覆盖模块级 mode */
  mode?: SettingsMode;
  role?: number | null;
  navigate?: (to: string) => void;
}

export function SettingsShell(props: SettingsShellProps) {
  const cfg = getSettingsConfig();
  const role = props.role !== undefined ? props.role : cfg.getRole();
  if (role !== 100) return <Forbidden role={role} />;
  return (
    <SettingsProvider mode={props.mode ?? cfg.mode}>
      <ShellInner pathname={props.pathname} navigate={props.navigate ?? cfg.navigate} />
    </SettingsProvider>
  );
}

function Forbidden({ role }: { role: number | null | undefined }) {
  return (
    <div className="kbq-s-root">
      <div className="kbq-s-forbidden" role="alert">
        <p className="kbq-s-forbidden__code">403</p>
        <h1 className="kbq-s-forbidden__title">仅超级管理员可访问系统设置</h1>
        <p className="kbq-s-muted">
          当前角色：{role == null ? '未登录' : role >= 10 ? `管理员（role=${role}）` : `普通用户（role=${role}）`}。系统设置要求 role = 100。
        </p>
      </div>
    </div>
  );
}

function ShellInner({ pathname, navigate }: { pathname: string; navigate: (to: string) => void }) {
  const { mode, loadState, loadError, reload, hasDirty } = useSettings();
  const resolved = resolveSettingsPath(pathname);
  const current = findSection(resolved.group, resolved.section) ?? SECTIONS[0];
  const [drawer, setDrawer] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [confirmDemoReset, setConfirmDemoReset] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);

  // 非法/缺省 section → 替换为规范路径
  useEffect(() => {
    if (resolved.redirected) navigate(resolved.canonical);
  }, [resolved.redirected, resolved.canonical, navigate]);

  const go = useCallback(
    (to: string) => {
      setDrawer(false);
      if (to === resolved.canonical) return;
      if (hasDirty()) {
        setPending(to);
        return;
      }
      navigate(to);
    },
    [hasDirty, navigate, resolved.canonical],
  );

  // 切页后焦点移到主标题，便于读屏
  useEffect(() => {
    const h = mainRef.current?.querySelector<HTMLElement>('h1');
    if (h) {
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
    }
    mainRef.current?.scrollTo?.({ top: 0 });
  }, [current.group, current.id]);

  useEffect(() => {
    if (!drawer) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [drawer]);

  const groupTitle = GROUPS.find((g) => g.id === current.group)?.title ?? '';
  const Page = current.component as ComponentType;

  return (
    <div className="kbq-s-root">
      {mode === 'demo' ? (
        <div className="kbq-s-demobar" role="note">
          <span className="kbq-s-badge kbq-s-badge--warn">演示模式</span>
          <span>数据保存在本浏览器，不会写入任何服务器；发信、支付、OAuth 发现、更新检查等外部动作会明确拒绝执行。</span>
          <button type="button" className="kbq-s-linkbtn" onClick={() => setConfirmDemoReset(true)}>
            重置演示数据
          </button>
        </div>
      ) : null}

      <div className="kbq-s-mobilebar">
        <button type="button" className="kbq-s-btn kbq-s-btn--ghost" aria-expanded={drawer} aria-controls="kbq-s-nav" onClick={() => setDrawer(true)}>
          ☰ 设置菜单
        </button>
        <span className="kbq-s-mobilebar__crumb">
          {groupTitle} / <strong>{current.title}</strong>
        </span>
      </div>

      <div className="kbq-s-layout">
        {drawer ? <div className="kbq-s-scrim" onClick={() => setDrawer(false)} aria-hidden="true" /> : null}
        <nav id="kbq-s-nav" className={`kbq-s-nav${drawer ? ' is-open' : ''}`} aria-label="系统设置导航">
          <div className="kbq-s-nav__head">
            <span className="kbq-s-nav__title">系统设置</span>
            <button type="button" className="kbq-s-iconbtn kbq-s-nav__close" aria-label="关闭菜单" onClick={() => setDrawer(false)}>
              ×
            </button>
          </div>
          <div className="kbq-s-nav__search">
            <input
              className="kbq-s-input"
              type="search"
              placeholder="搜索设置…"
              aria-label="搜索设置项"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <NavList current={current} filter={filter} onGo={go} />
        </nav>

        <main ref={mainRef} className="kbq-s-main" aria-labelledby="kbq-s-page-title">
          <p className="kbq-s-crumb">
            系统设置 <span aria-hidden="true">/</span> {groupTitle}
          </p>
          {loadState === 'loading' ? (
            <>
              <h1 className="kbq-s-page__title" id="kbq-s-page-title">
                {current.title}
              </h1>
              <Skeleton rows={8} />
            </>
          ) : loadState === 'error' ? (
            <div className="kbq-s-errorbox" role="alert">
              <h1 className="kbq-s-page__title" id="kbq-s-page-title">
                {current.title}
              </h1>
              <p>无法读取系统设置：{loadError}</p>
              <p className="kbq-s-muted">GET /api/option/ 失败。若为 401/403，请确认当前账号为超级管理员且登录未过期。</p>
              <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => void reload()}>
                重试
              </button>
            </div>
          ) : (
            <Page key={`${current.group}/${current.id}`} />
          )}
        </main>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title="有未保存的修改"
        body="离开本页会丢失尚未保存的修改。确定离开吗？"
        confirmLabel="离开并丢弃"
        danger
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const to = pending;
          setPending(null);
          if (to) navigate(to);
        }}
      />
      <ConfirmDialog
        open={confirmDemoReset}
        title="重置演示数据？"
        body="清除本浏览器中保存的演示设置，恢复初始种子数据。不会影响任何服务器。"
        confirmLabel="重置"
        danger
        onCancel={() => setConfirmDemoReset(false)}
        onConfirm={() => {
          resetDemoSettings();
          setConfirmDemoReset(false);
          void reload();
        }}
      />
    </div>
  );
}

function NavList({ current, filter, onGo }: { current: SectionDef; filter: string; onGo: (to: string) => void }) {
  const q = filter.trim().toLowerCase();
  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({
        ...g,
        items: SECTIONS.filter(
          (s) => s.group === g.id && (!q || s.title.toLowerCase().includes(q) || s.id.includes(q) || s.keywords.some((k) => k.toLowerCase().includes(q))),
        ),
      })).filter((g) => g.items.length > 0),
    [q],
  );
  if (!groups.length) return <p className="kbq-s-nav__empty">没有匹配「{filter}」的设置</p>;
  return (
    <div className="kbq-s-nav__groups">
      {groups.map((g) => (
        <div key={g.id} className="kbq-s-nav__group">
          <p className="kbq-s-nav__gtitle">{g.title}</p>
          <ul>
            {g.items.map((s) => {
              const href = `/system-settings/${s.group}/${s.id}`;
              const on = s.group === current.group && s.id === current.id;
              return (
                <li key={s.id}>
                  <a
                    href={href}
                    className={`kbq-s-nav__item${on ? ' is-on' : ''}`}
                    aria-current={on ? 'page' : undefined}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      onGo(href);
                    }}
                  >
                    {s.title}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
