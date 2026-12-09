/**
 * /redemption-codes — 兑换码管理（role≥10）。
 * 规则对齐 rc.52 web/src/features/redemption-codes：
 * - 状态 1 未使用 / 2 已禁用 / 3 已使用；「已过期」由 expired_time 计算，是虚拟筛选值 expired。
 * - 名称 1–20 字；单次生成 1–100 个；过期时间不得早于当前（0 = 永不过期）。
 * - 已使用的兑换码不可编辑、不可启停。
 * - 生成结果只在当次完整展示，可复制全部或导出 txt；列表中仅显示掩码。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryState, useTitle } from '../../../hooks'
import { copyText, dt, fmtQuota, now, QUOTA_PER_UNIT } from '../../../lib/format'
import { DataTable, DemoNote, Dialog, Drawer, Empty, Field, PageHead, Pager, RowMenu, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import { useAdmin } from '../context'
import type { Paged, Redemption } from '../types'
import '../admin-people.css'

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)) || '操作失败'
const DEMO_TAG = '（演示数据，未写入后端）'
const NAME_MAX = 20, COUNT_MAX = 100

const isExpired = (r: Redemption) => r.status === 1 && r.expired_time > 0 && r.expired_time < now()
function statusOf(r: Redemption): [string, string] {
  if (r.status === 3) return ['已使用', 'badge-outline']
  if (r.status === 2) return ['已禁用', 'badge-danger']
  if (isExpired(r)) return ['已过期', 'badge-warn']
  return ['未使用', 'badge-ok']
}

function useLoad<T>(fn: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const f = useRef(fn); f.current = fn
  const reload = useCallback(async () => {
    const id = ++seq.current
    setLoading(true); setError(null)
    try { const d = await f.current(); if (id === seq.current) setData(d) }
    catch (e) { if (id === seq.current) setError(errText(e)) }
    finally { if (id === seq.current) setLoading(false) }
  }, [])
  useEffect(() => { reload() }, [reload, key])
  return { data, loading, error, reload }
}

/** 稳定引用的回调：Core Dialog/Drawer 的焦点陷阱以 onClose 为依赖，引用变化会把焦点抢回首个输入框。 */
function useEvent<A extends unknown[]>(fn: (...a: A) => void) {
  const r = useRef(fn); r.current = fn
  return useCallback((...a: A) => r.current(...a), [])
}

