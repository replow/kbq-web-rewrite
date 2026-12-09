import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type InputHTMLAttributes,
} from 'react';
import type { SecretState } from './types';
import type { OptionForm } from './useOptionForm';
import { getSettingsConfig, useSettings } from './context';

/* ===================================================================
 *  kbq-s 表单原语（仅本模块使用；不依赖 Core 组件以保证可独立编译）
 * =================================================================== */

export function PageHeader({ title, desc, children }: { title: string; desc?: ReactNode; children?: ReactNode }) {
  return (
    <header className="kbq-s-page__head">
      <div className="kbq-s-page__titles">
        <h1 className="kbq-s-page__title">{title}</h1>
        {desc ? <p className="kbq-s-page__desc">{desc}</p> : null}
      </div>
      {children ? <div className="kbq-s-page__tools">{children}</div> : null}
    </header>
  );
}

export function Card({
  title,
  desc,
  children,
  aside,
  tone,
}: {
  title?: ReactNode;
  desc?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  tone?: 'danger';
}) {
  return (
    <section className={`kbq-s-card${tone === 'danger' ? ' kbq-s-card--danger' : ''}`}>
      {title || aside ? (
        <div className="kbq-s-card__head">
          <div>
            {title ? <h2 className="kbq-s-card__title">{title}</h2> : null}
            {desc ? <p className="kbq-s-card__desc">{desc}</p> : null}
          </div>
          {aside ? <div className="kbq-s-card__aside">{aside}</div> : null}
        </div>
      ) : null}
      <div className="kbq-s-card__body">{children}</div>
    </section>
  );
}

export function Grid({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 | 3 }) {
  return <div className={`kbq-s-grid kbq-s-grid--${cols}`}>{children}</div>;
}

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
  wide?: boolean;
  optKey?: string;
}

