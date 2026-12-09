// Browser E2E (real Chrome via playwright-core) against the built dist/ in demo mode.
// Checks every one of the 87 audited pages for the right role: lands on the
// expected URL, renders an <h1>, no uncaught page errors, no page-level
// horizontal scroll at 320 and 390 px. Plus guards, redirects, legacy links,
// theme persistence, and representative screenshots.
// Usage: node tests/e2e.mjs [--shots]   (requires `node app/scripts/build.mjs` first)
// Env: KBQ_CHROME=path/to/chrome (default: standard Windows/macOS/Linux paths)
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import http from 'node:http'
import { createRequire } from 'node:module'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const app = path.join(repo, 'core-app', 'app')
const dist = path.join(app, 'dist')
const require = createRequire(path.join(app, 'package.json'))
const { chromium } = require('playwright-core')
const audit = JSON.parse(fs.readFileSync(path.join(repo, 'audit', 'routes.json'), 'utf8'))
const SHOTS = process.argv.includes('--shots')
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)

if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('dist/ missing — run the build first'); process.exit(1) }

/* ---------- static server with SPA fallback (same logic as scripts/preview.mjs) ---------- */
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' }
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path.join(dist, path.normalize(p).replace(/^(\.\.[/\\])+/, ''))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (p.startsWith('/assets/')) { res.writeHead(404); return res.end() }
    file = path.join(dist, 'index.html')
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}`

const chromeCandidates = [process.env.KBQ_CHROME, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)
const executablePath = chromeCandidates.find((p) => fs.existsSync(p))
if (!executablePath) { console.error('No Chrome/Edge found; set KBQ_CHROME'); process.exit(1) }
const browser = await chromium.launch({ executablePath, headless: true })

/* ---------- helpers ---------- */
const results = []
let failed = 0
const record = (name, okv, detail = '') => { results.push({ name, ok: okv, detail }); if (!okv) failed++; console.log(`  ${okv ? 'ok  ' : 'FAIL'} ${name}${detail ? '  — ' + detail : ''}`) }

async function open(pathname, { user = null, width = 390, height = 844, theme = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await ctx.addInitScript(([u, th]) => {
    try {
      if (!localStorage.getItem('kbq.mode')) localStorage.setItem('kbq.mode', 'demo')
      localStorage.setItem('kbq.theme', th)
      if (u) sessionStorage.setItem('kbq.demo.user', u); else sessionStorage.removeItem('kbq.demo.user')
    } catch { /* ignore */ }
  }, [user, theme])
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message || e)))
  await page.goto(BASE + pathname, { waitUntil: 'load' })
  await page.waitForTimeout(900)
  // wait out skeletons (max 3s)
  for (let i = 0; i < 15 && (await page.locator('.skeleton, .kbq-s-skeleton').count()) > 0; i++) await page.waitForTimeout(200)
  const info = await page.evaluate(() => ({
    path: location.pathname, search: location.search,
    h1: document.querySelector('h1')?.textContent?.trim() || '',
    title: document.title,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    textLen: document.body.innerText.trim().length,
    theme: document.documentElement.dataset.theme,
  }))
  return { ctx, page, errors, info }
}

const userFor = (pg) => {
  if (pg.path.startsWith('/system-settings') || ['/system-info', '/task-plugins', '/request-processing'].includes(pg.path)) return 'root'
  if (pg.access === 'admin' || pg.access === 'super_admin') return 'admin'
  if (pg.access === 'user') return 'demo'
  return null
}
const concrete = (p) => p.replace('$modelId', 'gpt-4o').replace('$provider', 'github').replace('$chatId', '0').replace('$error', 'not-found').replace('$key', 'demo-plugin')
// pages that legitimately navigate elsewhere when opened without their flow context
const ALLOWED_LANDING = {
  '/setup': ['/setup', '/'],
  '/otp': ['/otp', '/sign-in'],
  '/oauth': ['/oauth', '/sign-in'],
  '/oauth/github': ['/oauth/github', '/sign-in'],
  '/chat2link': ['/chat2link', '/chat/0', '/keys'],
  '/reset': ['/reset'], '/user/reset': ['/user/reset'],
}

/* ---------- 1. every audited page ---------- */
console.log(`== 87 pages (demo mode, 320 + 390 px) — ${BASE} ==`)
for (const pg of audit.pages) {
  const p = concrete(pg.path)
  if (ONLY && !p.includes(ONLY)) continue
  const user = userFor(pg)
  for (const width of [390, 320]) {
    const { ctx, errors, info } = await open(p, { user, width })
    const allowed = ALLOWED_LANDING[p] ?? [p]
    const problems = []
    if (!allowed.includes(info.path)) problems.push(`landed on ${info.path}`)
    if (!info.h1) problems.push('no <h1>')
    const minText = /^\/[45]\d\d$/.test(p) ? 20 : 40 // bare error pages are short by design
    if (info.textLen < minText) problems.push(`thin content (${info.textLen} chars)`)
    if (p !== '/404' && p !== '/errors/not-found' && /页面不存在/.test(info.title)) problems.push('rendered 404')
    if (info.overflow > 1) problems.push(`horizontal overflow ${info.overflow}px`)
    if (errors.length) problems.push('page errors: ' + errors.slice(0, 2).join(' | '))
    record(`${p} [${user ?? 'anon'} @${width}]`, problems.length === 0, problems.join('; ') || info.h1)
    await ctx.close()
  }
}

/* ---------- 2. guards ---------- */
// KBQ-only public pages (not in the rc.52 audit)
if (!ONLY) for (const [p, user] of [['/monitor', null], ['/monitor', 'demo']]) {
  for (const width of [390, 320]) {
    const { ctx, errors, info } = await open(p, { user, width })
    const problems = []
    if (info.path !== p) problems.push(`landed on ${info.path}`)
    if (!info.h1) problems.push('no <h1>')
    if (info.overflow > 1) problems.push(`horizontal overflow ${info.overflow}px`)
    if (errors.length) problems.push('page errors: ' + errors.slice(0, 2).join(' | '))
    record(`${p} [${user ?? 'anon'} @${width}] (KBQ)`, problems.length === 0, problems.join('; ') || info.h1)
    await ctx.close()
  }
}
console.log('== guards ==')
const guards = [
  ['/keys', null, (i) => i.path === '/sign-in' && i.search.includes('redirect=%2Fkeys')],
  ['/channels', 'demo', (i) => i.path === '/403'],
  ['/dashboard/users', 'demo', (i) => i.path === '/403'],
  ['/system-info', 'admin', (i) => i.path === '/403'],
  ['/task-plugins', 'admin', (i) => i.path === '/403'],
  ['/request-processing', 'admin', (i) => i.path === '/403'],
  ['/system-settings/billing/payment', 'admin', (i) => i.path === '/403'],
  ['/sign-in', 'demo', (i) => i.path === '/dashboard/overview'],
  ['/system-settings/billing/nope', 'root', (i) => i.path === '/system-settings/billing/quota'],
  ['/dashboard/nope', 'demo', (i) => i.path === '/dashboard/overview'],
]
if (!ONLY) for (const [p, u, check] of guards) {
  const { ctx, info } = await open(p, { user: u })
  record(`guard ${p} as ${u ?? 'anon'}`, check(info), `→ ${info.path}${info.search}`)
  await ctx.close()
}

/* ---------- 3. redirects + legacy ---------- */
console.log('== redirects & legacy ==')
const redirectMap = Object.fromEntries(audit.redirects.map((r) => [r.path, r.target]))
const finalOf = (t) => { let x = t; for (let i = 0; i < 5 && redirectMap[x]; i++) x = redirectMap[x]; return x }
const legacy = [
  ['/login', '/sign-in', null], ['/console/token', '/keys', 'demo'], ['/console/log', '/usage-logs/common', 'demo'],
  ['/console/topup', '/wallet', 'demo'], ['/console/channel', '/channels', 'admin'],
  ['/console/setting?tab=payment', '/system-settings/billing/payment', 'root'], ['/console/chat/1', '/chat/1', 'demo'],
]
if (!ONLY) {
  for (const r of audit.redirects) {
    const u = r.path.startsWith('/system-settings') ? 'root' : r.path === '/models' ? 'admin' : r.path === '/register' ? null : 'demo'
    const { ctx, info } = await open(r.path, { user: u })
    const want = finalOf(r.target)
    record(`redirect ${r.path}`, info.path === want, `→ ${info.path} (want ${want})`)
    await ctx.close()
  }
  for (const [from, to, u] of legacy) {
    const { ctx, info } = await open(from, { user: u })
    record(`legacy ${from}`, info.path === to, `→ ${info.path}`)
    await ctx.close()
  }
}

/* ---------- 4. theme ---------- */
if (!ONLY) {
  console.log('== theme ==')
  for (const th of ['light', 'dark']) {
    const { ctx, info } = await open('/', { theme: th })
    record(`theme ${th} applied before paint`, info.theme === th, `data-theme=${info.theme}`)
    await ctx.close()
  }
}

/* ---------- 5. screenshots ---------- */
if (SHOTS) {
  console.log('== screenshots ==')
  const out = path.join(repo, 'docs', 'screenshots')
  fs.mkdirSync(out, { recursive: true })
  const shots = [
    ['/', null, 'public-home'], ['/pricing', null, 'public-pricing'], ['/sign-in', null, 'auth-sign-in'],
    ['/dashboard/overview', 'demo', 'user-dashboard'], ['/keys', 'demo', 'user-keys'], ['/playground', 'demo', 'user-playground'],
    ['/channels', 'admin', 'admin-channels'], ['/users', 'admin', 'admin-users'], ['/task-plugins', 'root', 'root-task-plugins'],
    ['/system-settings/billing/payment', 'root', 'root-settings-payment'],
  ]
  for (const [p, u, name] of shots) {
    for (const [w, h, th, tag] of [[1440, 900, 'light', 'desktop-light'], [1440, 900, 'dark', 'desktop-dark'], [390, 844, 'light', 'mobile-light'], [390, 844, 'dark', 'mobile-dark']]) {
      const { ctx, page } = await open(p, { user: u, width: w, height: h, theme: th })
      await page.screenshot({ path: path.join(out, `${name}.${tag}.png`), fullPage: false })
      await ctx.close()
    }
  }
  console.log(`  saved to ${path.relative(repo, out)}`)
}

await browser.close()
server.close()
const report = path.join(repo, 'docs', 'TEST-RESULTS.json')
fs.mkdirSync(path.dirname(report), { recursive: true })
if (!ONLY) fs.writeFileSync(report, JSON.stringify({ ranAt: new Date().toISOString(), browser: executablePath, total: results.length, failed, results }, null, 1))
console.log(`\ne2e: ${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
