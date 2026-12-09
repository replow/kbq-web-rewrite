/**
 * 渠道运维对话框（对齐 rc.52 features/channels/components/dialogs 的端点与业务行为，不复用其 UI）：
 * 余额（查询 vs 更新）、多 Key 管理与统计、Codex 用量、Ollama 模型、上游模型更新、推理状态、卡片视图。
 * 演示模式下连接上游的动作由 demo 实现诚实拒绝，这里原样显示其原因。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { dt, fmtQuota, relTime } from '../../../lib/format'
import { CopyButton, DemoNote, Dialog, Empty, ErrorState, Loading, Pager, RowMenu, Seg, Switch, useConfirm, useToast } from '../../../components/ui'
import { Icon } from '../../../components/Icon'
import type { AdminApi } from '../api'
import type { Channel, CodexResult, InferenceMetric, InferenceStatus, MultiKeyStatus, ProviderType, UpstreamApplyResult, UpstreamDiff } from '../types'

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '未知错误')) || '未知错误'
export const isCancelled = (e: unknown) => !!e && typeof e === 'object' && (e as { code?: unknown }).code === 'AUTH_CANCELLED'
const splitList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)

export const TYPE_CODEX = 57, TYPE_OLLAMA = 4, TYPE_ADV_CUSTOM = 58, TYPE_VLLM = 62, TYPE_SGLANG = 63

function Alert({ kind = 'danger', children }: { kind?: 'danger' | 'warn'; children: ReactNode }) {
  return <div className={`alert alert-${kind}`} role={kind === 'danger' ? 'alert' : 'status'}><Icon name="info" /><div>{children}</div></div>
}

/* ======================= 余额：查看已记录值 / 从上游更新 ======================= */
export function BalanceDialog({ api, demo, c, onClose, onUpdated, onCodex }: {
  api: AdminApi; demo: boolean; c: Channel; onClose: () => void; onUpdated: (balance: number) => void; onCodex: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null)
  const [bal, setBal] = useState<{ v: number; t: number }>({ v: c.balance, t: c.balance_updated_time })
  const update = async () => {
    setBusy(true); setRes(null)
    try {
      const r = await api.updateChannelBalance(c.id)
      if (r.simulated) setRes({ ok: false, text: `演示模式不查询真实上游，余额保持 $${r.balance.toFixed(2)}（模拟）。` })
      else { const t = Math.floor(Date.now() / 1000); setBal({ v: r.balance, t }); onUpdated(r.balance); setRes({ ok: true, text: '已从上游更新余额。' }) }
    } catch (e) { setRes({ ok: false, text: `更新失败：${errMsg(e)}` }) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title={`渠道余额 · ${c.name}`}
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn btn-primary" disabled={busy} onClick={update}>{busy ? '更新中…' : '从上游更新余额'}</button></>}>
      <div className="stack">
        <p className="small text-2" style={{ margin: 0 }}>这里显示上次记录的余额。「更新余额」会请求上游余额接口并写回渠道记录（GET /api/channel/update_balance/:id），并非只读查询。</p>
        <dl className="kv-list">
          <dt>记录余额</dt><dd className="num">${bal.v.toFixed(2)}</dd>
          <dt>更新时间</dt><dd>{bal.t ? `${dt(bal.t)}（${relTime(bal.t)}）` : '从未更新'}</dd>
          <dt>已用额度</dt><dd>{fmtQuota(c.used_quota)}</dd>
        </dl>
        {c.type === TYPE_CODEX && <div className="row-wrap"><span className="small">Codex 渠道按账号用量窗口计费，余额接口可能无数据。</span><button className="btn btn-sm" onClick={onCodex}>查看 Codex 用量</button></div>}
        {demo && <DemoNote>演示模式不会请求上游余额接口。</DemoNote>}
        <div aria-live="polite">{res && <div className={`kbq-a-result ${res.ok ? 'ok' : demo ? '' : 'fail'}`}><span className="small">{res.text}</span></div>}</div>
      </div>
    </Dialog>
  )
}

/* ======================= 多 Key 管理与统计 ======================= */
const KEY_STATUS: Record<number, [string, string]> = { 1: ['启用', 'badge-ok'], 2: ['手动禁用', 'badge-danger'], 3: ['自动禁用', 'badge-warn'] }
export function MultiKeyDialog({ api, demo, c, onClose, onChanged }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [status, setStatus] = useState<'' | '1' | '2' | '3'>('')
  const [data, setData] = useState<MultiKeyStatus | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true); setErr(null)
    try { setData(await api.multiKeyStatus(c.id, { page, pageSize: size, status: status ? (Number(status) as 1 | 2 | 3) : undefined })) }
    catch (e) { setErr(errMsg(e)) } finally { setLoading(false) }
  }, [api, c.id, page, size, status])
  useEffect(() => { load() }, [load])
  const act = async (action: Parameters<AdminApi['manageMultiKey']>[1], label: string, idx?: number, danger?: string) => {
    if (danger && !await confirm({ title: label, body: danger, danger: true, confirmText: label })) return
    setBusy(true)
    try { const m = await api.manageMultiKey(c.id, action, idx); toast(`${m || `${label}完成`}${demo ? '（演示）' : ''}`); onChanged(); await load() }
    catch (e) { toast(`${label}失败：${errMsg(e)}`, 'err') } finally { setBusy(false) }
  }
  const total = data ? data.enabled_count + data.manual_disabled_count + data.auto_disabled_count : 0
  return (
    <Dialog open onClose={onClose} title={`多 Key 管理 · ${c.name}`} wide footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="stack">
        {demo && <DemoNote>演示渠道只记录密钥数量与启停状态，不保存任何密钥内容。</DemoNote>}
        {data && <div className="kbq-a-stats" role="group" aria-label="密钥统计">
          <div className="stat"><div className="k">启用</div><div className="v num ok-text">{data.enabled_count}</div></div>
          <div className="stat"><div className="k">手动禁用</div><div className="v num">{data.manual_disabled_count}</div></div>
          <div className="stat"><div className="k">自动禁用</div><div className="v num kbq-a-warn-text">{data.auto_disabled_count}</div></div>
        </div>}
        {data && total > 0 && <div className="kbq-a-meter" aria-hidden><span style={{ width: `${(data.enabled_count / total) * 100}%` }} /></div>}
        <div className="row-wrap">
          <select className="select" aria-label="按状态筛选" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1) }}>
            <option value="">全部状态</option><option value="1">启用</option><option value="2">手动禁用</option><option value="3">自动禁用</option>
          </select>
          <button className="btn btn-sm btn-ghost" onClick={load} aria-label="刷新"><Icon name="refresh" /></button>
          <span className="spacer" />
          <button className="btn btn-sm" disabled={busy} onClick={() => act('enable_all_keys', '启用全部密钥')}>全部启用</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => act('disable_all_keys', '禁用全部密钥', undefined, '禁用全部密钥后该渠道将无法提供服务。')}>全部禁用</button>
          <button className="btn btn-sm btn-danger" disabled={busy || !data || data.manual_disabled_count + data.auto_disabled_count === 0}
            onClick={() => act('delete_disabled_keys', '删除已禁用密钥', undefined, '所有已禁用（手动与自动）的密钥将被永久删除，不可恢复。')}>删除已禁用</button>
        </div>
        {loading && !data ? <Loading rows={4} /> : err ? <ErrorState message={err} onRetry={load} /> : !data?.keys.length ? <Empty title="没有符合条件的密钥" /> :
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>序号</th><th>密钥</th><th>状态</th><th>禁用时间</th><th>原因</th><th><span className="sr-only">操作</span></th></tr></thead>
            <tbody>{data.keys.map((k) => { const [l, cls] = KEY_STATUS[k.status]; return <tr key={k.index}>
              <td className="num">#{k.index + 1}</td>
              <td><span className="kbq-a-mono-cell">{k.key_preview || '—'}</span></td>
              <td><span className={`badge ${cls}`}><span className="dot" />{l}</span></td>
              <td className="small nowrap">{k.disabled_time ? dt(k.disabled_time) : '—'}</td>
              <td className="small" style={{ maxWidth: 240, overflowWrap: 'anywhere' }}>{k.reason || '—'}</td>
              <td><RowMenu label={`密钥 #${k.index + 1} 操作`} items={[
                k.status === 1 ? { label: '禁用', onClick: () => act('disable_key', '禁用密钥', k.index) } : { label: '启用', onClick: () => act('enable_key', '启用密钥', k.index) },
                'sep', { label: '删除', danger: true, onClick: () => act('delete_key', '删除密钥', k.index, `密钥 #${k.index + 1} 将被永久删除，后续序号会前移。`) },
              ]} /></td>
            </tr> })}</tbody>
          </table></div>}
        {data && <Pager page={data.page} size={size} total={data.total} onPage={setPage} onSize={(s) => { setSize(s); setPage(1) }} />}
      </div>
    </Dialog>
  )
}

