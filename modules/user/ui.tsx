/**
 * Opus-User 模块 UI 原语（kbq-u-* 前缀，自包含，避免与 Core 组件命名冲突）。
 * 集成后如 Core 提供等价原语，可逐步替换；接口保持语义化与可访问性。
 */
import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from './format';
import { useUserModule } from './context';

/* ---------------- 图标（内联 SVG，1.5px 线） ---------------- */
const P: Record<string, string> = {
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  eyeOff: 'M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.9 M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6 M9.9 9.9a3 3 0 0 0 4.2 4.2',
  copy: 'M9 9h10v10H9z M5 15V5h10',
  check: 'M5 12l5 5 9-10',
  x: 'M6 6l12 12 M18 6 6 18',
  plus: 'M12 5v14 M5 12h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z M20 20l-4-4',
  filter: 'M4 5h16 M7 12h10 M10 19h4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
  chevL: 'M15 6l-6 6 6 6',
  chevR: 'M9 6l6 6-6 6',
  chevD: 'M6 9l6 6 6-6',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  trash: 'M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Z',
  download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
  info: 'M12 8h.01 M11 12h1v5h1 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  warn: 'M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  key: 'M15 7a4 4 0 1 1-3.9 5H3v3h3v3h3v-3h2.1A4 4 0 0 1 15 7Z',
  send: 'M4 12l16-8-6 16-3-7-7-1Z',
  stop: 'M7 7h10v10H7z',
  shield: 'M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3Z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
  image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01',
  wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z M3 7l2-3h12v3 M16 13h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 20a8 8 0 0 1 16 0',
  chart: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  code: 'M8 7l-5 5 5 5 M16 7l5 5-5 5',
  gift: 'M4 11h16v9H4z M2 7h20v4H2z M12 7v13 M12 7c-2-4-6-3-5 0 M12 7c2-4 6-3 5 0',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  sliders: 'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M14 4v4 M8 10v4 M16 16v4',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M12 7v5l3 2',
  play: 'M7 5v14l11-7Z',
};
export function Icon({ name, size = 16, className, label }: { name: keyof typeof P | string; size?: number; className?: string; label?: string }) {
  return (
    <svg className={cx('kbq-u-icon', className)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <path d={P[name] ?? P.info} />
    </svg>
  );
}

/* ---------------- 按钮 ---------------- */
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; loading?: boolean; icon?: string }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined} className={cx('kbq-u-btn', `kbq-u-btn--${variant}`, size === 'sm' && 'kbq-u-btn--sm', className)}>
      {loading ? <span className="kbq-u-spinner" aria-hidden /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}
export function IconButton({ icon, label, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }) {
  return (
    <button type="button" {...rest} aria-label={label} title={label} className={cx('kbq-u-iconbtn', className)}>
      <Icon name={icon} />
    </button>
  );
}

/* ---------------- 徽标 ---------------- */
export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'demo';
export function Badge({ tone = 'neutral', children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx('kbq-u-badge', `kbq-u-badge--${tone}`)}>
      {dot && <span className="kbq-u-dot" aria-hidden />}
      {children}
    </span>
  );
}

/** 演示模式统一提示条：每个页面顶部可见 */
export function DemoNotice({ children }: { children?: ReactNode }) {
  const { mode } = useUserModule();
  if (mode !== 'demo') return null;
  return (
    <div className="kbq-u-demo-notice" role="note">
      <Badge tone="demo">演示模式</Badge>
      <span>{children ?? '当前展示的是本机示例数据，所有写操作仅保存在浏览器本地，不会提交到后端。'}</span>
    </div>
  );
}

/* ---------------- 页面骨架 ---------------- */
export function PageHeader({ title, desc, actions, tabs }: { title: string; desc?: ReactNode; actions?: ReactNode; tabs?: ReactNode }) {
  return (
    <header className="kbq-u-pagehead">
      <div className="kbq-u-pagehead__row">
        <div className="kbq-u-pagehead__text">
          <h1 className="kbq-u-h1">{title}</h1>
          {desc && <p className="kbq-u-muted">{desc}</p>}
        </div>
        {actions && <div className="kbq-u-pagehead__actions">{actions}</div>}
      </div>
      {tabs}
    </header>
  );
}

