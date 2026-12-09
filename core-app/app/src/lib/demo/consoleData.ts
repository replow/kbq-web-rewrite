// Demo-only handlers for the console data pages (dashboard analytics, flow,
// performance summary, audit, drawing/task logs, log export, user info,
// token auto-groups, channel-affinity cache stats). Response shapes follow
// rc.52 (web/src/features/{dashboard,usage-logs,keys}/types.ts). Everything is
// generated locally: images are SVG data URLs and audio is a WAV data URL built
// in memory, so demo mode makes no network request.
type Resp = { success: boolean; message?: string; data?: any }
const ok = (data?: any, message = ''): Resp => ({ success: true, message, data })
const fail = (message: string): Resp => ({ success: false, message })
const NOW = () => Math.floor(Date.now() / 1000)

function page<T>(rows: T[], p: any) {
  const pageNo = Math.max(1, Number(p?.p ?? 1))
  const size = Math.max(1, Math.min(100, Number(p?.page_size ?? 10)))
  return { items: rows.slice((pageNo - 1) * size, pageNo * size), total: rows.length, page: pageNo, page_size: size }
}
const num = (v: any) => (v === undefined || v === null || v === '' ? undefined : Number(v))
const inRange = (t: number, b: any) => (!num(b?.start_timestamp) || t >= num(b.start_timestamp)!) && (!num(b?.end_timestamp) || t <= num(b.end_timestamp)!)

/** Deterministic pseudo-random in [0,1) from an integer seed. */
const prand = (seed: number) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x) }

export function svgPlaceholder(title: string, seed = 1) {
  const hue = Math.floor(prand(seed) * 360)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="hsl(${hue},18%,88%)"/><circle cx="${160 + prand(seed + 1) * 200}" cy="${160 + prand(seed + 2) * 200}" r="${60 + prand(seed + 3) * 80}" fill="hsl(${hue},22%,72%)"/><rect x="0" y="420" width="512" height="92" fill="hsl(${hue},12%,30%)"/><text x="24" y="474" font-family="sans-serif" font-size="26" fill="#fff">演示占位图 · ${title.replace(/[<>&"]/g, '')}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

let wavCache = ''
/** 1.2 s, 8 kHz, 8-bit mono sine tone with fade, as a data URL (≈13 KB). */
export function demoToneWav() {
  if (wavCache) return wavCache
  const rate = 8000, n = Math.floor(rate * 1.2)
  const bytes = new Uint8Array(44 + n)
  const dv = new DataView(bytes.buffer)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i) }
  str(0, 'RIFF'); dv.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ')
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true)
  dv.setUint32(28, rate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); str(36, 'data'); dv.setUint32(40, n, true)
  for (let i = 0; i < n; i++) { const env = Math.min(1, i / 800, (n - i) / 800); bytes[44 + i] = 128 + Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 60 * env) }
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  wavCache = `data:audio/wav;base64,${btoa(bin)}`
  return wavCache
}

const cacheOf = (l: any) => { try { const o = JSON.parse(l.other || '{}'); return { read: Number(o.cache_tokens) || 0, write: Number(o.cache_creation_tokens) || 0 } } catch { return { read: 0, write: 0 } } }

/* ---------- /api/data ---------- */
function quotaData(db: any, b: any, me: any, all: boolean) {
  const rows = new Map<string, any>()
  const name = String(b?.username ?? '').trim()
  db.logs.filter((l: any) => l.type === 2 && inRange(l.created_at, b) && (all ? (!name || l.username === name) : (l.user_id === me.id || me.username === 'demo')))
    .forEach((l: any) => {
      const hour = Math.floor(l.created_at / 3600) * 3600
      const k = `${hour}|${l.model_name}`
      const r = rows.get(k) ?? { created_at: hour, model_name: l.model_name, count: 0, quota: 0, token_used: 0, cache_read_tokens: 0, cache_creation_tokens: 0 }
      const c = cacheOf(l)
      r.count++; r.quota += l.quota; r.token_used += l.prompt_tokens + l.completion_tokens; r.cache_read_tokens += c.read; r.cache_creation_tokens += c.write
      rows.set(k, r)
    })
  return [...rows.values()].sort((a, c) => a.created_at - c.created_at)
}

