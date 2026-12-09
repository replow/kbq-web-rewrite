// Browser interaction tests (real Chrome via playwright-core) against the built dist/ in demo mode.
// Each case drives real clicks / keys through role, label and text selectors and records ok/FAIL.
// Usage: node tests/interactions.mjs [--only=<substring>]   (requires `node app/scripts/build.mjs` first)
// Env: KBQ_CHROME=path/to/chrome
// Output: docs/TEST-RESULTS-INTERACTIONS.json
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
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)

if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('dist/ missing — run the build first'); process.exit(1) }

/* ---------- static server with SPA fallback (same as e2e.mjs) ---------- */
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
const T = 6000 // per-step wait

/** New context in demo mode. Unlike e2e.mjs, theme/user are only seeded once so reloads keep app-made changes. */
async function open(pathname, { user = null, width = 1440, height = 900, theme = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await ctx.addInitScript(([u, th]) => {
    try {
      if (!localStorage.getItem('kbq.mode')) localStorage.setItem('kbq.mode', 'demo')
      if (!localStorage.getItem('kbq.theme')) localStorage.setItem('kbq.theme', th)
      if (!sessionStorage.getItem('kbq.qa.seeded')) {
        sessionStorage.setItem('kbq.qa.seeded', '1')
        if (u) sessionStorage.setItem('kbq.demo.user', u); else sessionStorage.removeItem('kbq.demo.user')
      }
    } catch { /* ignore */ }
  }, [user, theme])
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message || e)))
  page.on('dialog', (d) => d.accept()) // native confirm() (unsaved-drawer guards)
  page.setDefaultTimeout(T)
  await page.goto(BASE + pathname, { waitUntil: 'load' })
  await page.waitForTimeout(500)
  return { ctx, page, errors }
}

/** Run one case: fn throws on failure (message = reason) or returns a detail string. */
async function run(name, opts, fn) {
  if (ONLY && !name.includes(ONLY)) return
  let h
  try {
    h = await open(opts.path, opts)
    const detail = await fn(h.page, h)
    const pe = h.errors.length ? `page errors: ${h.errors.slice(0, 2).join(' | ')}` : ''
    record(name, !pe, [detail, pe].filter(Boolean).join('; '))
  } catch (e) {
    const msg = String(e?.message || e).split('\n')[0].slice(0, 300)
    record(name, false, msg + (h?.page ? ` @ ${new URL(h.page.url()).pathname}` : ''))
  } finally { await h?.ctx.close().catch(() => {}) }
}
const must = (cond, msg) => { if (!cond) throw new Error(msg) }
const pathOf = (page) => new URL(page.url()).pathname
const waitPath = (page, p) => page.waitForURL((u) => u.pathname === p, { timeout: T })
// demo users list is sorted by id desc; jiang.n (id 28, role 1, status 1) is on page 1
const TARGET = { username: 'jiang.n', email: 'jiangn@mail.example' }

/* ---------- 1. sign-in flows ---------- */
console.log(`== interactions (demo mode) — ${BASE} ==`)
await run('1a 登录：普通用户 → /dashboard/overview', { path: '/sign-in' }, async (page) => {
  await page.getByRole('button', { name: /^普通用户/ }).click()
  must(await page.getByLabel('用户名或邮箱').inputValue() === 'demo', '演示身份按钮未填充用户名')
  await page.getByRole('checkbox').first().check()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await waitPath(page, '/dashboard/overview')
  return `→ ${pathOf(page)}`
})
await run('1b 登录：未勾选协议时阻止提交', { path: '/sign-in' }, async (page) => {
  await page.getByRole('button', { name: /^普通用户/ }).click()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByText('请先阅读并同意用户协议与隐私政策').first().waitFor()
  must(pathOf(page) === '/sign-in', `意外跳转到 ${pathOf(page)}`)
  return '显示协议提示且停留在 /sign-in'
})
await run('1c 登录：root → /otp 两步验证 → 成功 → 退出登录', { path: '/sign-in' }, async (page) => {
  await page.getByRole('button', { name: /^超级管理员/ }).click()
  await page.getByRole('checkbox').first().check()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await waitPath(page, '/otp')
  // wrong code first: must be rejected
  await page.getByLabel('第 1 位').fill('123456')
  await page.getByRole('button', { name: '验证', exact: true }).click()
  await page.getByText(/验证码错误/).waitFor()
  must(pathOf(page) === '/otp', '错误验证码后离开了 /otp')
  await page.getByLabel('第 1 位').fill('000000')
  await page.getByRole('button', { name: '验证', exact: true }).click()
  await waitPath(page, '/dashboard/overview')
  await page.getByRole('button', { name: '账户菜单' }).click()
  await page.getByRole('menuitem', { name: /退出登录/ }).click()
  await waitPath(page, '/sign-in')
  must(await page.evaluate(() => sessionStorage.getItem('kbq.demo.user')) === null, '退出后演示会话仍在')
  await page.goto(BASE + '/keys'); await page.waitForTimeout(500)
  must(pathOf(page) === '/sign-in', `退出后访问 /keys 落到 ${pathOf(page)}`)
  return '错误码被拒；000000 通过；退出后回到 /sign-in，受保护页重定向登录'
})

