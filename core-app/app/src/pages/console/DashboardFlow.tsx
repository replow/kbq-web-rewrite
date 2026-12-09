// /dashboard/flow — rc.52 dashboard flow section. Data: GET /api/data/flow
// (admin, role ≥ 10) or /api/data/flow/self, params start/end timestamps
// (+ username for admins). Stages per role follow rc.52 lib/flow.ts
// ROLE_FLOW_STAGES. Rendered as an SVG layered flow graph plus an accessible
// link list carrying the same numbers.
import { useMemo, useState } from 'react'
import { useApi } from '../../hooks'
import { useSession } from '../../lib/session'
import { isAdmin } from '../../lib/roles'
import { compact, fmtQuota } from '../../lib/format'
import { Empty, ErrorState, Field, Loading, Seg } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { FlowGraph, type FlowLink, type FlowNode } from '../../components/charts'
import { fmtRange, RANGE_PRESETS, rolling, type DashFilters } from './DashboardShared'

interface FlowItem { user_id?: number; username?: string; node_name?: string; use_group?: string; token_id?: number; token_name?: string; channel_id?: number; channel_name?: string; model_name?: string; token_used?: number; count?: number; quota?: number }
type Kind = 'user' | 'node' | 'token' | 'group' | 'model' | 'channel'
type Metric = 'quota' | 'tokens' | 'requests'
const ROLE_STAGES: Record<'root' | 'admin' | 'user', Kind[]> = {
  root: ['user', 'node', 'token', 'group', 'model', 'channel'],
  admin: ['user', 'group', 'model', 'channel'],
  user: ['token', 'group', 'model'],
}
const KIND_LABEL: Record<Kind, string> = { user: '用户', node: '节点', token: '令牌', group: '分组', model: '模型', channel: '渠道' }
const SENSITIVE: Kind[] = ['user', 'node', 'token', 'channel']
const mask = (s: string) => (s.length <= 2 ? '••' : `${s.slice(0, 1)}••${s.slice(-1)}`)

function labelOf(kind: Kind, r: FlowItem): string {
  switch (kind) {
    case 'user': return r.username || (r.user_id ? `#${r.user_id}` : '未知用户')
    case 'node': return r.node_name || '默认节点'
    case 'token': return r.token_name || (r.token_id ? `已删除 (${r.token_id})` : '未知令牌')
    case 'group': return r.use_group || 'default'
    case 'model': return r.model_name || '未知模型'
    case 'channel': return r.channel_name ? `${r.channel_name} #${r.channel_id}` : r.channel_id ? `#${r.channel_id}` : '未知渠道'
  }
}
const metricOf = (m: Metric, r: FlowItem) => Number(m === 'quota' ? r.quota : m === 'tokens' ? r.token_used : r.count) || 0