function usersData(db: any, b: any) {
  const start = num(b?.start_timestamp) ?? NOW() - 86400 * 7, end = num(b?.end_timestamp) ?? NOW()
  const out: any[] = []
  db.users.forEach((u: any) => {
    // users join over time: nobody has usage before their created_at
    for (let t = Math.floor(Math.max(start, u.created_at) / 3600) * 3600; t <= end; t += 3600 * 3) {
      const r = prand(u.id * 100003 + t / 3600)
      if (r < 0.45) continue
      const count = Math.floor(r * 30 * (1 + (u.id % 4)))
      out.push({ created_at: t, username: u.username, user_id: u.id, count, quota: count * 1800 + Math.floor(r * 9000), token_used: count * 2100 })
    }
  })
  return out
}

function flowData(db: any, b: any, me: any, all: boolean) {
  const rows = new Map<string, any>()
  const name = String(b?.username ?? '').trim()
  db.logs.filter((l: any) => l.type === 2 && inRange(l.created_at, b) && (all ? (!name || l.username === name) : (l.user_id === me.id || me.username === 'demo')))
    .forEach((l: any) => {
      const tok = db.tokens.find((t: any) => t.name === l.token_name)
      const ch = db.channels.find((c: any) => c.id === l.channel)
      const k = [l.username, l.token_name, l.group, l.model_name, l.channel].join('|')
      const r = rows.get(k) ?? { user_id: l.user_id, username: l.username, node_name: l.channel % 2 ? 'node-a' : 'node-b', use_group: l.group, token_id: tok?.id ?? 0, token_name: l.token_name, channel_id: l.channel, channel_name: ch?.name ?? `渠道 ${l.channel}`, model_name: l.model_name, token_used: 0, count: 0, quota: 0 }
      r.count++; r.quota += l.quota; r.token_used += l.prompt_tokens + l.completion_tokens
      rows.set(k, r)
    })
  const out = [...rows.values()]
  // user role never sees other users / channels / nodes
  if (!all) out.forEach((r) => { delete r.user_id; delete r.username; delete r.channel_id; delete r.channel_name; delete r.node_name })
  return out
}

function perfSummary(db: any, hours: number) {
  const since = NOW() - hours * 3600
  const ls = db.logs.filter((l: any) => (l.type === 2 || l.type === 5) && l.created_at >= since)
  if (!ls.length) return { summary: null, models: [] }
  const by = new Map<string, any[]>()
  ls.forEach((l: any) => { by.set(l.model_name, [...(by.get(l.model_name) ?? []), l]) })
  const stat = (arr: any[]) => {
    const okN = arr.filter((l) => l.type === 2).length
    const lat = arr.reduce((s, l) => s + l.use_time * 1000, 0) / arr.length
    const toks = arr.reduce((s, l) => s + l.completion_tokens, 0), secs = arr.reduce((s, l) => s + l.use_time, 0)
    return { success_rate: (okN / arr.length) * 100, avg_latency_ms: lat, avg_tps: secs ? toks / secs : 0 }
  }
  const models = [...by.entries()].map(([model_name, arr]) => ({ model_name, request_count: arr.length, ...stat(arr) })).sort((a, c) => c.request_count - a.request_count)
  return { summary: stat(ls), models, window_start: since, window_end: NOW() }
}