/* ---------- 2. theme (mode pill removed from UI by user request) ---------- */
await run('2 主题切换到深色并在刷新后保持；不再显示模式标签', { path: '/dashboard/overview', user: 'demo' }, async (page) => {
  const th = () => page.evaluate(() => document.documentElement.dataset.theme)
  must(await th() === 'light', `初始 data-theme=${await th()}`)
  await page.getByRole('button', { name: /^主题：/ }).click() // light → dark
  await page.waitForTimeout(200)
  must(await th() === 'dark', `点击后 data-theme=${await th()}`)
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(400)
  must(await th() === 'dark', `刷新后 data-theme=${await th()}`)
  must(await page.locator('.mode-pill').count() === 0, '仍存在模式标签 .mode-pill')
  return 'light → dark，刷新保持；页面无模式标签'
})

/* ---------- 3. mobile drawers ---------- */
await run('3a 手机 390：控制台抽屉导航打开 / Esc 关闭 / 焦点还原', { path: '/dashboard/overview', user: 'demo', width: 390, height: 844 }, async (page) => {
  await page.getByRole('button', { name: '打开导航' }).click()
  const drawer = page.getByRole('dialog', { name: '导航' })
  await drawer.waitFor()
  must(await drawer.getByRole('navigation', { name: '控制台导航' }).isVisible(), '抽屉内无控制台导航')
  await page.waitForTimeout(100)
  must(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), '打开后焦点未进入抽屉')
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'detached' })
  await page.waitForTimeout(100)
  const focus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  must(focus === '打开导航', `焦点未还原到触发按钮（当前 aria-label=${focus}）`)
  return '打开→焦点入抽屉→Esc 关闭→焦点回到「打开导航」'
})
await run('3b 手机 390：系统设置 mobilebar 打开设置菜单抽屉', { path: '/system-settings/site/system-info', user: 'root', width: 390, height: 844 }, async (page) => {
  const btn = page.getByRole('button', { name: /设置菜单/ })
  await btn.waitFor()
  // the closed drawer is off-screen (and may be hidden from the a11y tree), so resolve it through aria-controls
  const nav = page.locator(`#${await btn.getAttribute('aria-controls')}`)
  const inView = async () => { const b = await nav.boundingBox(); return !!b && b.x >= -1 && b.x + b.width <= 391 && b.width > 50 && (await nav.isVisible()) }
  must(!(await inView()), '未打开时设置导航已在视口内')
  await btn.click()
  await page.waitForTimeout(300)
  must(await btn.getAttribute('aria-expanded') === 'true', 'aria-expanded 未变为 true')
  must(await inView(), '设置导航抽屉未进入视口')
  must(await nav.getByRole('link', { name: '站点信息' }).isVisible(), '抽屉内看不到「站点信息」')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  must(await btn.getAttribute('aria-expanded') === 'false', 'Esc 后 aria-expanded 未复位')
  must(!(await inView()), 'Esc 后设置导航仍在视口内')
  return '打开后导航进入视口，Esc 关闭'
})

