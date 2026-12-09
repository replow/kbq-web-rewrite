import { useState } from 'react'
import { Link } from 'react-router'
import { useApi, useQueryState, useTitle, useUnsavedGuard } from '../../hooks'
import { api } from '../../lib/api'
import { dt, fmtQuota, maskKey, now } from '../../lib/format'
import { reloadUser } from '../../lib/session'
import { CopyButton, DataTable, Drawer, Empty, Field, PageHead, Pager, RowMenu, Switch, useConfirm, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { CCSwitchDialog } from './KeysCCSwitch'

interface Token { id: number; name: string; key: string; status: number; remain_quota: number; unlimited_quota: boolean; used_quota: number; expired_time: number; group: string; auto_groups?: string[] | null; model_limits_enabled: boolean; model_limits: string; allow_ips: string; allow_user_quota_query?: boolean; created_time: number; accessed_time: number; cross_group_retry?: boolean }
const STATUS: Record<number, [string, string]> = { 1: ['启用', 'badge-ok'], 2: ['禁用', 'badge-danger'], 3: ['已过期', 'badge-warn'], 4: ['已耗尽', 'badge-warn'] }

export default function Keys() {
  useTitle('API 令牌')
  const q = useQueryState()
  const toast = useToast()
  const confirm = useConfirm()
  const page = Number(q.get('p', '1')), size = Number(q.get('size', '10')), kw = q.get('q'), tk = q.get('token'), st = q.get('status'), grp = q.get('group')
  // rc.52 searchApiKeys: /api/token/search accepts keyword + token (+ p/size) only.
  const list = useApi<{ items: Token[]; total: number }>(kw || tk ? '/api/token/search' : '/api/token/', { p: page, size, keyword: kw, token: tk })
  const groups = useApi<Record<string, { desc: string; ratio: number }>>('/api/user/self/groups')
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [edit, setEdit] = useState<Partial<Token> | null>(null)
  const [created, setCreated] = useState<Token[] | null>(null)
  const [cc, setCc] = useState<Token | null>(null)
  // status / group filters are applied to the loaded page (the backend search has no such parameters)
  const rows = (list.data?.items ?? []).filter((t) => (!st || String(t.status) === st) && (!grp || (grp === '__default' ? !t.group : t.group === grp)))
  const localFiltered = !!(st || grp)

  const act = async (p: Promise<any>, okMsg: string) => { const r = await p; if (r.success) { toast(okMsg); list.reload() } else toast(r.message || '操作失败', 'err'); return r }
  const setStatus = (t: Token, s: number) => act(api('PUT', '/api/token/?status_only=true', { id: t.id, status: s }), s === 1 ? '已启用' : '已禁用')
  const del = async (t: Token) => { if (await confirm({ title: '删除令牌', body: <>删除「{t.name}」后，使用该密钥的请求将立即失败，且无法恢复。</>, danger: true, confirmText: '删除' })) act(api('DELETE', `/api/token/${t.id}/`), '已删除') }
  const bulkDel = async () => { if (await confirm({ title: `删除 ${sel.size} 个令牌`, body: '所选令牌将被永久删除。', danger: true, confirmText: '全部删除' })) { await act(api('POST', '/api/token/batch', { ids: [...sel] }), `已删除 ${sel.size} 个`); setSel(new Set()) } }
  const bulkStatus = async (s: number) => { for (const id of sel) await api('PUT', '/api/token/?status_only=true', { id, status: s }); toast(`已${s === 1 ? '启用' : '禁用'} ${sel.size} 个`); setSel(new Set()); list.reload() }
  const copyKey = async (t: Token) => {
    const r = await api('POST', `/api/token/${t.id}/key`, {})
    if (!r.success) { toast(r.message || '获取密钥失败', 'err'); return }
    const k = `sk-${r.data.key}`
    try { await navigator.clipboard.writeText(k); toast('密钥已复制') } catch { setCreated([{ ...t, key: r.data.key }]) }
  }

  return (
    <>
      <PageHead title="API 令牌" desc="令牌用于调用 API。请妥善保管，不要在前端代码或公开仓库中暴露。" actions={<button className="btn btn-primary" onClick={() => setEdit({ name: '', remain_quota: 500000, unlimited_quota: false, expired_time: -1, group: '', model_limits_enabled: false, model_limits: '', allow_ips: '', allow_user_quota_query: true, auto_groups: [] })}><Icon name="plus" />新建令牌</button>} />
      <div className="card">
        <div className="toolbar" role="search">
          <input className="input" type="search" placeholder="搜索令牌名称" aria-label="搜索令牌名称" defaultValue={kw} onKeyDown={(e) => e.key === 'Enter' && q.set({ q: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== kw && q.set({ q: e.target.value })} />
          <input className="input mono" type="search" placeholder="按密钥搜索（sk-…）" aria-label="按密钥搜索" defaultValue={tk} onKeyDown={(e) => e.key === 'Enter' && q.set({ token: (e.target as HTMLInputElement).value.trim() })} onBlur={(e) => e.target.value.trim() !== tk && q.set({ token: e.target.value.trim() })} />
          <select className="select" aria-label="状态筛选" value={st} onChange={(e) => q.set({ status: e.target.value }, false)}><option value="">全部状态</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          <select className="select" aria-label="分组筛选" value={grp} onChange={(e) => q.set({ group: e.target.value }, false)}><option value="">全部分组</option><option value="__default">用户默认</option><option value="auto">auto</option>{Object.keys(groups.data ?? {}).filter((g) => g !== 'auto').map((g) => <option key={g} value={g}>{g}</option>)}</select>
          {localFiltered && <span className="xs muted" role="status">状态 / 分组筛选作用于当前页</span>}
          <span className="spacer" />
          <button className="btn btn-sm btn-ghost" onClick={list.reload} aria-label="刷新"><Icon name="refresh" /></button>
        </div>
        {sel.size > 0 && <div className="bulkbar" role="region" aria-label="批量操作">已选 {sel.size} 项<span className="spacer" />
          <button className="btn btn-sm" onClick={() => bulkStatus(1)}>启用</button><button className="btn btn-sm" onClick={() => bulkStatus(2)}>禁用</button>
          <button className="btn btn-sm btn-danger" onClick={bulkDel}>删除</button><button className="btn btn-sm btn-ghost" onClick={() => setSel(new Set())}>取消</button></div>}
        <DataTable label="令牌列表" rows={rows} loading={list.loading} error={list.error} onRetry={list.reload} selectable selected={sel} onSelect={setSel}
          empty={<Empty title={kw || tk || localFiltered ? '没有匹配的令牌' : '还没有令牌'}>{!(kw || tk || localFiltered) && <><p>创建第一个令牌即可开始调用 API。</p><button className="btn btn-sm btn-primary" onClick={() => setEdit({ name: '默认令牌', remain_quota: 0, unlimited_quota: true, expired_time: -1 })}>新建令牌</button></>}</Empty>}
          cols={[
            { key: 'name', title: '名称', mobile: 'title', render: (t) => <span style={{ fontWeight: 500 }}>{t.name}</span> },
            { key: 'status', title: '状态', render: (t) => { const [l, c] = STATUS[t.status] ?? ['未知', '']; return <span className={`badge ${c}`}>{l}</span> } },
            { key: 'key', title: '密钥', render: (t) => <span className="row"><code className="mono small">{maskKey(t.key)}</code><button className="btn btn-ghost btn-sm btn-icon" aria-label={`复制 ${t.name} 的密钥`} onClick={() => copyKey(t)}><Icon name="copy" /></button></span> },
            { key: 'quota', title: '剩余 / 已用', render: (t) => <span className="num">{t.unlimited_quota ? '无限' : fmtQuota(t.remain_quota)} / {fmtQuota(t.used_quota)}</span> },
            { key: 'group', title: '分组', render: (t) => <span>{t.group || '用户默认'}{t.group === 'auto' && t.auto_groups?.length ? <span className="xs muted"> · {t.auto_groups.join(' → ')}</span> : null}</span> },
            { key: 'created', title: '创建时间', render: (t) => <span className="num nowrap">{dt(t.created_time)}</span> },
            { key: 'exp', title: '过期时间', render: (t) => t.expired_time === -1 ? '永不过期' : <span className={t.expired_time < now() ? 'danger-text' : ''}>{dt(t.expired_time)}</span> },
            { key: 'limits', title: '限制', mobile: false, render: (t) => [t.model_limits_enabled && '模型', t.allow_ips && 'IP'].filter(Boolean).join(' · ') || '—' },
          ]}
          actions={(t) => <>
            <button className="btn btn-ghost btn-sm" onClick={() => setEdit(t)}>编辑</button>
            <RowMenu label={`${t.name} 更多操作`} items={[
              t.status === 1 ? { label: '禁用', onClick: () => setStatus(t, 2) } : { label: '启用', onClick: () => setStatus(t, 1), disabled: t.status === 3 || t.status === 4 },
              { label: '复制密钥', onClick: () => copyKey(t) }, { label: '导入到 CC Switch', onClick: () => setCc(t) }, 'sep', { label: '删除', danger: true, onClick: () => del(t) },
            ]} />
          </>} />
        <Pager page={page} size={size} total={list.data?.total ?? 0} onPage={(p) => q.set({ p }, false)} onSize={(s) => q.set({ size: s })} />
      </div>
      <CCSwitchDialog token={cc} onClose={() => setCc(null)} />
      {edit && <TokenDrawer value={edit} onClose={() => setEdit(null)} onSaved={(made) => { setEdit(null); list.reload(); reloadUser(); if (made) setCreated(made) }} />}
      {created && <Drawer open onClose={() => setCreated(null)} title="令牌密钥" footer={<button className="btn btn-primary" onClick={() => setCreated(null)}>完成</button>}>
        <div className="stack">
          <div className="alert alert-warn">请立即复制并妥善保存。可在列表中随时再次复制。</div>
          {created.map((t) => <div key={t.id} className="field"><label>{t.name}</label><div className="input-group"><input className="input mono" readOnly value={`sk-${t.key}`} aria-label={`${t.name} 密钥`} /><CopyButton text={`sk-${t.key}`} small={false} /></div></div>)}
        </div>
      </Drawer>}
    </>
  )
}

function TokenDrawer({ value, onClose, onSaved }: { value: Partial<Token>; onClose: () => void; onSaved: (made?: Token[]) => void }) {
  const isNew = !value.id
  const toast = useToast()
  const groups = useApi<Record<string, { desc: string; ratio: number }>>('/api/user/self/groups')
  const models = useApi<string[]>('/api/user/models')
  // rc.52 GET /api/token/auto-groups → { groups: global Auto order, max_count }
  const autoCfg = useApi<{ groups: string[]; max_count: number }>('/api/token/auto-groups')
  const maxAuto = Number.isInteger(autoCfg.data?.max_count) && (autoCfg.data?.max_count ?? 0) > 0 ? autoCfg.data!.max_count : 5
  const [f, setF] = useState<any>({ count: 1, allow_user_quota_query: false, ...value, expired_time: value.expired_time ?? -1, model_list: (value.model_limits ?? '').split(',').filter(Boolean), auto_groups: value.auto_groups ?? [], auto_mode: value.auto_groups?.length ? 'custom' : 'inherit' })
  const [e, setE] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsavedGuard(dirty)
  const set = (k: string, v: any) => { setF({ ...f, [k]: v }); setDirty(true) }
  const close = async () => { if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return; onClose() }
  const expPreset = (days: number) => set('expired_time', days < 0 ? -1 : now() + days * 86400)
  const toLocal = (ts: number) => { const d = new Date(ts * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

  const submit = async () => {
    const er: Record<string, string> = {}
    if (!String(f.name ?? '').trim()) er.name = '请输入名称'
    else if (String(f.name).length > 50) er.name = '名称最多 50 字'
    if (!f.unlimited_quota && (!(Number(f.remain_quota) >= 0) || f.remain_quota === '')) er.quota = '请输入有效额度'
    if (f.expired_time !== -1 && f.expired_time < now()) er.exp = '过期时间必须晚于现在'
    if (isNew && !(f.count >= 1 && f.count <= 50)) er.count = '一次可创建 1–50 个'
    if (f.allow_ips && f.allow_ips.split(/[\n,]/).some((x: string) => x.trim() && !/^[\d.:a-fA-F/]+$/.test(x.trim()))) er.ips = 'IP 格式不正确'
    if (f.model_limits_enabled && !f.model_list.length) er.models = '启用模型限制时至少选择一个模型'
    if (f.group === 'auto' && f.auto_mode === 'custom') {
      if (!f.auto_groups.length) er.auto = '请至少选择一个 Auto 分组，或改为沿用全局 Auto 顺序'
      else if (f.auto_groups.length > maxAuto) er.auto = `最多选择 ${maxAuto} 个 Auto 分组`
    }
    setE(er); if (Object.keys(er).length) return
    setBusy(true)
    const body = {
      ...f, name: f.name.trim(), remain_quota: f.unlimited_quota ? 0 : Number(f.remain_quota) || 0, model_limits: f.model_limits_enabled ? f.model_list.join(',') : '', allow_ips: (f.allow_ips ?? '').trim(),
      allow_user_quota_query: !!f.allow_user_quota_query,
      auto_groups: f.group === 'auto' && f.auto_mode === 'custom' ? f.auto_groups : [],
      cross_group_retry: f.group === 'auto' ? !!f.cross_group_retry : false,
    }
    delete body.model_list; delete body.auto_mode
    const r = await api(isNew ? 'POST' : 'PUT', '/api/token/', body)
    setBusy(false)
    if (!r.success) { toast(r.message || '保存失败', 'err'); return }
    toast(isNew ? '已创建' : '已保存'); setDirty(false)
    onSaved(isNew && Array.isArray(r.data) ? r.data : undefined)
  }
  const usd = (Number(f.remain_quota) || 0) / 500000
  return (
    <Drawer open onClose={close} title={isNew ? '新建令牌' : `编辑令牌 · ${value.name}`}
      footer={<><button className="btn" onClick={close}>取消</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : isNew ? '创建' : '保存'}</button></>}>
      <div className="stack">
        <Field label="名称" htmlFor="t-name" error={e.name} required><input id="t-name" className="input" value={f.name ?? ''} onChange={(x) => set('name', x.target.value)} aria-invalid={!!e.name} data-autofocus /></Field>
        <div className="field"><span className="label">额度</span>
          <Switch checked={!!f.unlimited_quota} onChange={(v) => set('unlimited_quota', v)} label="无限额度" />
          {!f.unlimited_quota && <><input className="input" type="number" min={0} step={50000} aria-label="额度（quota）" value={f.remain_quota ?? 0} onChange={(x) => set('remain_quota', x.target.value)} aria-invalid={!!e.quota} />
            <div className="hint">≈ ${usd.toFixed(2)}（500,000 quota = $1）{[1, 5, 10, 50].map((d) => <button key={d} type="button" className="btn btn-ghost btn-sm" onClick={() => set('remain_quota', d * 500000)}>${d}</button>)}</div></>}
          {e.quota && <div className="err">{e.quota}</div>}
        </div>
        <div className="field"><label htmlFor="t-exp">过期时间</label>
          <div className="row-wrap">{[['永不', -1], ['1 天', 1], ['7 天', 7], ['30 天', 30], ['90 天', 90]].map(([l, d]) => <button key={l} type="button" className="btn btn-sm" onClick={() => expPreset(d as number)}>{l}</button>)}</div>
          {f.expired_time !== -1 && <input id="t-exp" className="input" type="datetime-local" value={toLocal(f.expired_time)} onChange={(x) => set('expired_time', Math.floor(new Date(x.target.value).getTime() / 1000))} aria-invalid={!!e.exp} />}
          <div className="hint">{f.expired_time === -1 ? '永不过期' : dt(f.expired_time)}</div>{e.exp && <div className="err">{e.exp}</div>}
        </div>
        <Field label="分组" htmlFor="t-group" hint="留空使用账户默认分组；auto 按倍率自动选择可用分组。">
          <select id="t-group" className="select" value={f.group ?? ''} onChange={(x) => set('group', x.target.value)}>
            <option value="">用户默认</option><option value="auto">auto（自动）</option>
            {Object.entries(groups.data ?? {}).filter(([g]) => g !== 'auto').map(([g, v]) => <option key={g} value={g}>{g} · {v.desc} ×{v.ratio}</option>)}
          </select>
        </Field>
        {f.group === 'auto' && <fieldset className="field" style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 'var(--sp-3)', margin: 0 }}>
          <legend className="label" style={{ padding: '0 4px' }}>Auto 分组链</legend>
          <div className="row-wrap">
            <label className="check"><input type="radio" name="t-auto-mode" checked={f.auto_mode === 'inherit'} onChange={() => set('auto_mode', 'inherit')} />沿用全局 Auto 顺序</label>
            <label className="check"><input type="radio" name="t-auto-mode" checked={f.auto_mode === 'custom'} onChange={() => { setF({ ...f, auto_mode: 'custom', auto_groups: f.auto_groups.length ? f.auto_groups : (autoCfg.data?.groups ?? []).slice(0, maxAuto) }); setDirty(true) }} />自定义</label>
          </div>
          {f.auto_mode === 'inherit' ? <div className="hint">全局顺序：{(autoCfg.data?.groups ?? []).join(' → ') || (autoCfg.loading ? '加载中…' : autoCfg.error ? `读取失败：${autoCfg.error}` : '未配置')}</div> : <>
            <ol className="stack-sm" style={{ margin: '8px 0 0', paddingLeft: 20 }} aria-label="已选 Auto 分组（按尝试顺序）">
              {f.auto_groups.map((g: string, i: number) => <li key={g}><div className="row"><span className="mono small">{g}</span><span className="spacer" />
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} aria-label={`上移 ${g}`} onClick={() => { const a = [...f.auto_groups]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set('auto_groups', a) }}>上移</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === f.auto_groups.length - 1} aria-label={`下移 ${g}`} onClick={() => { const a = [...f.auto_groups]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set('auto_groups', a) }}>下移</button>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`移除 ${g}`} onClick={() => set('auto_groups', f.auto_groups.filter((x: string) => x !== g))}>移除</button></div></li>)}
            </ol>
            <div className="row-wrap" role="group" aria-label="可添加的分组">{Object.keys(groups.data ?? {}).filter((g) => g !== 'auto' && !f.auto_groups.includes(g)).map((g) =>
              <button key={g} type="button" className="btn btn-sm" disabled={f.auto_groups.length >= maxAuto} onClick={() => set('auto_groups', [...f.auto_groups, g])}>+ {g}</button>)}</div>
            <div className="hint">按顺序依次尝试，最多 {maxAuto} 个。</div>
          </>}
          {e.auto && <div className="err" role="alert">{e.auto}</div>}
          <Switch checked={!!f.cross_group_retry} onChange={(v) => set('cross_group_retry', v)} label="失败时跨分组重试" />
        </fieldset>}
        <div className="field"><span className="label">额度查询</span>
          <Switch checked={!!f.allow_user_quota_query} onChange={(v) => set('allow_user_quota_query', v)} label="允许通过此令牌查询账户额度" />
          <div className="hint">开启后，持有此令牌的客户端可读取所属账户的余额信息。</div>
        </div>
        <div className="field"><span className="label">模型限制</span>
          <Switch checked={!!f.model_limits_enabled} onChange={(v) => set('model_limits_enabled', v)} label="仅允许指定模型" />
          {f.model_limits_enabled && <div className="card" style={{ maxHeight: 200, overflowY: 'auto', padding: 8 }} role="group" aria-label="可用模型">
            {(models.data ?? []).map((m) => <label key={m} className="check" style={{ display: 'flex', padding: '4px 4px' }}><input type="checkbox" checked={f.model_list.includes(m)} onChange={(x) => set('model_list', x.target.checked ? [...f.model_list, m] : f.model_list.filter((y: string) => y !== m))} /><span className="mono small">{m}</span></label>)}
          </div>}
          {e.models && <div className="err">{e.models}</div>}
        </div>
        <Field label="IP 白名单" htmlFor="t-ips" error={e.ips} hint="每行一个 IP 或 CIDR，留空不限制。"><textarea id="t-ips" className="textarea mono" value={f.allow_ips ?? ''} onChange={(x) => set('allow_ips', x.target.value)} aria-invalid={!!e.ips} /></Field>
        {isNew && <Field label="创建数量" htmlFor="t-count" error={e.count} hint="批量创建时名称会追加序号。"><input id="t-count" className="input" type="number" min={1} max={50} value={f.count} onChange={(x) => set('count', Number(x.target.value))} /></Field>}
        {!isNew && <p className="small muted">创建于 {dt(value.created_time)} · 最近使用 {dt(value.accessed_time)} · <Link to={`/usage-logs/common?token=${encodeURIComponent(value.name ?? '')}`}>查看日志</Link></p>}
      </div>
    </Drawer>
  )
}
