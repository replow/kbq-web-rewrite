// Shared UI primitives: Dialog/Drawer (focus trap, Esc, focus restore), Confirm,
// Toast, CopyButton, CodeBlock, DataTable (selection/sort/pagination/states),
// Field helpers, Switch, Pager, Empty/Error/Loading states.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { copyText } from '../lib/format'

/* ---------------- focus trap ---------------- */
// Stack of open overlays: only the topmost one reacts to Esc/Tab, so a dialog
// opened from a drawer closes alone instead of taking the drawer with it.
const overlayStack: symbol[] = []
function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  // Keep the latest onClose in a ref so inline callbacks from callers don't
  // re-run the effect (which would steal focus back to the first field on every keystroke).
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const me = Symbol('overlay')
    overlayStack.push(me)
    const prev = document.activeElement as HTMLElement | null
    const el = ref.current
    const sel = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    const t = setTimeout(() => {
      const auto = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(sel)
      auto?.focus()
    }, 0)
    const onKey = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== me) return
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() }
      if (e.key === 'Tab' && el) {
        const f = Array.from(el.querySelectorAll<HTMLElement>(sel)).filter((x) => x.offsetParent !== null || x === document.activeElement)
        if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const ov = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      clearTimeout(t); document.removeEventListener('keydown', onKey)
      const i = overlayStack.indexOf(me); if (i >= 0) overlayStack.splice(i, 1)
      // restore scroll lock only when the last overlay closes
      if (!overlayStack.length) document.body.style.overflow = ov
      prev?.focus?.()
    }
  }, [open])
  return ref
}