/* ---------- 4. /keys create + delete ---------- */
await run('4 /keys：新建令牌 → 列表出现；删除取消仍在，确认后消失', { path: '/keys', user: 'demo' }, async (page) => {
  const name = `QA令牌${Date.now() % 100000}`
  const table = page.getByRole('table', { name: '令牌列表' })
  await table.waitFor()
  await page.getByRole('button', { name: '新建令牌' }).first().click()
  const dr = page.getByRole('dialog', { name: '新建令牌' })
  await dr.waitFor()
  await dr.getByLabel('名称').fill(name)
  await dr.getByRole('button', { name: '创建', exact: true }).click()
  const keyDr = page.getByRole('dialog', { name: '令牌密钥' })
  await keyDr.waitFor()
  await keyDr.getByRole('button', { name: '完成' }).click()
  await table.getByText(name, { exact: true }).waitFor()
  const del = async () => {
    await page.getByRole('button', { name: `${name} 更多操作` }).click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    const dlg = page.getByRole('dialog', { name: '删除令牌' })
    await dlg.waitFor()
    return dlg
  }
  let dlg = await del()
  await dlg.getByRole('button', { name: '取消' }).click()
  await dlg.waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  must(await table.getByText(name, { exact: true }).count() === 1, '取消删除后令牌消失了')
  dlg = await del()
  await dlg.getByRole('button', { name: '删除', exact: true }).click()
  await table.getByText(name, { exact: true }).waitFor({ state: 'detached' })
  return `创建「${name}」→ 出现；取消 → 仍在；确认 → 消失`
})

/* ---------- 5. nested overlay Esc ---------- */
await run('5 Drawer 内子 Dialog：Esc 只关闭子 Dialog', { path: '/users', user: 'admin' }, async (page) => {
  const row = page.getByRole('row').filter({ hasText: TARGET.email })
  await row.getByRole('button', { name: '编辑', exact: true }).click()
  const dr = page.getByRole('dialog', { name: `编辑用户 · ${TARGET.username}` })
  await dr.waitFor()
  await dr.getByLabel('密码').fill('newpass1234')
  await dr.getByRole('button', { name: '保存', exact: true }).click() // password change → security verification dialog
  const sv = page.getByRole('dialog', { name: /安全验证/ })
  await sv.waitFor()
  await sv.getByLabel('账户密码').waitFor()
  await page.keyboard.press('Escape')
  await sv.waitFor({ state: 'detached' })
  await page.waitForTimeout(200)
  must(await dr.isVisible(), 'Esc 把外层 Drawer 也关掉了')
  await page.keyboard.press('Escape') // second Esc closes the drawer (dirty → native confirm auto-accepted)
  await dr.waitFor({ state: 'detached' })
  return '用户编辑 Drawer 内弹出「安全验证」：第一次 Esc 只关闭它，Drawer 保留；第二次 Esc 关闭 Drawer'
})

/* ---------- 6. settings dirty / save / leave guard ---------- */
await run('6 系统设置·站点信息：未保存状态 → 保存（演示提示）→ 离开确认', { path: '/system-settings/site/system-info', user: 'root' }, async (page) => {
  const input = page.getByLabel(/系统名称/)
  await input.waitFor({ timeout: 8000 })
  await input.fill('空悲切 QA')
  await page.getByText(/1 项未保存/).waitFor()
  await page.getByRole('button', { name: '保存设置' }).click()
  await page.getByText(/演示模式：已在本地保存 1 项（未写入任何服务器）/).first().waitFor()
  await page.getByText('无未保存修改').waitFor()
  await input.fill('空悲切 QA2')
  await page.getByText(/项未保存/).waitFor()
  const other = page.getByRole('navigation', { name: '系统设置导航' }).getByRole('link').nth(1)
  const otherName = (await other.innerText()).trim()
  await other.click()
  const dlg = page.getByRole('dialog', { name: '有未保存的修改' })
  await dlg.waitFor()
  must(pathOf(page) === '/system-settings/site/system-info', '确认前已跳转')
  await dlg.getByRole('button', { name: '取消' }).click()
  await dlg.waitFor({ state: 'detached' })
  must(await input.inputValue() === '空悲切 QA2', '取消离开后草稿丢失')
  return `未保存→保存提示「演示模式：已在本地保存」；再改后点「${otherName}」弹出「有未保存的修改」，取消后草稿保留`
})

/* ---------- 7. /users ban with security verification ---------- */
await run('7 /users（admin）：封禁 → 安全验证 → 状态变为已封禁', { path: '/users', user: 'admin' }, async (page) => {
  const row = page.getByRole('row').filter({ hasText: TARGET.email })
  await row.waitFor()
  must(await row.getByText('正常', { exact: true }).count() === 1, '初始状态不是「正常」')
  await page.getByRole('button', { name: `${TARGET.username} 更多操作` }).click()
  await page.getByRole('menuitem', { name: '封禁', exact: true }).click()
  const cf = page.getByRole('dialog', { name: '封禁用户' })
  await cf.waitFor()
  await cf.getByRole('button', { name: '封禁', exact: true }).click()
  const sv = page.getByRole('dialog', { name: /安全验证/ })
  await sv.waitFor()
  const pwBox = sv.getByLabel('账户密码')
  await pwBox.waitFor() // methods are loaded asynchronously; the demo note renders with them
  must(await sv.getByText(/演示验证/).count() > 0, '安全验证对话框未标注「演示验证」')
  await pwBox.fill('anything')
  await sv.getByRole('button', { name: '验证', exact: true }).click()
  await sv.waitFor({ state: 'detached' })
  await row.getByText('已封禁', { exact: true }).waitFor()
  return '确认 → 演示安全验证（任意密码）→ 状态「已封禁」'
})