/* ======================= Codex 用量 ======================= */
type Win = { used_percent?: number; reset_at?: number; reset_after_seconds?: number; limit_window_seconds?: number }
const o = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const dur = (s?: number) => {
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 0) return '—'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m} 分` : `${m} 分 ${Math.floor(s % 60)} 秒`
}
function WindowCard({ title, w }: { title: string; w: Win | null }) {
  const pct = typeof w?.used_percent === 'number' ? Math.max(0, Math.min(100, w.used_percent)) : null
  return <div className="kbq-a-tile stack-sm">
    <div className="row"><strong className="small">{title}</strong><span className="spacer" /><span className="num small">{pct === null ? '—' : `${pct.toFixed(0)}%`}</span></div>
    <div className={`kbq-a-meter${pct !== null && pct >= 90 ? ' danger' : pct !== null && pct >= 70 ? ' warn' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0} aria-label={`${title}已用`}><span style={{ width: `${pct ?? 0}%` }} /></div>
    <dl className="kv-list xs"><dt>窗口</dt><dd>{dur(w?.limit_window_seconds)}</dd><dt>重置于</dt><dd>{w?.reset_at ? dt(w.reset_at) : '—'}</dd><dt>剩余</dt><dd>{dur(w?.reset_after_seconds)}</dd></dl>
  </div>
}
export function CodexUsageDialog({ api, demo, c, onClose }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [usage, setUsage] = useState<CodexResult | null>(null)
  const [credits, setCredits] = useState<CodexResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [creditErr, setCreditErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<'' | 'load' | 'reset' | 'refresh'>('load')
  const load = useCallback(async () => {
    setBusy('load'); setErr(null)
    try { setUsage(await api.codexUsage(c.id)) } catch (e) { setErr(errMsg(e)) } finally { setBusy('') }
  }, [api, c.id])
  useEffect(() => { load() }, [load])
  const loadCredits = async () => { setCreditErr(null); try { setCredits(await api.codexResetCredits(c.id)) } catch (e) { setCreditErr(errMsg(e)) } }
  const d = usage?.data ?? {}
  const rl = o(d.rate_limit)
  const prim = (rl.primary_window ?? null) as Win | null, sec = (rl.secondary_window ?? null) as Win | null
  const avail = Number(o(d.rate_limit_reset_credits).available_count ?? o(credits?.data).available_count ?? 0) || 0
  const creditList = (Array.isArray(o(credits?.data).credits) ? o(credits?.data).credits : []) as Record<string, unknown>[]
  const reset = async () => {
    if (!await confirm({ title: '重置用量窗口', body: `将消耗 1 次重置额度（当前可用 ${avail} 次），已用的重置额度无法恢复。`, danger: true, confirmText: '确认重置' })) return
    setBusy('reset')
    try { await api.resetCodexUsage(c.id); toast('已重置用量窗口'); await load() } catch (e) { toast(`重置失败：${errMsg(e)}`, 'err') } finally { setBusy('') }
  }
  const refresh = async () => {
    setBusy('refresh')
    try { const r = await api.refreshCodexCredential(c.id); toast(`凭据已刷新${typeof r.expires_at === 'string' ? `，有效期至 ${r.expires_at}` : ''}`) } catch (e) { toast(`刷新凭据失败：${errMsg(e)}`, 'err') } finally { setBusy('') }
  }
  const limited = rl.limit_reached === true || rl.allowed === false
  return (
    <Dialog open onClose={onClose} title={`Codex 账号与用量 · ${c.name}`} wide
      footer={<><button className="btn" onClick={onClose}>关闭</button><button className="btn" disabled={!!busy} onClick={refresh}>{busy === 'refresh' ? '刷新中…' : '刷新凭据'}</button>
        <button className="btn btn-primary" disabled={!!busy} onClick={load}>{busy === 'load' ? '加载中…' : '刷新用量'}</button></>}>
      <div className="stack" aria-live="polite">
        {demo && <DemoNote>演示模式不连接 Codex 上游，无法读取账号用量。</DemoNote>}
        {err ? <Alert>{err}</Alert> : !usage ? <Loading rows={3} /> : <>
          <div className="row-wrap">
            <span className="badge badge-outline">HTTP {usage.upstream_status ?? '—'}</span>
            <span className={`badge ${limited ? 'badge-danger' : 'badge-ok'}`}>{limited ? '已受限' : '可用'}</span>
            {o(d.credits).overage_limit_reached === true && <span className="badge badge-warn">超额受限</span>}
            {o(d.spend_control).reached === true && <span className="badge badge-warn">消费受限</span>}
          </div>
          <dl className="kv-list">
            <dt>邮箱</dt><dd>{typeof d.email === 'string' ? d.email : '—'}</dd>
            <dt>套餐</dt><dd>{String(d.plan_type ?? rl.plan_type ?? '—')}</dd>
            <dt>可用重置次数</dt><dd className="num">{avail}</dd>
          </dl>
          <div className="kbq-a-grid2"><WindowCard title="5 小时窗口" w={prim} /><WindowCard title="每周窗口" w={sec} /></div>
          {Array.isArray(d.additional_rate_limits) && d.additional_rate_limits.length > 0 && <div className="stack-sm">
            <strong className="small">附加限额</strong>
            <div className="kbq-a-grid2">{(d.additional_rate_limits as Record<string, unknown>[]).map((x, i) => <WindowCard key={i} title={String(x.limit_name ?? x.metered_feature ?? `附加限额 ${i + 1}`)} w={(o(x.rate_limit).primary_window ?? x.primary_window ?? null) as Win | null} />)}</div>
          </div>}
          <div className="kbq-a-route">
            <div className="row-wrap"><strong className="small">重置额度</strong><span className="spacer" />
              <button className="btn btn-sm" onClick={loadCredits}>查看明细</button>
              <button className="btn btn-sm btn-danger" disabled={!!busy || avail <= 0} onClick={reset}>{busy === 'reset' ? '重置中…' : '使用 1 次重置'}</button></div>
            {avail <= 0 && <p className="xs muted" style={{ margin: 0 }}>没有可用的重置额度，重置按钮保持禁用。</p>}
            {creditErr && <p className="small danger-text" style={{ margin: 0 }}>{creditErr}</p>}
            {credits && (creditList.length ? <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>{creditList.map((x, i) => <li key={String(x.id ?? i)}>{String(x.title ?? `重置额度 ${i + 1}`)} · {String(x.status ?? '—')}{x.expires_at ? ` · 到期 ${String(x.expires_at)}` : ''}</li>)}</ul>
              : <p className="small muted" style={{ margin: 0 }}>上游没有返回重置额度明细。</p>)}
          </div>
          <details><summary className="small">原始 JSON</summary><pre className="kbq-a-log">{JSON.stringify(d, null, 2)}</pre><CopyButton text={JSON.stringify(d, null, 2)} label="复制 JSON" /></details>
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= Ollama 模型 ======================= */
export function OllamaDialog({ api, demo, c, onClose, onChanged }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [list, setList] = useState<string[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [pull, setPull] = useState('')
  const [busy, setBusy] = useState<'' | 'load' | 'pull' | 'apply' | 'del'>('load')
  const existing = useMemo(() => splitList(c.models), [c.models])
  const load = useCallback(async () => {
    setBusy('load'); setErr(null)
    try { const l = await api.fetchUpstreamModels({ id: c.id, type: c.type, base_url: c.base_url }); setList(l); setSel(new Set(l)) }
    catch (e) { setErr(errMsg(e)); setList(null) } finally { setBusy('') }
    api.ollamaVersion(c.id).then(setVersion, () => setVersion(null))
  }, [api, c.id, c.type, c.base_url])
  useEffect(() => { load() }, [load])
  const shown = (list ?? []).filter((m) => !filter || m.toLowerCase().includes(filter.toLowerCase()))
  const apply = async (mode: 'append' | 'replace') => {
    if (!sel.size) { toast('没有选择模型', 'warn'); return }
    const next = mode === 'replace' ? [...sel] : [...new Set([...existing, ...sel])]
    if (mode === 'replace' && !await confirm({ title: '替换渠道模型列表', body: `渠道模型列表将被替换为所选的 ${sel.size} 个模型，原有 ${existing.length} 个模型中未选中的会被移除。`, confirmText: '替换' })) return
    setBusy('apply')
    try { await api.setChannelModels(c.id, next); toast(`${mode === 'replace' ? '已替换' : '已追加'}渠道模型${demo ? '（演示）' : ''}`); onChanged() }
    catch (e) { toast(`更新模型失败：${errMsg(e)}`, 'err') } finally { setBusy('') }
  }
  const doPull = async () => {
    const name = pull.trim()
    if (!name) return
    setBusy('pull')
    try { const m = await api.ollamaPull(c.id, name); toast(m); setPull(''); await load() } catch (e) { toast(`拉取失败：${errMsg(e)}`, 'err') } finally { setBusy('') }
  }
  const del = async (m: string) => {
    if (!await confirm({ title: '删除 Ollama 模型', body: <>将在 Ollama 主机上删除模型 <span className="mono">{m}</span>，需重新拉取才能使用。</>, danger: true, confirmText: '删除' })) return
    setBusy('del')
    try { await api.ollamaDelete(c.id, m); toast(`已删除 ${m}`); await load() } catch (e) { toast(`删除失败：${errMsg(e)}`, 'err') } finally { setBusy('') }
  }
  return (
    <Dialog open onClose={onClose} title={`Ollama 模型 · ${c.name}`} wide footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="stack">
        {demo && <DemoNote>演示模式不连接 Ollama 主机：列出、拉取、删除均不可用。</DemoNote>}
        <p className="small text-2" style={{ margin: 0 }}>地址：<span className="mono">{c.base_url || '未设置 Base URL'}</span>{version && <> · Ollama {version}</>}</p>
        <form className="row-wrap" onSubmit={(e) => { e.preventDefault(); doPull() }}>
          <input className="input mono" placeholder="模型名，例如 llama3.1:8b" aria-label="要拉取的模型" value={pull} onChange={(e) => setPull(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
          <button className="btn btn-sm btn-primary" type="submit" disabled={!pull.trim() || !!busy || !c.base_url}>{busy === 'pull' ? '拉取中…（可能需要数分钟）' : '拉取模型'}</button>
        </form>
        <div aria-live="polite">{busy === 'pull' && <p className="small muted" style={{ margin: 0 }}>正在等待 Ollama 完成下载，请勿关闭此窗口。</p>}</div>
        {err ? <ErrorState message={`获取模型失败：${err}`} onRetry={load} /> : !list ? <Loading rows={3} /> : !list.length ? <Empty title="Ollama 主机上没有模型" /> : <>
          <div className="row-wrap">
            <input className="input" type="search" placeholder="筛选" aria-label="筛选模型" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set([...sel, ...shown]))}>全选</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>清空</button>
            <span className="spacer" /><span className="small muted">已选 {sel.size} / {list.length}</span>
          </div>
          <div className="kbq-a-pick" role="group" aria-label="Ollama 模型">{shown.map((m) => <div key={m} className="row" style={{ minHeight: 36 }}>
            <label style={{ flex: 1, minWidth: 0 }}><input type="checkbox" checked={sel.has(m)} onChange={(e) => { const n = new Set(sel); e.target.checked ? n.add(m) : n.delete(m); setSel(n) }} />
              <span className="mono small ellipsis">{m}</span>{existing.includes(m) && <span className="badge">已在渠道</span>}</label>
            <button className="btn btn-ghost btn-sm" aria-label={`删除 ${m}`} disabled={!!busy} onClick={() => del(m)}>删除</button>
          </div>)}</div>
          <div className="row-wrap"><span className="spacer" />
            <button className="btn btn-sm" disabled={!!busy || !sel.size} onClick={() => apply('append')}>追加到渠道</button>
            <button className="btn btn-sm btn-primary" disabled={!!busy || !sel.size} onClick={() => apply('replace')}>替换渠道模型</button></div>
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= 上游模型更新 ======================= */
export function UpstreamUpdateDialog({ api, demo, c, onClose, onChanged }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void; onChanged: () => void }) {
  const [diff, setDiff] = useState<UpstreamDiff | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [tab, setTab] = useState<'add' | 'remove'>('add')
  const [add, setAdd] = useState<Set<string>>(new Set())
  const [rm, setRm] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(true)
  const [result, setResult] = useState<UpstreamApplyResult | null>(null)
  const [applyErr, setApplyErr] = useState<string | null>(null)
  const seq = useRef(0)
  const detect = useCallback(async () => {
    const id = ++seq.current
    setBusy(true); setErr(null); setResult(null); setApplyErr(null)
    try {
      const d = await api.detectUpstreamUpdates(c.id)
      if (id !== seq.current) return
      setDiff(d); setAdd(new Set()); setRm(new Set()); setTab(d.add_models.length ? 'add' : 'remove')
    } catch (e) { if (id === seq.current) setErr(errMsg(e)) } finally { if (id === seq.current) setBusy(false) }
  }, [api, c.id])
  useEffect(() => { detect() }, [detect])
  const apply = async () => {
    setBusy(true); setApplyErr(null)
    try { setResult(await api.applyUpstreamUpdates(c.id, [...add], [...rm])); onChanged() } catch (e) { setApplyErr(errMsg(e)) } finally { setBusy(false) }
  }
  const cur = tab === 'add' ? diff?.add_models ?? [] : diff?.remove_models ?? []
  const picked = tab === 'add' ? add : rm
  const setPicked = tab === 'add' ? setAdd : setRm
  return (
    <Dialog open onClose={() => { if (!busy || !diff) onClose() }} title={`上游模型更新 · ${c.name}`} wide
      footer={<><button className="btn" onClick={onClose} disabled={busy && !!diff}>关闭</button>
        {!result && <button className="btn btn-primary" disabled={busy || !!err || (!add.size && !rm.size)} onClick={apply}>应用所选（新增 {add.size} / 移除 {rm.size}）</button>}</>}>
      <div className="stack" aria-live="polite">
        <p className="small text-2" style={{ margin: 0 }}>对比上游模型列表与渠道模型列表。新增与移除需逐项勾选，未勾选的保持不变。</p>
        {demo && <DemoNote>演示模式不连接上游，无法检测模型变化。</DemoNote>}
        {busy && !diff && !err ? <Loading rows={3} /> : err ? <ErrorState message={`检测失败：${err}`} onRetry={detect} /> : result ? <div className="kbq-a-result ok stack-sm">
          <strong>已应用</strong>
          <span className="small">新增 {result.added_models.length} 个：<span className="mono">{result.added_models.join(', ') || '—'}</span></span>
          <span className="small">移除 {result.removed_models.length} 个：<span className="mono">{result.removed_models.join(', ') || '—'}</span></span>
          {(result.remaining_models.length > 0 || result.remaining_remove_models.length > 0) && <span className="small muted">仍待处理：新增 {result.remaining_models.length}、移除 {result.remaining_remove_models.length}</span>}
        </div> : diff && <>
          <Seg label="变化类型" value={tab} onChange={setTab} options={[{ value: 'add', label: `上游新增（${diff.add_models.length}）` }, { value: 'remove', label: `上游已移除（${diff.remove_models.length}）` }]} />
          {!cur.length ? <Empty title={tab === 'add' ? '上游没有新增模型' : '没有需要移除的模型'} /> : <>
            <div className="row-wrap"><button className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set(cur))}>全选</button><button className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set())}>清空</button>
              <span className="spacer" /><span className="small muted">已选 {picked.size} / {cur.length}</span></div>
            <div className="kbq-a-pick" role="group" aria-label={tab === 'add' ? '上游新增模型' : '上游已移除模型'}>{cur.map((m) => <label key={m}>
              <input type="checkbox" checked={picked.has(m)} onChange={(e) => { const n = new Set(picked); e.target.checked ? n.add(m) : n.delete(m); setPicked(n) }} /><span className="mono small">{m}</span></label>)}</div>
          </>}
          {rm.size > 0 && <p className="small danger-text" style={{ margin: 0 }}>将从渠道模型列表移除 {rm.size} 个模型，调用这些模型的请求将不再路由到此渠道。</p>}
          {applyErr && <Alert>应用失败：{applyErr}</Alert>}
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= 推理状态（vLLM / SGLang） ======================= */
function metric(ms: InferenceMetric[], name: string, mode: 'sum' | 'max' = 'sum') {
  const v = ms.filter((m) => m.name === name).map((m) => m.value)
  if (!v.length || v.some((x) => !Number.isFinite(x) || x < 0)) return undefined
  return mode === 'max' ? Math.max(...v) : v.reduce((a, b) => a + b, 0)
}
const mean = (ms: InferenceMetric[], n: string) => { const s = metric(ms, `${n}_sum`), c = metric(ms, `${n}_count`); return s !== undefined && c ? s / c : undefined }
const fmtN = (v?: number, d = 0) => (v === undefined ? '—' : v.toLocaleString('zh-CN', { maximumFractionDigits: d }))
export function InferenceStatusDialog({ api, demo, c, onClose }: { api: AdminApi; demo: boolean; c: Channel; onClose: () => void }) {
  const provider = c.type === TYPE_SGLANG ? 'sglang' : 'vllm'
  const sg = provider === 'sglang'
  const [st, setSt] = useState<InferenceStatus | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [auto, setAuto] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setBusy(true)
    try { setSt(await api.inferenceStatus(c.id, provider)); setErr(null) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }, [api, c.id, provider])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (!auto) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [auto, load])
  const ms = st?.metrics ?? []
  const tiles: [string, string][] = st ? [
    ['运行中请求', fmtN(metric(ms, sg ? 'sglang:num_running_reqs' : 'vllm:num_requests_running'))],
    ['排队请求', fmtN(metric(ms, sg ? 'sglang:num_queue_reqs' : 'vllm:num_requests_waiting'))],
    ['KV 缓存占用', (() => { const v = sg ? metric(ms, 'sglang:token_usage', 'max') : metric(ms, 'vllm:kv_cache_usage_perc', 'max') ?? metric(ms, 'vllm:gpu_cache_usage_perc', 'max'); return v === undefined ? '—' : `${(v * 100).toFixed(1)}%` })()],
    ['累计请求', fmtN(metric(ms, sg ? 'sglang:num_requests_total' : 'vllm:request_success_total'))],
    ['平均排队时间', (() => { const v = mean(ms, sg ? 'sglang:queue_time_seconds' : 'vllm:request_queue_time_seconds'); return v === undefined ? '—' : `${(v * 1000).toFixed(0)} ms` })()],
    ['平均输出间隔', (() => { const v = sg ? mean(ms, 'sglang:inter_token_latency_seconds') ?? mean(ms, 'sglang:time_per_output_token_seconds') : mean(ms, 'vllm:request_time_per_output_token_seconds'); return v === undefined ? '—' : `${(v * 1000).toFixed(1)} ms/token` })()],
  ] : []
  return (
    <Dialog open onClose={onClose} title={`推理状态 · ${c.name}（${sg ? 'SGLang' : 'vLLM'}）`} wide
      footer={<><Switch checked={auto} onChange={setAuto} label="每 5 秒刷新" /><span className="spacer" /><button className="btn" onClick={onClose}>关闭</button><button className="btn btn-primary" disabled={busy} onClick={load}>{busy ? '读取中…' : '刷新'}</button></>}>
      <div className="stack" aria-live="polite">
        {demo && <DemoNote>演示模式不连接推理服务。</DemoNote>}
        {err && <Alert>{err}</Alert>}
        {!st && !err ? <Loading rows={3} /> : st && <>
          <p className="small muted" style={{ margin: 0 }}>采样于 {new Date(st.sampled_at).toLocaleString('zh-CN')}{st.version && ` · 版本 ${st.version}`}</p>
          <div className="row-wrap">{Object.entries(st.endpoints).map(([p, e]) => <span key={p} className={`badge ${e.status === 200 && !e.error ? 'badge-ok' : 'badge-danger'}`} title={e.error}><span className="mono">{p}</span> {e.status || '—'}</span>)}</div>
          <div className="kbq-a-grid2">{tiles.map(([k, v]) => <div key={k} className="kbq-a-tile"><div className="k">{k}</div><div className="v num">{v}</div></div>)}</div>
          {st.models.length > 0 && <div className="table-wrap"><table className="tbl"><thead><tr><th>模型</th><th>根模型</th><th>最大长度</th></tr></thead>
            <tbody>{st.models.map((m) => <tr key={m.id}><td className="mono small">{m.id}</td><td className="mono small">{m.root || '—'}</td><td className="num">{m.max_model_len ?? '—'}</td></tr>)}</tbody></table></div>}
          {st.raw_metrics && <details><summary className="small">原始指标（{ms.length} 条）</summary><pre className="kbq-a-log">{st.raw_metrics}</pre></details>}
        </>}
      </div>
    </Dialog>
  )
}

/* ======================= 卡片视图 ======================= */
const STATUS: Record<number, [string, string]> = { 1: ['启用', 'badge-ok'], 2: ['手动禁用', 'badge-danger'], 3: ['自动禁用', 'badge-warn'] }
export function ChannelCards({ rows, provById, sel, onSel, renderActions, onTag }: {
  rows: Channel[]; provById: Map<number, ProviderType>; sel: Set<number>; onSel: (s: Set<number>) => void
  renderActions: (c: Channel) => ReactNode; onTag: (tag: string) => void
}) {
  return (
    <ul className="kbq-a-cards" aria-label="渠道卡片" style={{ listStyle: 'none', margin: 0 }}>
      {rows.map((c) => {
        const [l, cls] = STATUS[c.status] ?? ['未知', '']
        const ms = splitList(c.models)
        return <li key={c.id} className="kbq-a-card" aria-selected={sel.has(c.id)}>
          <div className="kbq-a-card-head">
            <input type="checkbox" className="check" aria-label={`选择 ${c.name}`} checked={sel.has(c.id)} style={{ width: 16, height: 16, marginTop: 3 }}
              onChange={(e) => { const n = new Set(sel); e.target.checked ? n.add(c.id) : n.delete(c.id); onSel(n) }} />
            <div className="grow"><div style={{ fontWeight: 500 }} className="ellipsis" title={c.name}>{c.name}</div>
              <div className="xs muted">#{c.id} · {provById.get(c.type)?.name ?? `类型 ${c.type}`}{c.key_count > 1 ? ` · ${c.key_count} 个密钥` : ''}</div></div>
            <span className={`badge ${cls}`}><span className="dot" />{l}</span>
          </div>
          <dl>
            <dt>分组</dt><dd>{c.group}</dd>
            <dt>模型</dt><dd title={ms.join('\n')}>{ms.length} 个{ms[0] ? ` · ${ms[0]}` : ''}</dd>
            <dt>优先级 / 权重</dt><dd className="num">{c.priority} / {c.weight}</dd>
            <dt>响应</dt><dd className="num">{c.test_time ? `${(c.response_time / 1000).toFixed(2)}s · ${relTime(c.test_time)}` : '未测试'}</dd>
            <dt>余额 / 已用</dt><dd className="num">${c.balance.toFixed(2)} / {fmtQuota(c.used_quota)}</dd>
            {c.tag && <><dt>标签</dt><dd><button type="button" className="btn btn-ghost btn-sm" onClick={() => onTag(c.tag)}>{c.tag}</button></dd></>}
          </dl>
          <div className="kbq-a-card-foot">{renderActions(c)}</div>
        </li>
      })}
    </ul>
  )
}