export function Field({ label, hint, error, htmlFor, children, wide, optKey }: FieldProps) {
  return (
    <div className={`kbq-s-field${wide ? ' kbq-s-field--wide' : ''}${error ? ' kbq-s-field--error' : ''}`}>
      <label className="kbq-s-field__label" htmlFor={htmlFor}>
        <span>{label}</span>
        {optKey ? <code className="kbq-s-field__key" title="后端 option 键">{optKey}</code> : null}
      </label>
      {children}
      {error ? (
        <p className="kbq-s-field__error" id={htmlFor ? `${htmlFor}-err` : undefined} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="kbq-s-field__hint" id={htmlFor ? `${htmlFor}-hint` : undefined}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type InputBase = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'form'>;

/** 绑定到 OptionForm 的文本框 */
export function TextField({
  form,
  k,
  label,
  hint,
  placeholder,
  type = 'text',
  wide,
  suffix,
  inputMode,
  ...rest
}: {
  form: OptionForm;
  k: string;
  label: ReactNode;
  hint?: ReactNode;
  type?: 'text' | 'url' | 'email' | 'number';
  wide?: boolean;
  suffix?: ReactNode;
} & InputBase) {
  const id = useId();
  const err = form.errors[k];
  return (
    <Field label={label} hint={hint} error={err} htmlFor={id} wide={wide} optKey={k}>
      <div className="kbq-s-inputwrap">
        <input
          id={id}
          className="kbq-s-input"
          type={type === 'number' ? 'text' : type}
          inputMode={inputMode ?? (type === 'number' ? 'decimal' : undefined)}
          value={form.get(k)}
          placeholder={placeholder}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? `${id}-err` : hint ? `${id}-hint` : undefined}
          onChange={(e) => form.set(k, e.target.value)}
          {...rest}
        />
        {suffix ? <span className="kbq-s-inputwrap__suffix">{suffix}</span> : null}
      </div>
    </Field>
  );
}

export function TextArea({
  form,
  k,
  label,
  hint,
  rows = 4,
  placeholder,
  mono,
  wide = true,
}: {
  form: OptionForm;
  k: string;
  label: ReactNode;
  hint?: ReactNode;
  rows?: number;
  placeholder?: string;
  mono?: boolean;
  wide?: boolean;
}) {
  const id = useId();
  const err = form.errors[k];
  return (
    <Field label={label} hint={hint} error={err} htmlFor={id} wide={wide} optKey={k}>
      <textarea
        id={id}
        className={`kbq-s-textarea${mono ? ' kbq-s-mono' : ''}`}
        rows={rows}
        value={form.get(k)}
        placeholder={placeholder}
        spellCheck={!mono}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${id}-err` : hint ? `${id}-hint` : undefined}
        onChange={(e) => form.set(k, e.target.value)}
      />
    </Field>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  desc,
  disabled,
  optKey,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  desc?: ReactNode;
  disabled?: boolean;
  optKey?: string;
}) {
  const id = useId();
  return (
    <div className={`kbq-s-switchrow${disabled ? ' is-disabled' : ''}`}>
      <div className="kbq-s-switchrow__text">
        <label htmlFor={id} className="kbq-s-switchrow__label">
          {label}
          {optKey ? <code className="kbq-s-field__key">{optKey}</code> : null}
        </label>
        {desc ? (
          <p className="kbq-s-switchrow__desc" id={`${id}-d`}>
            {desc}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={desc ? `${id}-d` : undefined}
        disabled={disabled}
        className="kbq-s-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="kbq-s-switch__thumb" aria-hidden="true" />
      </button>
    </div>
  );
}

export function BoolField({ form, k, label, desc, disabled }: { form: OptionForm; k: string; label: ReactNode; desc?: ReactNode; disabled?: boolean }) {
  return <Switch checked={form.bool(k)} onChange={(b) => form.setBool(k, b)} label={label} desc={desc} disabled={disabled} optKey={k} />;
}

export function SelectField({
  form,
  k,
  label,
  hint,
  options,
  wide,
}: {
  form: OptionForm;
  k: string;
  label: ReactNode;
  hint?: ReactNode;
  options: { value: string; label: string }[];
  wide?: boolean;
}) {
  const id = useId();
  const err = form.errors[k];
  return (
    <Field label={label} hint={hint} error={err} htmlFor={id} wide={wide} optKey={k}>
      <select id={id} className="kbq-s-select" value={form.get(k)} onChange={(e) => form.set(k, e.target.value)} aria-invalid={err ? true : undefined}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** 分段选择（单选按钮组） */
export function Segmented({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label: string;
}) {
  return (
    <div className="kbq-s-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`kbq-s-seg__btn${value === o.value ? ' is-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ----------------------------- 密钥：只写 ----------------------------- */

export function SecretField({
  form,
  k,
  label,
  state,
  hint,
}: {
  form: OptionForm;
  k: string;
  label: ReactNode;
  state: SecretState | undefined;
  hint?: ReactNode;
}) {
  const id = useId();
  const [reveal, setReveal] = useState(false);
  const draft = form.secretDraft[k] ?? '';
  const err = form.errors[k];
  const badge =
    state === 'configured' ? (
      <span className="kbq-s-badge kbq-s-badge--ok">已配置</span>
    ) : state === 'empty' ? (
      <span className="kbq-s-badge">未配置</span>
    ) : (
      <span className="kbq-s-badge" title="后端不回显密钥，无法得知是否已设置">状态未知</span>
    );
  return (
    <Field
      label={
        <>
          {label} {badge}
        </>
      }
      hint={
        hint ??
        (state === 'configured'
          ? '出于安全原因不显示已保存的值。留空 = 保持原值不变；输入新值将覆盖。'
          : '只写字段：保存后不会再回显。')
      }
      error={err}
      htmlFor={id}
      optKey={k}
    >
      <div className="kbq-s-inputwrap">
        <input
          id={id}
          className="kbq-s-input kbq-s-mono"
          type={reveal ? 'text' : 'password'}
          autoComplete="new-password"
          spellCheck={false}
          value={draft}
          placeholder={state === 'configured' ? '••••••••（已配置，留空不修改）' : '输入以设置'}
          onChange={(e) => form.setSecret(k, e.target.value)}
        />
        {draft ? (
          <button type="button" className="kbq-s-inputwrap__btn" onClick={() => setReveal((r) => !r)} aria-label={reveal ? '隐藏刚输入的值' : '显示刚输入的值'}>
            {reveal ? '隐藏' : '显示'}
          </button>
        ) : null}
      </div>
    </Field>
  );
}

/* ----------------------------- JSON 编辑 ----------------------------- */

export function JsonField({
  form,
  k,
  label,
  hint,
  rows = 8,
  example,
}: {
  form: OptionForm;
  k: string;
  label: ReactNode;
  hint?: ReactNode;
  rows?: number;
  example?: string;
}) {
  const id = useId();
  const err = form.errors[k];
  const fmt = () => {
    try {
      form.set(k, JSON.stringify(JSON.parse(form.get(k) || 'null'), null, 2));
    } catch {
      /* 保持原样，校验会提示 */
    }
  };
  return (
    <Field label={label} hint={hint} error={err} htmlFor={id} wide optKey={k}>
      <div className="kbq-s-json">
        <div className="kbq-s-json__bar">
          <span className="kbq-s-json__tag">JSON</span>
          {example ? (
            <button type="button" className="kbq-s-linkbtn" onClick={() => form.set(k, example)}>
              填入示例
            </button>
          ) : null}
          <button type="button" className="kbq-s-linkbtn" onClick={fmt}>
            格式化
          </button>
        </div>
        <textarea
          id={id}
          className="kbq-s-textarea kbq-s-mono kbq-s-json__ta"
          rows={rows}
          spellCheck={false}
          value={form.get(k)}
          aria-invalid={err ? true : undefined}
          onChange={(e) => form.set(k, e.target.value)}
        />
      </div>
    </Field>
  );
}

/** 可视化 / JSON 视图切换 */
export function ViewToggle({ value, onChange }: { value: 'visual' | 'json'; onChange: (v: 'visual' | 'json') => void }) {
  return (
    <Segmented
      label="编辑方式"
      value={value}
      onChange={(x) => onChange(x as 'visual' | 'json')}
      options={[
        { value: 'visual', label: '可视化' },
        { value: 'json', label: 'JSON' },
      ]}
    />
  );
}

/* ----------------------------- 底部操作条 ----------------------------- */

export function FormActions({ form, extra, saveLabel = '保存设置' }: { form: OptionForm; extra?: ReactNode; saveLabel?: string }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const n = form.changedKeys.length;
  return (
    <div className={`kbq-s-actions${form.dirty ? ' is-dirty' : ''}`}>
      <div className="kbq-s-actions__status" aria-live="polite">
        {form.dirty ? (
          <>
            <span className="kbq-s-dot kbq-s-dot--warn" aria-hidden="true" />
            {n} 项未保存
          </>
        ) : (
          <span className="kbq-s-muted">无未保存修改</span>
        )}
      </div>
      <div className="kbq-s-actions__btns">
        {extra}
        <button type="button" className="kbq-s-btn" disabled={!form.dirty || form.saving} onClick={() => setConfirmReset(true)}>
          重置
        </button>
        <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={form.saving} onClick={() => void form.save()}>
          {form.saving ? '保存中…' : saveLabel}
        </button>
      </div>
      <ConfirmDialog
        open={confirmReset}
        title="放弃未保存的修改？"
        body={`将撤销本页 ${n} 项修改，恢复为最后一次加载/保存的值。`}
        confirmLabel="放弃修改"
        danger
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          form.reset();
          setConfirmReset(false);
        }}
      />
    </div>
  );
}

/* ----------------------------- 弹窗 / 抽屉 ----------------------------- */

function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const restore = useRef<Element | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    restore.current = document.activeElement;
    const node = ref.current;
    const sel = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    const t = window.setTimeout(() => {
      const first = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>(sel);
      first?.focus();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      const els = Array.from(node.querySelectorAll<HTMLElement>(sel)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      const r = restore.current as HTMLElement | null;
      if (r && typeof r.focus === 'function') window.setTimeout(() => r.focus(), 0);
    };
  }, [open]);
  return ref;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = 'md',
  variant = 'dialog',
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dialog' | 'drawer';
}) {
  const ref = useFocusTrap(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return (
    <div className={`kbq-s-overlay kbq-s-overlay--${variant}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`kbq-s-modal kbq-s-modal--${size} kbq-s-modal--${variant}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="kbq-s-modal__head">
          <h2 id={titleId} className="kbq-s-modal__title">
            {title}
          </h2>
          <button type="button" className="kbq-s-iconbtn" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="kbq-s-modal__body">{children}</div>
        {footer ? <div className="kbq-s-modal__foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = '确认',
  danger,
  requireText,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** 强确认：需要输入指定文本 */
  requireText?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const id = useId();
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  const ok = !requireText || typed.trim() === requireText;
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <button type="button" className="kbq-s-btn" onClick={onCancel} data-autofocus={requireText ? undefined : true}>
            取消
          </button>
          <button
            type="button"
            className={`kbq-s-btn ${danger ? 'kbq-s-btn--danger' : 'kbq-s-btn--primary'}`}
            disabled={!ok || busy}
            onClick={onConfirm}
          >
            {busy ? '处理中…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="kbq-s-confirm">{body}</div>
      {requireText ? (
        <div className="kbq-s-field">
          <label htmlFor={id} className="kbq-s-field__label">
            请输入 <code className="kbq-s-code">{requireText}</code> 以确认
          </label>
          <input id={id} className="kbq-s-input" value={typed} onChange={(e) => setTyped(e.target.value)} data-autofocus autoComplete="off" />
        </div>
      ) : null}
    </Modal>
  );
}

/* ----------------------------- 杂项 ----------------------------- */

export function Callout({ tone = 'info', title, children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: ReactNode; children: ReactNode }) {
  return (
    <div className={`kbq-s-callout kbq-s-callout--${tone}`} role={tone === 'danger' ? 'alert' : 'note'}>
      {title ? <strong className="kbq-s-callout__title">{title}</strong> : null}
      <div>{children}</div>
    </div>
  );
}

export function Empty({ title, desc, action }: { title: string; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="kbq-s-empty">
      <p className="kbq-s-empty__title">{title}</p>
      {desc ? <p className="kbq-s-empty__desc">{desc}</p> : null}
      {action}
    </div>
  );
}

export function CopyField({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const id = useId();
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      const el = document.getElementById(id) as HTMLInputElement | null;
      el?.select();
    }
  }, [value, id]);
  return (
    <Field label={label} hint={hint} htmlFor={id} wide>
      <div className="kbq-s-inputwrap">
        <input id={id} className="kbq-s-input kbq-s-mono" readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="kbq-s-inputwrap__btn" onClick={() => void copy()} disabled={!value}>
          {copied ? '已复制' : '复制'}
        </button>
      </div>
    </Field>
  );
}

export function TableWrap({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => setScrollable(el.scrollWidth > el.clientWidth + 1);
    upd();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(upd) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [children]);
  return (
    <div className="kbq-s-tablebox">
      {scrollable ? <p className="kbq-s-tablebox__hint">← 可左右滑动查看更多列 →</p> : null}
      <div ref={ref} className="kbq-s-tablewrap" role="region" aria-label={label} tabIndex={0}>
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="kbq-s-skel" aria-busy="true" aria-label="正在加载">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="kbq-s-skel__row" style={{ width: `${60 + ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' | 'danger' | 'accent' }) {
  return <span className={`kbq-s-badge${tone ? ` kbq-s-badge--${tone}` : ''}`}>{children}</span>;
}

/** 列表编辑器的行内移动按钮 */
export function MoveBtns({ index, length, onMove, label }: { index: number; length: number; onMove: (from: number, to: number) => void; label: string }) {
  return (
    <span className="kbq-s-move">
      <button type="button" className="kbq-s-iconbtn" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label={`上移 ${label}`}>
        ↑
      </button>
      <button type="button" className="kbq-s-iconbtn" disabled={index === length - 1} onClick={() => onMove(index, index + 1)} aria-label={`下移 ${label}`}>
        ↓
      </button>
    </span>
  );
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const n = arr.slice();
  const [x] = n.splice(from, 1);
  n.splice(to, 0, x);
  return n;
}

/**
 * 设置模块内的站内链接：单页跳转；本页有未保存修改时先确认（与侧栏导航的未保存守卫一致）。
 * Ctrl/⌘/Shift 点击保持浏览器默认行为（新标签页）。
 */
export function SettingsLink({ to, children }: { to: string; children: ReactNode }) {
  const { hasDirty } = useSettings();
  const [ask, setAsk] = useState(false);
  return (
    <>
      <a
        href={to}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          if (hasDirty()) setAsk(true);
          else getSettingsConfig().navigate(to);
        }}
      >
        {children}
      </a>
      <ConfirmDialog
        open={ask}
        title="有未保存的修改"
        body="离开本页会丢失尚未保存的修改。确定离开吗？"
        confirmLabel="离开并丢弃"
        danger
        onCancel={() => setAsk(false)}
        onConfirm={() => {
          setAsk(false);
          getSettingsConfig().navigate(to);
        }}
      />
    </>
  );
}