/* ---------- 8. payment honesty ---------- */
await run('8 /wallet：充值显示「演示模式不发起支付」，无「支付成功」', { path: '/wallet', user: 'demo' }, async (page) => {
  await page.getByRole('button', { name: /^充值 \$/ }).click()
  const dlg = page.getByRole('dialog', { name: '确认支付' })
  await dlg.waitFor()
  await dlg.getByRole('button', { name: '确认支付' }).click()
  await dlg.getByText(/演示模式不发起支付/).waitFor()
  const body = await page.evaluate(() => document.body.innerText)
  must(!/支付成功|充值成功/.test(body), '页面出现「支付成功/充值成功」')
  return '对话框显示「演示模式不发起支付…」，页面无「支付成功」'
})

/* ---------- 9. playground demo reply ---------- */
await run('9 /playground：发送消息 → 演示回复已标注', { path: '/playground', user: 'demo' }, async (page) => {
  await page.getByLabel('输入消息').fill('你好，QA 测试')
  const send = page.getByRole('button', { name: '发送', exact: true })
  for (let i = 0; i < 20 && await send.isDisabled(); i++) await page.waitForTimeout(200) // model list loads
  await send.click()
  const reply = page.getByRole('article', { name: '助手回复' }).last()
  await reply.waitFor({ timeout: 10000 })
  await reply.getByText('演示回复，未调用模型').first().waitFor({ timeout: 10000 })
  await page.getByRole('article', { name: '你的消息' }).getByText('你好，QA 测试').waitFor()
  return '用户消息出现；助手回复带「演示回复，未调用模型」标注'
})

/* ---------- 10. sign-up validation ---------- */
await run('10 /sign-up：空提交出现错误且 aria-invalid=true', { path: '/sign-up' }, async (page) => {
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.getByText('3–20 位字母、数字或下划线').waitFor()
  const u = page.getByLabel('用户名').first()
  must(await u.getAttribute('aria-invalid') === 'true', `用户名 aria-invalid=${await u.getAttribute('aria-invalid')}`)
  const pw = page.getByLabel(/^密码/)
  must(await pw.getAttribute('aria-invalid') === 'true', '密码 aria-invalid 不为 true')
  const alerts = await page.getByRole('alert').count()
  must(alerts >= 2, `role=alert 错误只有 ${alerts} 个`)
  must(pathOf(page) === '/sign-up', '空提交后离开了 /sign-up')
  return `${alerts} 个错误提示（role=alert），用户名/密码 aria-invalid=true`
})

/* ---------- 11. keyboard focus visible ---------- */
await run('11 首页 Tab：可见焦点（outline / box-shadow）', { path: '/' }, async (page) => {
  const seen = []
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(80)
    seen.push(await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return { tag: 'body', text: '', visible: false }
      const s = getComputedStyle(el)
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0
      const shadow = !!s.boxShadow && s.boxShadow !== 'none'
      const r = el.getBoundingClientRect()
      return { tag: el.tagName.toLowerCase(), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 16), visible: (outline || shadow) && r.width > 0 && r.height > 0 && r.top >= -2 }
    }))
  }
  const bad = seen.filter((x) => !x.visible)
  must(bad.length === 0, `无可见焦点：${bad.map((x) => `${x.tag}「${x.text}」`).join('、')}`)
  return seen.map((x) => `${x.tag}「${x.text}」`).join(' → ')
})

await browser.close()
server.close()
const report = path.join(repo, 'docs', 'TEST-RESULTS-INTERACTIONS.json')
fs.mkdirSync(path.dirname(report), { recursive: true })
if (!ONLY) fs.writeFileSync(report, JSON.stringify({ ranAt: new Date().toISOString(), browser: executablePath, total: results.length, failed, results }, null, 1))
console.log(`\ninteractions: ${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