/* ---------- audit (rc.52 /api/audit shape) ---------- */
let auditRows: any[] | null = null
function auditSeed(db: any) {
  if (auditRows) return auditRows
  const base = NOW()
  const ua = 'Mozilla/5.0 (Macintosh) Safari/17 · 演示'
  const mk = (i: number, uid: number, uname: string, role: number, category: string, action: string, method: string, route: string, status: number, params: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    event_id: `evt_${(0x5a00 + i).toString(16)}`, user_id: uid, username: uname, actor_role: role, created_at: base - i * 2700,
    category, action, token_ref: i % 5 === 0 ? `tk_${(91 + i).toString(36)}` : '', auth_method: i % 5 === 0 ? 'access_token' : 'session',
    ip: `198.51.100.${(i * 7) % 250}`, user_agent: ua, method, route, status, success: status < 400, request_id: `req_audit_${i}`,
    content: '', other: { op: { action, params }, audit_info: { method, route, status, success: status < 400 }, ...extra },
  })
  const rows: any[] = []
  for (let i = 0; i < 36; i++) {
    const u = i % 3 === 0 ? { id: 4, name: 'alice', role: 1 } : { id: 3, name: 'demo', role: 1 }
    const kind = i % 6
    if (kind === 0) rows.push(mk(i, u.id, u.name, u.role, 'login', 'user.login', 'POST', '/api/user/login', i % 12 === 0 ? 401 : 200, { method: i % 4 ? 'password' : 'passkey' }, { login_method: 'password' }))
    else if (kind === 1) rows.push(mk(i, u.id, u.name, u.role, 'operation', 'token.update', 'PUT', '/api/token/', 200, {
      id: 3, name: 'CI 流水线', changed_fields: ['remain_quota', 'expired_time', 'model_limits'],
      remain_quota: { from: 2000000, to: 2500000 }, expired_time: { from: base + 86400 * 20, to: base + 86400 * 50 }, model_limits: { from: 'gpt-4.1-mini', to: 'gpt-4.1-mini,deepseek-chat' },
    }))
    else if (kind === 2) rows.push(mk(i, u.id, u.name, u.role, 'operation', 'token.status_update', 'PUT', '/api/token/', 200, { id: 4, name: '旧项目', from: 1, to: 2 }))
    else if (kind === 3) rows.push(mk(i, 2, 'admin', 10, 'operation', 'user.quota_add', 'POST', '/api/user/manage', i % 9 === 0 ? 403 : 200, { target_user_id: u.id, target_username: u.name, requested_quota: 500000, from: 1200000 + i * 1000, to: 1700000 + i * 1000, ...(i % 9 === 0 ? { failure_reason: 'permission_denied' } : {}) }, { admin_info: { admin_id: 2, admin_username: 'admin', admin_role: 10 } }))
    else if (kind === 4) rows.push(mk(i, u.id, u.name, u.role, 'security', 'user.2fa_enable', 'POST', '/api/user/2fa/enable', 200, { verification_method: 'totp' }))
    else rows.push(mk(i, u.id, u.name, u.role, 'access_token', 'access_token.create', 'POST', '/api/user/access_token', 200, { name: 'CLI', scopes: ['token:read', 'log:read'], expires_at: 0 }))
  }
  void db
  auditRows = rows
  return rows
}

/* ---------- drawing / task ---------- */
function mjRows(db: any) {
  return db.tasks.filter((t: any) => t.platform === 'mj').map((t: any, i: number) => ({
    id: t.id, user_id: t.user_id, channel_id: t.channel_id, code: 1, mj_id: t.task_id, action: t.action,
    submit_time: t.submit_time * 1000, start_time: t.submit_time * 1000 + 3000, finish_time: t.finish_time ? t.finish_time * 1000 : 0,
    fail_reason: t.fail_reason, progress: t.progress, prompt: t.prompt, prompt_en: `(demo translation) ${['a cat under neon rain', 'ink-wash landscape', 'lo-fi piano', 'sunrise timelapse'][i % 4]}`,
    image_url: t.status === 'SUCCESS' ? svgPlaceholder(t.task_id, t.id) : '', status: t.status, quota: t.quota,
  }))
}
function taskRows(db: any) {
  return db.tasks.filter((t: any) => t.platform !== 'mj').map((t: any) => ({
    ...t, group: 'default', username: t.user_id === 4 ? 'alice' : 'demo',
    data: t.platform === 'suno' && t.status === 'SUCCESS' ? [{ clip_id: `${t.task_id}-1`, title: `${t.prompt}（演示）`, tags: 'lo-fi, piano', duration: 1.2, audio_url: demoToneWav(), image_url: svgPlaceholder('封面', t.id) }] : undefined,
    properties: { input: t.prompt, origin_model_name: t.platform === 'suno' ? 'suno_music' : 'kling-v1' },
  }))
}

