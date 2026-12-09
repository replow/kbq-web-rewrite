// Static checks (no browser): route coverage vs audit baseline, router/import
// integrity, forbidden brand words, secret-looking literals.
// Usage: node tests/static.mjs   (from core-app/)
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const src = path.join(repo, 'core-app', 'app', 'src')
const audit = JSON.parse(fs.readFileSync(path.join(repo, 'audit', 'routes.json'), 'utf8'))

let failed = 0
const fail = (m) => { failed++; console.log('  FAIL ' + m) }
const ok = (m) => console.log('  ok   ' + m)

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(tsx?|css)$/.test(e.name)) out.push(p)
  }
  return out
}
const files = walk(src)

console.log('== audit baseline ==')
const t = audit.meta.totals
if (audit.pages.length === 87 && t.pages === 87) ok('87 pages in audit/routes.json')
else fail(`audit page count ${audit.pages.length}`)
if (audit.redirects.length === 13) ok('13 compat redirects')
else fail(`redirect count ${audit.redirects.length}`)

console.log('== router declares every audited page ==')
const router = fs.readFileSync(path.join(src, 'routes', 'router.tsx'), 'utf8')
const declared = [...router.matchAll(/path:\s*['`]([^'`]+)['`]/g)].map((m) => m[1])
// expand template literal error codes
if (router.includes('[401, 403, 404, 500, 503].map')) declared.push('/401', '/403', '/404', '/500', '/503')
const toRe = (p) => new RegExp('^' + p.replace(/:[^/]+/g, '[^/]+').replace(/\*/g, '.*') + '$')
const patterns = declared.filter((p) => p !== '*' && !p.includes('${')).map((p) => ({ p, re: toRe(p) }))
const sample = (p) => p.replace(/\$[A-Za-z]+/g, 'x')
let miss = 0
for (const pg of audit.pages) {
  const concrete = sample(pg.path)
  const hit = patterns.find(({ re }) => re.test(concrete))
  if (!hit || hit.p.startsWith('/console')) { miss++; fail(`no route for ${pg.path}`) }
}
if (!miss) ok(`all ${audit.pages.length} pages matched by a router path`)
for (const r of audit.redirects) {
  if (!patterns.some(({ re }) => re.test(r.path))) fail(`no route for redirect ${r.path}`)
}
ok('redirect sources checked')

console.log('== relative imports resolve ==')
let bad = 0
for (const f of files.filter((x) => /\.tsx?$/.test(x))) {
  const s = fs.readFileSync(f, 'utf8')
  for (const m of s.matchAll(/(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]|import\s+['"](\.[^'"]+)['"]/g)) {
    const spec = m[1] || m[2]
    const base = path.resolve(path.dirname(f), spec)
    const cands = [base, base + '.ts', base + '.tsx', base + '.css', path.join(base, 'index.ts'), path.join(base, 'index.tsx')]
    if (!cands.some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) { bad++; fail(`${path.relative(src, f)} -> ${spec}`) }
  }
}
if (!bad) ok('all relative imports resolve')

console.log('== no original brand strings in UI source ==')
let brand = 0
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8')
    // upstream release-check URL (operations/update-checker) is a contract, not UI copy
    .replace(/https:\/\/api\.github\.com\/repos\/QuantumNous\/new-api[^'"`\s]*/g, '')
  // "new-api" (upstream project id) may appear in comments; brand names may not
  for (const w of ['New API', 'QuantumNous', 'One API', 'one-api']) {
    if (s.includes(w)) { brand++; fail(`${path.relative(src, f)} contains "${w}"`) }
  }
}
if (!brand) ok('no forbidden brand strings')

console.log('== no secret-looking literals ==')
let sec = 0
const SECRET_RE = [/sk-(?!demo)[A-Za-z0-9]{24,}/, /ghp_[A-Za-z0-9]{30,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/]
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8')
  for (const re of SECRET_RE) if (re.test(s)) { sec++; fail(`${path.relative(src, f)} matches ${re}`) }
}
if (!sec) ok('no secret-looking literals')

console.log(failed ? `\nstatic: ${failed} failure(s)` : '\nstatic: all passed')
process.exit(failed ? 1 : 0)