const toLocal = (ts: number) => { const d = new Date(ts * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

export default function Redemptions() {
  useTitle('兑换码')
  const { api, mode } = useAdmin()
  const demo = mode === 'demo'
  const q = useQueryState()
  const toast = useToast()
  const confirm = useConfirm()
  const page = Number(q.get('p', '1')) || 1, size = Number(q.get('size', '10')) || 10
  const kw = q.get('q'), st = q.get('status')
  const list = useLoad<Paged<Redemption>>(() => api.listRedemptions({ page, pageSize: size, keyword: kw || undefined, status: st || undefined }), JSON.stringify([mode, page, size, kw, st]))
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [edit, setEdit] = useState<Redemption | 'new' | null>(null)
  const [codes, setCodes] = useState<{ name: string; keys: string[] } | null>(null)
  const rows = list.data?.items ?? []
  const filtered = !!(kw || st)
  const selRows = rows.filter((r) => sel.has(r.id))

  const run = async (fn: () => Promise<unknown>, okMsg: string | ((r: unknown) => string)) => {
    try {
      const r = await fn()
      const m = typeof okMsg === 'function' ? okMsg(r) : okMsg
      toast(demo ? m + DEMO_TAG : m); list.reload(); return true
    } catch (e) { toast(errText(e), 'err'); return false }
  }

  const toggle = (r: Redemption) => run(() => api.setRedemptionStatus([r.id], r.status !== 1), r.status === 1 ? '已禁用' : '已启用')
  const del = async (r: Redemption) => {
    if (await confirm({ title: '删除兑换码', danger: true, confirmText: '删除', body: <>删除「{r.name}」（#{r.id}）后不可恢复。{r.status === 1 && !isExpired(r) ? '该码尚未使用，删除后将无法兑换。' : ''}</> }))
      run(() => api.deleteRedemptions([r.id]), '已删除')
  }
  const bulkDel = async () => {
    const n = sel.size
    if (await confirm({ title: `删除 ${n} 个兑换码`, danger: true, confirmText: '全部删除', body: '所选兑换码将被永久删除，未使用的码也将无法兑换。' })) {
      if (await run(() => api.deleteRedemptions([...sel]), (c) => `已删除 ${typeof c === 'number' ? c : n} 个`)) setSel(new Set())
    }
  }
  const bulkStatus = async (enabled: boolean) => {
    const ids = selRows.filter((r) => r.status !== 3).map((r) => r.id)
    if (!ids.length) { toast('所选兑换码均已使用，无法启停', 'warn'); return }
    if (await run(() => api.setRedemptionStatus(ids, enabled), `已${enabled ? '启用' : '禁用'} ${ids.length} 个`)) setSel(new Set())
  }
  const clean = async () => {
    if (await confirm({ title: '清理失效兑换码', danger: true, confirmText: '清理', body: '将永久删除所有「已使用」「已禁用」「已过期」的兑换码，未使用且有效的码不受影响。此操作不可撤销。' }))
      run(() => api.deleteInvalidRedemptions(), (n) => `已清理 ${typeof n === 'number' ? n : 0} 个失效兑换码`)
  }

  return (
    <>
      <PageHead title="兑换码" desc="批量生成充值兑换码，用户在钱包页兑换后获得对应额度。"
        actions={<>
          <button className="btn" onClick={clean}><Icon name="trash" />清理失效</button>
          <button className="btn btn-primary" onClick={() => setEdit('new')}><Icon name="plus" />生成兑换码</button>
        </>} />
      <div className="stack">
        {demo && <DemoNote>演示模式：兑换码为本地示例数据，生成的码无法在任何真实站点兑换。</DemoNote>}
        <div className="card">
          <div className="toolbar" role="search">
            <input className="input" type="search" placeholder="名称或 ID" aria-label="搜索兑换码" defaultValue={kw}
              onKeyDown={(e) => e.key === 'Enter' && q.set({ q: (e.target as HTMLInputElement).value.trim() })}
              onBlur={(e) => e.target.value.trim() !== kw && q.set({ q: e.target.value.trim() })} />
            <select className="select" aria-label="状态筛选" value={st} onChange={(e) => q.set({ status: e.target.value })}>
              <option value="">全部状态</option><option value="1">未使用</option><option value="2">已禁用</option><option value="3">已使用</option><option value="expired">已过期</option>
            </select>
            {filtered && <button className="btn btn-sm btn-ghost" onClick={() => q.set({ q: '', status: '' })}>清除筛选</button>}
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost btn-icon" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
          </div>
          {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">已选 {sel.size} 项<span className="spacer" />
            <button className="btn btn-sm" onClick={() => bulkStatus(true)}>启用</button>
            <button className="btn btn-sm" onClick={() => bulkStatus(false)}>禁用</button>
            <button className="btn btn-sm btn-danger" onClick={bulkDel}>删除</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>取消</button></div>}
          <DataTable label="兑换码列表" rows={rows} loading={list.loading} error={list.error} onRetry={list.reload} selectable selected={sel} onSelect={setSel}
            empty={<Empty title={filtered ? '没有匹配的兑换码' : '还没有兑换码'}>{filtered ? <p>调整或清除筛选条件后重试。</p> : <button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}>生成兑换码</button>}</Empty>}
            cols={[
              { key: 'id', title: 'ID', mobile: false, render: (r) => <span className="num muted">{r.id}</span> },
              { key: 'name', title: '名称', mobile: 'title', render: (r) => <span className="kbq-a-name">{r.name}</span> },
              { key: 'key', title: '兑换码', render: (r) => <code className="mono small">{r.key_masked}</code> },
              { key: 'status', title: '状态', render: (r) => { const [l, c] = statusOf(r); return <span className={`badge ${c}`}>{l}</span> } },
              { key: 'quota', title: '额度', render: (r) => <span className="num">{fmtQuota(r.quota)}</span> },
              { key: 'created', title: '创建时间', mobile: false, render: (r) => <span className="small">{dt(r.created_time)}</span> },
              { key: 'exp', title: '过期时间', render: (r) => r.expired_time ? <span className={`small ${isExpired(r) ? 'danger-text' : ''}`}>{dt(r.expired_time)}</span> : <span className="small muted">永不过期</span> },
              { key: 'used', title: '兑换人 / 时间', render: (r) => r.status === 3 ? <span className="small">#{r.used_user_id} · {dt(r.redeemed_time)}</span> : <span className="muted">—</span> },
            ]}
            actions={(r) => <>
              <button className="btn btn-ghost btn-sm" disabled={r.status === 3} title={r.status === 3 ? '已使用的兑换码不可编辑' : undefined} onClick={() => setEdit(r)}>编辑</button>
              <RowMenu label={`${r.name} 更多操作`} items={[
                { label: r.status === 1 ? '禁用' : '启用', onClick: () => toggle(r), disabled: r.status === 3 },
                'sep',
                { label: '删除', danger: true, onClick: () => del(r) },
              ]} />
            </>} />
          <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(n) => { setSel(new Set()); q.set({ p: n }, false) }} onSize={(s) => q.set({ size: s })} />
        </div>
      </div>
      {edit && <RedemptionDrawer value={edit === 'new' ? null : edit} demo={demo} onClose={() => setEdit(null)}
        onSaved={(made) => { setEdit(null); list.reload(); if (made) setCodes(made) }} />}
      {codes && <CodesDialog name={codes.name} keys={codes.keys} demo={demo} onClose={() => setCodes(null)} />}
    </>
  )
}

/* ---------------- 生成 / 编辑 ---------------- */
function RedemptionDrawer({ value, demo, onClose, onSaved }: { value: Redemption | null; demo: boolean; onClose: () => void; onSaved: (made?: { name: string; keys: string[] }) => void }) {
  const { api } = useAdmin()
  const toast = useToast()
  const isNew = !value
  const [name, setName] = useState(value?.name ?? '')
  const [usd, setUsd] = useState(value ? String(value.quota / QUOTA_PER_UNIT) : '10')
  const [count, setCount] = useState('1')
  const [exp, setExp] = useState<number>(value?.expired_time ?? 0)
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setDirty(true) }
  const close = useEvent(() => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() })
  const quota = Math.round((Number.parseFloat(usd) || 0) * QUOTA_PER_UNIT)
  const preset = (days: number) => { setExp(days === 0 ? 0 : now() + days * 86400); setDirty(true) }

  const submit = async () => {
    const er: Record<string, string> = {}
    const n = name.trim()
    if (!n || n.length > NAME_MAX) er.name = `名称需为 1–${NAME_MAX} 个字符`
    const u = Number.parseFloat(usd)
    if (!Number.isFinite(u) || u <= 0) er.quota = '额度必须大于 0'
    const c = Number(count)
    if (isNew && !(Number.isInteger(c) && c >= 1 && c <= COUNT_MAX)) er.count = `数量需为 1–${COUNT_MAX} 的整数`
    if (exp !== 0 && exp < now()) er.exp = '过期时间不能早于当前时间'
    setE(er); if (Object.keys(er).length) return
    setBusy(true)
    try {
      if (isNew) {
        const keys = await api.createRedemptions({ name: n, quota, count: c, expired_time: exp })
        toast(`已生成 ${keys.length} 个兑换码` + (demo ? DEMO_TAG : ''))
        setDirty(false); onSaved({ name: n, keys })
      } else {
        await api.updateRedemption({ id: value!.id, name: n, quota, expired_time: exp })
        toast('兑换码已更新' + (demo ? DEMO_TAG : ''))
        setDirty(false); onSaved()
      }
    } catch (x) { toast(errText(x), 'err') } finally { setBusy(false) }
  }

  return (
    <Drawer open onClose={close} title={isNew ? '生成兑换码' : `编辑兑换码 · #${value!.id}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : isNew ? '生成' : '保存'}</button></>}>
      <form className="stack" onSubmit={(x) => { x.preventDefault(); submit() }} noValidate>
        <Field label="名称" htmlFor="r-name" required error={e.name} hint={`1–${NAME_MAX} 个字符，便于识别批次。`}>
          <input id="r-name" className="input" value={name} maxLength={NAME_MAX + 10} onChange={(x) => touch(setName)(x.target.value)} aria-invalid={!!e.name} data-autofocus />
        </Field>
        <Field label="额度（USD）" htmlFor="r-quota" required error={e.quota} hint={`= ${quota.toLocaleString()} quota（${QUOTA_PER_UNIT.toLocaleString()} quota = $1）`}>
          <input id="r-quota" className="input" type="number" min={0} step="0.01" inputMode="decimal" value={usd} onChange={(x) => touch(setUsd)(x.target.value)} aria-invalid={!!e.quota} />
        </Field>
        {isNew && <Field label="生成数量" htmlFor="r-count" required error={e.count} hint={`单次最多 ${COUNT_MAX} 个。`}>
          <input id="r-count" className="input" type="number" min={1} max={COUNT_MAX} step={1} value={count} onChange={(x) => touch(setCount)(x.target.value)} aria-invalid={!!e.count} />
        </Field>}
        <div className="field">
          <label htmlFor="r-exp">过期时间</label>
          <div className="row-wrap">{([['永不过期', 0], ['7 天', 7], ['30 天', 30], ['90 天', 90], ['1 年', 365]] as const).map(([l, d]) => <button key={l} type="button" className="btn btn-sm" onClick={() => preset(d)}>{l}</button>)}</div>
          {exp !== 0 && <input id="r-exp" className="input" type="datetime-local" value={toLocal(exp)} onChange={(x) => { const t = new Date(x.target.value).getTime(); if (Number.isFinite(t)) { setExp(Math.floor(t / 1000)); setDirty(true) } }} aria-invalid={!!e.exp} />}
          {e.exp ? <div className="err" role="alert">{e.exp}</div> : <div className="hint">{exp === 0 ? '永不过期' : dt(exp)}</div>}
        </div>
        {isNew && <div className="alert alert-info">生成后会一次性展示完整兑换码，请及时复制或导出；之后列表中只显示掩码。</div>}
      </form>
    </Drawer>
  )
}

/* ---------------- 一次性展示 ---------------- */
function CodesDialog({ name, keys, demo, onClose }: { name: string; keys: string[]; demo: boolean; onClose: () => void }) {
  const toast = useToast()
  const text = keys.join('\n')
  const copyAll = async () => { (await copyText(text)) ? toast(`已复制 ${keys.length} 个兑换码`) : toast('复制失败，请在文本框中手动选择复制', 'err') }
  const download = () => {
    const blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `redemption-${name.replace(/[\\/:*?"<>|\s]+/g, '_')}-${keys.length}.txt`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const close = useEvent(() => { if (!window.confirm('关闭后将无法再次查看完整兑换码，确认已保存？')) return; onClose() })
  return (
    <Dialog open onClose={close} wide title={`已生成 ${keys.length} 个兑换码`}
      footer={<><button className="btn" onClick={download}><Icon name="download" />导出 txt</button><button className="btn" onClick={copyAll}><Icon name="copy" />复制全部</button><button className="btn btn-primary" onClick={close}>完成</button></>}>
      <div className="stack-sm">
        <div className="alert alert-warn">完整兑换码仅在此展示一次，请立即复制或导出保存。{demo ? '演示模式生成的码不能在真实站点兑换。' : ''}</div>
        <label htmlFor="r-codes" className="small muted">批次「{name}」，每行一个</label>
        <textarea id="r-codes" className="textarea kbq-a-codes" readOnly value={text} onFocus={(x) => x.target.select()} />
      </div>
    </Dialog>
  )
}