export function handleConsoleData(method: string, path: string, b: any, me: any, db: any): Resp | null {
  const admin = me.role >= 10
  if (method !== 'GET' && !/^\/api\/token\//.test(path)) return null
  switch (path) {
    case '/api/data': case '/api/data/':
      if (!admin) return fail('无权限：需要管理员')
      return ok(quotaData(db, b, me, true))
    case '/api/data/self': return ok(quotaData(db, b, me, false))
    case '/api/data/users':
      if (!admin) return fail('无权限：需要管理员')
      if (!num(b?.start_timestamp) || !num(b?.end_timestamp)) return fail('缺少 start_timestamp / end_timestamp')
      return ok(usersData(db, b))
    case '/api/data/flow':
      if (!admin) return fail('无权限：需要管理员')
      return ok(flowData(db, b, me, true))
    case '/api/data/flow/self': return ok(flowData(db, b, me, false))
    case '/api/data/perf-metrics/summary': return ok(perfSummary(db, Number(b?.hours) || 24))
    case '/api/audit': case '/api/audit/self': {
      const self = path.endsWith('/self') || !admin
      if (path === '/api/audit' && !admin) return fail('无权限：需要管理员')
      const name = String(b?.username ?? '').trim().toLowerCase()
      const rows = auditSeed(db).filter((a) => (!self || a.user_id === me.id || me.username === 'demo')
        && (!b?.category || a.category === b.category) && (b?.success === undefined || b.success === '' || String(a.success) === String(b.success))
        && (!b?.request_id || a.request_id === b.request_id) && (!b?.token_ref || a.token_ref === b.token_ref)
        && (self || !name || a.username.toLowerCase().includes(name)) && inRange(a.created_at, b))
      return ok(page(rows, b))
    }
    case '/api/mj': case '/api/mj/': case '/api/mj/self': {
      const rows = mjRows(db).filter((t: any) => (!b?.mj_id || t.mj_id.includes(String(b.mj_id))) && (!admin || !b?.channel_id || String(t.channel_id) === String(b.channel_id))
        && inRange(Math.floor(t.submit_time / 1000), b))
      return ok(page(rows, b))
    }
    case '/api/task': case '/api/task/': case '/api/task/self': {
      const rows = taskRows(db).filter((t: any) => (!b?.task_id || t.task_id.includes(String(b.task_id))) && (!admin || !b?.channel_id || String(t.channel_id) === String(b.channel_id))
        && inRange(t.submit_time, b))
      return ok(page(rows, b))
    }
    case '/api/log/channel_affinity_usage_cache':
      if (!admin) return fail('无权限：需要管理员')
      return ok({ rule_name: b?.rule_name, using_group: b?.using_group, key_fp: b?.key_fp, window_seconds: 300, hit: 42, total: 57, last_seen_at: NOW() - 120, prompt_tokens: 182000, cached_tokens: 96000, completion_tokens: 41000, total_tokens: 223000 })
    case '/api/token/auto-groups': return ok({ groups: ['vip', 'default', 'svip'], max_count: 5 })
  }
  const art = /^\/api\/task\/([^/]+)\/artifacts$/.exec(path)
  if (art) {
    const t = taskRows(db).find((x: any) => x.task_id === decodeURIComponent(art[1]))
    if (!t) return fail('任务不存在')
    if (t.status !== 'SUCCESS') return ok({ artifacts: [] })
    if (t.platform === 'suno') return ok({ artifacts: [], legacy_audio_clips: t.data })
    return ok({ artifacts: [{ key: 'cover', type: 'image', mime_type: 'image/svg+xml', content_url: svgPlaceholder(t.task_id, t.id) }] })
  }
  const u = /^\/api\/user\/(\d+)$/.exec(path)
  if (u) {
    if (!admin) return fail('无权限：需要管理员')
    const x = db.users.find((y: any) => y.id === Number(u[1]))
    if (!x) return fail('用户不存在')
    return ok({ id: x.id, username: x.username, display_name: x.display_name, quota: x.quota, used_quota: x.used_quota, request_count: x.request_count, group: x.group, aff_code: x.aff_code, aff_count: x.id % 3, aff_quota: (x.id % 3) * 250000, remark: x.remark })
  }
  return null
}