export default function DashboardFlow() {
  const { user } = useSession()
  const admin = isAdmin(user?.role)
  const role = (user?.role ?? 0) >= 100 ? 'root' : admin ? 'admin' : 'user'
  const allStages = ROLE_STAGES[role]
  const [range, setRange] = useState<DashFilters>(() => ({ ...rolling(7), granularity: 'day', username: '', model: '' }))
  const [userDraft, setUserDraft] = useState('')
  const [metric, setMetric] = useState<Metric>('quota')
  const [visible, setVisible] = useState<Kind[]>(allStages)
  const [topN, setTopN] = useState(8)
  const [masked, setMasked] = useState(false)
  const [view, setView] = useState<'graph' | 'list'>('graph')
  const [selected, setSelected] = useState<string | null>(null)
  const q = useApi<FlowItem[]>(admin ? '/api/data/flow' : '/api/data/flow/self', { start_timestamp: range.start, end_timestamp: range.end, ...(admin && range.username ? { username: range.username } : {}) })
  const stages = allStages.filter((s) => visible.includes(s))
  const fmt = (n: number) => (metric === 'quota' ? fmtQuota(n) : compact(n))

  const graph = useMemo(() => {
    const rows = q.data ?? []
    const totals = new Map<string, number>()
    rows.forEach((r) => stages.forEach((k) => { const id = `${k}:${labelOf(k, r)}`; totals.set(id, (totals.get(id) ?? 0) + metricOf(metric, r)) }))
    const keep = new Set<string>()
    stages.forEach((k) => [...totals.entries()].filter(([id]) => id.startsWith(`${k}:`)).sort((a, b) => b[1] - a[1]).slice(0, topN).forEach(([id]) => keep.add(id)))
    const nodeId = (k: Kind, r: FlowItem) => { const id = `${k}:${labelOf(k, r)}`; return keep.has(id) ? id : `${k}:__other` }
    const nodes = new Map<string, FlowNode>(), links = new Map<string, FlowLink>()
    let sum = 0, req = 0, tok = 0
    rows.forEach((r) => {
      const v = metricOf(metric, r)
      sum += Number(r.quota) || 0; req += Number(r.count) || 0; tok += Number(r.token_used) || 0
      if (v <= 0) return
      const path = stages.map((k) => nodeId(k, r))
      path.forEach((id, i) => {
        const k = stages[i]
        const raw = id.endsWith('__other') ? `其他${KIND_LABEL[k]}` : id.slice(k.length + 1)
        const label = masked && SENSITIVE.includes(k) && !id.endsWith('__other') ? mask(raw) : raw
        const n = nodes.get(id) ?? { id, label, stage: i, value: 0 }
        n.value += v; nodes.set(id, n)
        if (i > 0) { const lk = `${path[i - 1]}>${id}`; const l = links.get(lk) ?? { source: path[i - 1], target: id, value: 0 }; l.value += v; links.set(lk, l) }
      })
    })
    // a node's value is its throughput: for middle stages incoming == outgoing
    return { nodes: [...nodes.values()], links: [...links.values()], sum, req, tok }
  }, [q.data, stages.join(','), metric, topN, masked]) // eslint-disable-line react-hooks/exhaustive-deps

  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id
  const firstTotal = graph.nodes.filter((n) => n.stage === 0).reduce((s, n) => s + n.value, 0) || 1
  const listLinks = graph.links.filter((l) => !selected || l.source === selected || l.target === selected).sort((a, b) => b.value - a.value)
  const toggleStage = (k: Kind) => setVisible((v) => { const n = v.includes(k) ? v.filter((x) => x !== k) : [...v, k]; return allStages.filter((s) => n.includes(s)).length >= 2 ? n : v })

  return (
    <div className="stack">
      <div className="card"><div className="card-body stack-sm">
        <div className="row-wrap">
          <div className="seg" role="group" aria-label="时间范围">{RANGE_PRESETS.map((r) => <button key={r.days} type="button" aria-pressed={Math.round((range.end - range.start) / 86400) === r.days} onClick={() => setRange({ ...range, ...rolling(r.days) })}>{r.label}</button>)}</div>
          <Seg label="指标" value={metric} onChange={setMetric} options={[{ value: 'quota', label: '费用' }, { value: 'tokens', label: 'Tokens' }, { value: 'requests', label: '请求数' }]} />
          <span className="spacer" />
          <Seg label="视图" value={view} onChange={setView} options={[{ value: 'graph', label: '流向图' }, { value: 'list', label: '列表' }]} />
          <button className="btn btn-sm btn-ghost btn-icon" onClick={q.reload} aria-label="刷新"><Icon name="refresh" /></button>
        </div>
        <div className="row-wrap small">
          <span className="muted">显示阶段：</span>
          {allStages.map((k) => <label key={k} className="check"><input type="checkbox" checked={visible.includes(k)} onChange={() => toggleStage(k)} />{KIND_LABEL[k]}</label>)}
          <label className="row small" style={{ gap: 6 }}>每阶段前
            <select className="select" style={{ width: 'auto', height: 32 }} value={topN} onChange={(e) => setTopN(Number(e.target.value))} aria-label="每阶段显示节点数">{[5, 8, 12, 20].map((n) => <option key={n} value={n}>{n}</option>)}</select>个</label>
          {admin && <label className="check"><input type="checkbox" checked={masked} onChange={(e) => setMasked(e.target.checked)} />隐藏敏感名称</label>}
        </div>
        {admin && <form className="row-wrap" onSubmit={(e) => { e.preventDefault(); setRange({ ...range, username: userDraft.trim() }) }}>
          <Field label="用户名（仅管理员）" htmlFor="flow-user"><input id="flow-user" className="input" style={{ maxWidth: 240 }} value={userDraft} onChange={(e) => setUserDraft(e.target.value)} placeholder="留空 = 全部用户" /></Field>
          <button className="btn btn-sm" type="submit" style={{ alignSelf: 'flex-end' }}>应用</button>
        </form>}
        <div className="xs muted">{fmtRange(range)} · 费用 {fmtQuota(graph.sum)} · 请求 {compact(graph.req)} · Tokens {compact(graph.tok)}</div>
      </div></div>

      <section className="card">
        <div className="card-head"><h2>{stages.map((s) => KIND_LABEL[s]).join(' → ')} 流向</h2><span className="spacer" />
          {selected && <button className="btn btn-sm btn-ghost" onClick={() => setSelected(null)}>清除选中：{label(selected)}</button>}
        </div>
        <div className="card-body">
          {q.loading ? <Loading rows={6} /> : q.error ? <ErrorState message={q.error} onRetry={q.reload} /> : !graph.links.length ? <Empty title="该时间段暂无流量" /> : view === 'graph' ? (
            <div className="stack-sm">
              <FlowGraph nodes={graph.nodes} links={graph.links} stages={stages.map((s) => KIND_LABEL[s])} format={fmt} selected={selected} onSelect={setSelected}
                ariaLabel={`${stages.map((s) => KIND_LABEL[s]).join('到')}的流向图，共 ${graph.nodes.length} 个节点；可用 Tab 聚焦节点，回车选中以高亮相关流向。完整数字见「列表」视图。`} />
              <p className="xs muted">悬停或聚焦节点会高亮与其相连的流向；点击节点可固定选中，并在「列表」视图中只显示相关流向。</p>
            </div>
          ) : (
            <div className="table-wrap"><table className="tbl" aria-label="流向列表">
              <thead><tr><th>来源</th><th>去向</th><th className="num">{metric === 'quota' ? '费用' : metric === 'tokens' ? 'Tokens' : '请求数'}</th><th className="num">占比</th></tr></thead>
              <tbody>{listLinks.map((l) => {
                const s = graph.nodes.find((n) => n.id === l.source)!, t = graph.nodes.find((n) => n.id === l.target)!
                return <tr key={`${l.source}>${l.target}`}><td><span className="xs muted">{stages.map((x) => KIND_LABEL[x])[s.stage]}</span> {s.label}</td><td><span className="xs muted">{stages.map((x) => KIND_LABEL[x])[t.stage]}</span> <span className={t.stage === stages.indexOf('model') ? 'mono' : ''}>{t.label}</span></td><td className="num">{fmt(l.value)}</td><td className="num">{((l.value / firstTotal) * 100).toFixed(1)}%</td></tr>
              })}</tbody>
            </table></div>
          )}
        </div>
      </section>
    </div>
  )
}