export function Card({ title, extra, children, className, pad = true, id }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string; pad?: boolean; id?: string }) {
  const hid = useId();
  return (
    <section className={cx('kbq-u-card', className)} aria-labelledby={title ? hid : undefined} id={id}>
      {(title || extra) && (
        <div className="kbq-u-card__head">
          {title && <h2 className="kbq-u-h2" id={hid}>{title}</h2>}
          {extra && <div className="kbq-u-card__extra">{extra}</div>}
        </div>
      )}
      <div className={pad ? 'kbq-u-card__body' : undefined}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className={cx('kbq-u-stat', tone && `kbq-u-stat--${tone}`)}>
      <div className="kbq-u-stat__label">{label}</div>
      <div className="kbq-u-stat__value">{value}</div>
      {sub && <div className="kbq-u-stat__sub">{sub}</div>}
    </div>
  );
}

/* ---------------- 三态 ---------------- */
export function Loading({ rows = 4, label = '加载中' }: { rows?: number; label?: string }) {
  return (
    <div className="kbq-u-skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="kbq-u-skeleton__row" style={{ width: `${92 - (i % 3) * 14}%` }} />
      ))}
      <span className="kbq-u-sr">{label}…</span>
    </div>
  );
}
export function Empty({ title = '暂无数据', desc, action, icon = 'info' }: { title?: string; desc?: ReactNode; action?: ReactNode; icon?: string }) {
  return (
    <div className="kbq-u-empty">
      <Icon name={icon} size={28} />
      <div className="kbq-u-empty__title">{title}</div>
      {desc && <div className="kbq-u-muted">{desc}</div>}
      {action}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="kbq-u-error" role="alert">
      <Icon name="warn" size={22} />
      <div>
        <div className="kbq-u-error__title">加载失败</div>
        <div className="kbq-u-muted">{message}</div>
      </div>
      {onRetry && <Button size="sm" icon="refresh" onClick={onRetry}>重试</Button>}
    </div>
  );
}
export function Alert({ tone = 'neutral', title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  return (
    <div className={cx('kbq-u-alert', `kbq-u-alert--${tone}`)} role={tone === 'danger' ? 'alert' : 'note'}>
      <Icon name={tone === 'danger' || tone === 'warning' ? 'warn' : 'info'} />
      <div>
        {title && <div className="kbq-u-alert__title">{title}</div>}
        {children && <div className="kbq-u-alert__body">{children}</div>}
      </div>
    </div>
  );
}

/* ---------------- 表单 ---------------- */
export function Field({ label, hint, error, children, required, htmlFor, inline }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean; htmlFor?: string; inline?: boolean }) {
  return (
    <div className={cx('kbq-u-field', inline && 'kbq-u-field--inline', error && 'kbq-u-field--invalid')}>
      <label className="kbq-u-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="kbq-u-req" aria-hidden> *</span>}
      </label>
      <div className="kbq-u-field__ctl">{children}</div>
      {error ? <div className="kbq-u-field__err" role="alert">{error}</div> : hint ? <div className="kbq-u-field__hint">{hint}</div> : null}
    </div>
  );
}
export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string }) {
  return (
    <button type="button" role="switch" id={id} aria-checked={checked} aria-label={label} disabled={disabled} className={cx('kbq-u-switch', checked && 'is-on')} onClick={() => onChange(!checked)}>
      <span className="kbq-u-switch__thumb" aria-hidden />
    </button>
  );
}
export function Segmented<T extends string>({ value, options, onChange, label, size }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' }) {
  return (
    <div className={cx('kbq-u-seg', size === 'sm' && 'kbq-u-seg--sm')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={cx('kbq-u-seg__item', value === o.value && 'is-active')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function Tabs<T extends string>({ value, items, onChange, label }: { value: T; items: { value: T; label: string; href?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <nav className="kbq-u-tabs" aria-label={label}>
      <div className="kbq-u-tabs__scroller">
        {items.map((i) => (
          <a
            key={i.value}
            href={i.href ?? '#'}
            aria-current={value === i.value ? 'page' : undefined}
            className={cx('kbq-u-tabs__item', value === i.value && 'is-active')}
            onClick={(e) => {
              e.preventDefault();
              onChange(i.value);
            }}
          >
            {i.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/* ---------------- 焦点陷阱 + Esc + 焦点还原 ---------------- */
function useOverlay(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  const restore = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    restore.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const auto = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('input:not([disabled]),select,textarea,button:not([data-close])');
      (auto ?? el).focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === 'Tab' && ref.current) {
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null || x === document.activeElement);
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      restore.current?.focus?.();
    };
  }, [open, ref]);
}

export function Modal({ open, onClose, title, children, footer, size = 'md', desc }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'; desc?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const hid = useId();
  useOverlay(open, onClose, ref);
  if (!open) return null;
  return (
    <div className="kbq-u-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={cx('kbq-u-modal', `kbq-u-modal--${size}`)} role="dialog" aria-modal="true" aria-labelledby={hid} tabIndex={-1}>
        <div className="kbq-u-modal__head">
          <div>
            <h2 className="kbq-u-h2" id={hid}>{title}</h2>
            {desc && <p className="kbq-u-muted kbq-u-modal__desc">{desc}</p>}
          </div>
          <IconButton icon="x" label="关闭" onClick={onClose} data-close />
        </div>
        <div className="kbq-u-modal__body">{children}</div>
        {footer && <div className="kbq-u-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const hid = useId();
  useOverlay(open, onClose, ref);
  if (!open) return null;
  return (
    <div className="kbq-u-overlay kbq-u-overlay--drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="kbq-u-drawer" style={{ ['--kbq-u-drawer-w' as string]: `${width}px` }} role="dialog" aria-modal="true" aria-labelledby={hid} tabIndex={-1}>
        <div className="kbq-u-modal__head">
          <h2 className="kbq-u-h2" id={hid}>{title}</h2>
          <IconButton icon="x" label="关闭" onClick={onClose} data-close />
        </div>
        <div className="kbq-u-drawer__body">{children}</div>
        {footer && <div className="kbq-u-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

/** 危险操作确认；typed 存在时要求逐字输入确认文字 */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmText = '确认', danger = true, typed, busy }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children?: ReactNode; confirmText?: string; danger?: boolean; typed?: string; busy?: boolean }) {
  const [txt, setTxt] = useState('');
  const id = useId();
  useEffect(() => {
    if (!open) setTxt('');
  }, [open]);
  const ok = !typed || txt.trim() === typed;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} data-autofocus>取消</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={!ok} loading={busy} onClick={onConfirm}>{confirmText}</Button>
        </>
      }
    >
      <div className="kbq-u-stack">
        {children}
        {typed && (
          <Field label={<>请输入 <code className="kbq-u-code-inline">{typed}</code> 以确认</>} htmlFor={id}>
            <input id={id} className="kbq-u-input" value={txt} onChange={(e) => setTxt(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

/* ---------------- 表格容器（局部横向滚动 + 提示） ---------------- */
export function TableWrap({ children, label, minWidth = 860 }: { children: ReactNode; label: string; minWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (ref.current && ro) ro.observe(ref.current);
    return () => ro?.disconnect();
  }, [update, children]);
  return (
    <div className={cx('kbq-u-tablewrap', edge.left && 'has-left', edge.right && 'has-right')}>
      <div ref={ref} className="kbq-u-tablewrap__scroll" onScroll={update} tabIndex={0} role="region" aria-label={`${label}（可横向滚动）`}>
        <table className="kbq-u-table" style={{ minWidth }}>{children}</table>
      </div>
      {edge.right && <div className="kbq-u-tablewrap__hint" aria-hidden>向右滑动查看更多 →</div>}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage, onSize, sizes = [10, 20, 50, 100] }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onSize?: (s: number) => void; sizes?: number[] }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const id = useId();
  const nums: (number | '…')[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return (
    <nav className="kbq-u-pager" aria-label="分页">
      <span className="kbq-u-muted kbq-u-pager__total">共 {total.toLocaleString('zh-CN')} 条</span>
      <div className="kbq-u-pager__nums">
        <IconButton icon="chevL" label="上一页" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        {nums.map((n, i) =>
          n === '…' ? (
            <span key={'e' + i} className="kbq-u-pager__ellipsis" aria-hidden>…</span>
          ) : (
            <button key={n} type="button" className={cx('kbq-u-pager__num', n === page && 'is-active')} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>
              {n}
            </button>
          ),
        )}
        <IconButton icon="chevR" label="下一页" disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
      {onSize && (
        <div className="kbq-u-pager__size">
          <label htmlFor={id} className="kbq-u-sr">每页条数</label>
          <select id={id} className="kbq-u-select kbq-u-select--sm" value={pageSize} onChange={(e) => onSize(Number(e.target.value))}>
            {sizes.map((s) => (
              <option key={s} value={s}>{s} 条/页</option>
            ))}
          </select>
        </div>
      )}
    </nav>
  );
}

/* ---------------- 复制 / 代码 ---------------- */
export function CodeBlock({ code, lang, onCopy, copied }: { code: string; lang?: string; onCopy: () => void; copied?: boolean }) {
  return (
    <div className="kbq-u-codeblock">
      <div className="kbq-u-codeblock__bar">
        <span className="kbq-u-muted">{lang ?? 'text'}</span>
        <Button size="sm" variant="ghost" icon={copied ? 'check' : 'copy'} onClick={onCopy}>{copied ? '已复制' : '复制'}</Button>
      </div>
      <pre className="kbq-u-codeblock__pre" tabIndex={0} aria-label={`${lang ?? ''} 代码，可横向滚动`}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kbq-u-kv">
      {items.map(([k, v], i) => (
        <div key={i} className="kbq-u-kv__row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 筛选栏：桌面横排，手机折叠成「筛选」按钮展开 */
export function FilterBar({ children, actions, activeCount = 0 }: { children: ReactNode; actions?: ReactNode; activeCount?: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="kbq-u-filterbar">
      <div className="kbq-u-filterbar__toggle">
        <Button size="sm" icon="filter" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
          筛选{activeCount ? `（${activeCount}）` : ''}
        </Button>
        {actions}
      </div>
      <div id={id} className={cx('kbq-u-filterbar__fields', open && 'is-open')}>
        {children}
        <div className="kbq-u-filterbar__actions">{actions}</div>
      </div>
    </div>
  );
}

/* ---------------- 二次安全验证（X-Security-Proof） ---------------- */
import type { ProofMethod } from './types';
const PROOF_LABEL: Record<ProofMethod, string> = { '2fa': '两步验证码', password: '账户密码', passkey: 'Passkey', session: '当前会话' };

/**
 * 一次性安全验证：GET /api/verify/methods → 选择方式 → POST /api/verify → proof → onProof(proof)
 * 只有拿到 proof 才会调用 onProof；取消/失败不会触发业务请求。
 */
export function SecurityProofDialog({ open, scope, title, onClose, onProof }: { open: boolean; scope: string; title: string; onClose: () => void; onProof: (proof: string, demo: boolean) => Promise<void> | void }) {
  const { api, mode } = useUserModule();
  const [methods, setMethods] = useState<ProofMethod[] | null>(null);
  const [method, setMethod] = useState<ProofMethod>('password');
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'choose' | 'verified'>('choose');
  const sid = useId();
  useEffect(() => {
    if (!open) return;
    setSecret('');
    setErr(null);
    setStep('choose');
    setMethods(null);
    api.proofMethods(scope).then((m) => {
      setMethods(m);
      if (m.length) setMethod(m[0]);
    }).catch((e: Error) => setErr(e.message));
  }, [open, scope, api]);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.verifyProof(scope, method, secret);
      setStep('verified');
      await onProof(r.proof, r.demo);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setStep('choose');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="安全验证"
      size="sm"
      desc={<>「{title}」属于敏感操作，需要先完成一次性验证。验证凭证仅本次有效。</>}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} disabled={!methods?.length || (method !== 'passkey' && method !== 'session' && !secret)} onClick={submit}>
            {step === 'verified' ? '已验证，执行中…' : '验证并继续'}
          </Button>
        </>
      }
    >
      <div className="kbq-u-stack">
        <div className="kbq-u-muted kbq-u-mono">scope: {scope}</div>
        {!methods && !err && <Loading rows={2} />}
        {methods && methods.length === 0 && <Alert tone="warning" title="没有可用的验证方式">请先设置密码或启用两步验证。</Alert>}
        {methods && methods.length > 0 && (
          <>
            <Segmented label="验证方式" value={method} onChange={(v) => { setMethod(v); setSecret(''); setErr(null); }} options={methods.map((m) => ({ value: m, label: PROOF_LABEL[m] }))} />
            {method === 'password' && (
              <Field label="账户密码" htmlFor={sid} hint={mode === 'demo' ? '演示密码：demo1234' : undefined}>
                <input id={sid} className="kbq-u-input" type="password" autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && secret && submit()} />
              </Field>
            )}
            {method === '2fa' && (
              <Field label="6 位动态码" htmlFor={sid}>
                <input id={sid} className="kbq-u-input kbq-u-mono" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={secret} onChange={(e) => setSecret(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && secret.length === 6 && submit()} />
              </Field>
            )}
            {method === 'passkey' && <p className="kbq-u-muted">点击「验证并继续」后，浏览器会弹出 Passkey 验证。</p>}
          </>
        )}
        {err && <Alert tone="danger">{err}</Alert>}
      </div>
    </Modal>
  );
}