export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useFocusTrap(open, onClose)
  const id = useId()
  if (!open) return null
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div ref={ref} className={`dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="dialog-head"><h2 id={id}>{title}</h2><button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="关闭"><Icon name="x" /></button></div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </>, document.body)
}

export function Drawer({ open, onClose, title, children, footer, side = 'right' }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; side?: 'right' | 'left' }) {
  const ref = useFocusTrap(open, onClose)
  const id = useId()
  if (!open) return null
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div ref={ref} className={`drawer${side === 'left' ? ' left' : ''}`} role="dialog" aria-modal="true" aria-labelledby={title ? id : undefined} aria-label={title ? undefined : '导航'}>
        {title && <div className="dialog-head"><h2 id={id}>{title}</h2><button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="关闭"><Icon name="x" /></button></div>}
        <div className={title ? 'dialog-body' : ''} style={{ flex: 1, overflowY: 'auto' }}>{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </>, document.body)
}

/* ---------------- confirm ---------------- */
type ConfirmOpts = { title: string; body?: ReactNode; confirmText?: string; danger?: boolean; typeToConfirm?: string }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false)
export const useConfirm = () => useContext(ConfirmCtx)

/* ---------------- toast ---------------- */
type Toast = { id: number; text: string; kind: 'ok' | 'err' | 'warn' }
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function Providers({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-3), { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3200)
  }, [])
  const [c, setC] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const [typed, setTyped] = useState('')
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => { setTyped(''); setC({ ...o, resolve }) }), [])
  const close = (v: boolean) => { c?.resolve(v); setC(null) }
  const blocked = !!c?.typeToConfirm && typed !== c.typeToConfirm
  return (
    <ToastCtx.Provider value={push}>
      <ConfirmCtx.Provider value={confirm}>
        {children}
        <Dialog open={!!c} onClose={() => close(false)} title={c?.title ?? ''}
          footer={<><button className="btn" onClick={() => close(false)}>取消</button>
            <button className={`btn ${c?.danger ? 'btn-danger' : 'btn-primary'}`} disabled={blocked} onClick={() => close(true)} data-autofocus={c?.danger ? undefined : true}>{c?.confirmText ?? '确认'}</button></>}>
          <div className="stack-sm">
            {c?.body && <div className="text-2">{c.body}</div>}
            {c?.typeToConfirm && <div className="field"><label htmlFor="type-confirm">请输入 <code className="inline-code">{c.typeToConfirm}</code> 以确认</label><input id="type-confirm" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} data-autofocus /></div>}
          </div>
        </Dialog>
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => <div key={t.id} className={`toast ${t.kind === 'ok' ? '' : t.kind}`}>{t.text}</div>)}
        </div>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  )
}

/* ---------------- copy / code ---------------- */
export function CopyButton({ text, label = '复制', small = true, iconOnly }: { text: string; label?: string; small?: boolean; iconOnly?: boolean }) {
  const [done, setDone] = useState(false)
  const toast = useToast()
  return (
    <button type="button" className={`btn btn-ghost ${small ? 'btn-sm' : ''} ${iconOnly ? 'btn-icon' : ''}`} aria-label={iconOnly ? label : undefined}
      onClick={async () => { const ok = await copyText(text); if (ok) { setDone(true); setTimeout(() => setDone(false), 1400) } else toast('复制失败，请手动选择复制', 'err') }}>
      <Icon name={done ? 'check' : 'copy'} />{!iconOnly && (done ? '已复制' : label)}
    </button>
  )
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  return (
    <div className="code">
      <div className="code-bar"><span>{lang ?? 'text'}</span><span className="spacer" /><CopyButton text={code} /></div>
      <pre tabIndex={0} aria-label={`${lang ?? ''} 代码`}><code>{code}</code></pre>
      <div className="scroll-hint">长行可左右滑动查看</div>
    </div>
  )
}

/* ---------------- states ---------------- */
export const Loading = ({ rows = 4 }: { rows?: number }) => (
  <div className="stack-sm" style={{ padding: 16 }} aria-busy="true" aria-label="加载中">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ width: `${90 - i * 9}%` }} />)}
  </div>
)
export const Empty = ({ title = '暂无数据', children }: { title?: string; children?: ReactNode }) => (
  <div className="state"><h3>{title}</h3>{children}</div>
)
export const ErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="state" role="alert"><h3>加载失败</h3><p>{message}</p>{onRetry && <button className="btn btn-sm" onClick={onRetry}><Icon name="refresh" />重试</button>}</div>
)

/* ---------------- form bits ---------------- */
export function Field({ label, hint, error, children, htmlFor, required }: { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string; required?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}{required && <span className="danger-text" aria-hidden> *</span>}</label>
      {children}
      {error ? <div className="err" role="alert">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  )
}

export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean; id?: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-checked={checked} />
      <span className="track" />{label && <span>{label}</span>}
    </label>
  )
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

export function Pager({ page, size, total, onPage, onSize }: { page: number; size: number; total: number; onPage: (p: number) => void; onSize?: (s: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <nav className="pager" aria-label="分页">
      <span>共 {total} 条</span>
      {onSize && <select className="select" aria-label="每页条数" value={size} onChange={(e) => onSize(Number(e.target.value))}>{[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n} 条/页</option>)}</select>}
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="上一页"><Icon name="back" /></button>
      <span className="num">{page} / {pages}</span>
      <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="下一页"><Icon name="chevron" /></button>
    </nav>
  )
}

/* ---------------- data table ---------------- */
export interface Col<T> { key: string; title: ReactNode; render: (row: T) => ReactNode; sortable?: boolean; className?: string; mobile?: boolean | 'title' }
export function DataTable<T extends { id?: number | string }>({ rows, cols, loading, error, onRetry, empty, selectable, selected, onSelect, sort, onSort, rowKey, label, actions }: {
  rows: T[]; cols: Col<T>[]; loading?: boolean; error?: string | null; onRetry?: () => void; empty?: ReactNode
  selectable?: boolean; selected?: Set<any>; onSelect?: (s: Set<any>) => void; sort?: { key: string; dir: 'asc' | 'desc' }; onSort?: (k: string) => void
  rowKey?: (r: T) => any; label: string; actions?: (r: T) => ReactNode
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scrollable, setScrollable] = useState(false)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const check = () => setScrollable(el.scrollWidth > el.clientWidth + 2)
    check()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [rows, loading])
  const key = rowKey ?? ((r: T) => r.id)
  if (error) return <ErrorState message={error} onRetry={onRetry} />
  if (loading && !rows.length) return <Loading />
  if (!rows.length) return <>{empty ?? <Empty />}</>
  const allSel = selectable && rows.every((r) => selected?.has(key(r)))
  const toggleAll = () => { const s = new Set(selected); rows.forEach((r) => (allSel ? s.delete(key(r)) : s.add(key(r)))); onSelect?.(s) }
  const toggle = (k: any) => { const s = new Set(selected); s.has(k) ? s.delete(k) : s.add(k); onSelect?.(s) }
  const titleCol = cols.find((c) => c.mobile === 'title') ?? cols[0]
  return (
    <div className="has-mlist" aria-busy={loading}>
      <div ref={wrapRef} className={`table-wrap${scrollable ? ' scrollable' : ''}`} tabIndex={scrollable ? 0 : undefined} role={scrollable ? 'region' : undefined} aria-label={scrollable ? `${label}（可横向滚动）` : undefined}>
        <table className="tbl" aria-label={label}>
          <thead><tr>
            {selectable && <th className="col-check"><input type="checkbox" aria-label="全选本页" checked={!!allSel} onChange={toggleAll} /></th>}
            {cols.map((c) => <th key={c.key} className={c.className} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
              {c.sortable && onSort ? <button className="sort" onClick={() => onSort(c.key)}>{c.title}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button> : c.title}
            </th>)}
            {actions && <th className="actions"><span className="sr-only">操作</span></th>}
          </tr></thead>
          <tbody>
            {rows.map((r) => <tr key={key(r)} aria-selected={selectable ? selected?.has(key(r)) : undefined}>
              {selectable && <td className="col-check"><input type="checkbox" aria-label={`选择 ${key(r)}`} checked={!!selected?.has(key(r))} onChange={() => toggle(key(r))} /></td>}
              {cols.map((c) => <td key={c.key} className={c.className}>{c.render(r)}</td>)}
              {actions && <td className="actions">{actions(r)}</td>}
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="mlist" role="list" aria-label={label}>
        {rows.map((r) => (
          <div className="mlist-item" role="listitem" key={key(r)}>
            <div className="row">
              {selectable && <input type="checkbox" aria-label={`选择 ${key(r)}`} checked={!!selected?.has(key(r))} onChange={() => toggle(key(r))} />}
              <div style={{ fontWeight: 500, minWidth: 0, flex: 1 }}>{titleCol.render(r)}</div>
              {actions && <div className="row">{actions(r)}</div>}
            </div>
            {cols.filter((c) => c !== titleCol && c.mobile !== false).map((c) => <div className="kv" key={c.key}><span>{c.title}</span><span>{c.render(r)}</span></div>)}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------- row menu ---------------- */
export function RowMenu({ items, label = '更多操作' }: { items: ({ label: string; onClick: () => void; danger?: boolean; disabled?: boolean } | 'sep')[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key)
    setTimeout(() => ref.current?.querySelector<HTMLElement>('.menu button')?.focus(), 0)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button ref={btn} className="btn btn-ghost btn-sm btn-icon" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}><Icon name="more" /></button>
      {open && <div className="menu" role="menu" style={{ right: 0, top: '100%' }}>
        {items.map((it, i) => it === 'sep' ? <div key={i} className="sep" /> :
          <button key={i} role="menuitem" className={it.danger ? 'danger' : ''} disabled={it.disabled} onClick={() => { setOpen(false); it.onClick() }}>{it.label}</button>)}
      </div>}
    </div>
  )
}

export const StatusBadge = ({ on, onText = '启用', offText = '禁用' }: { on: boolean; onText?: string; offText?: string }) =>
  <span className={`badge ${on ? 'badge-ok' : 'badge-danger'}`}><span className="dot" />{on ? onText : offText}</span>

export function PageHead({ title, desc, actions }: { title: string; desc?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div style={{ minWidth: 0 }}><h1>{title}</h1>{desc && <div className="desc">{desc}</div>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  )
}

export function DemoNote({ children }: { children: ReactNode }) {
  return <div className="alert alert-warn" role="note"><Icon name="info" /><div>{children}</div></div>
}
