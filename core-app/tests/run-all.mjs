// Full check: typecheck -> build -> static -> browser e2e.
// Usage (from core-app/app): node ../tests/run-all.mjs [--shots]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import url from 'node:url'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const app = path.resolve(here, '..', 'app')
const node = process.execPath
const extra = process.argv.slice(2)
const steps = [
  ['typecheck', [path.join(app, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', path.join(app, 'tsconfig.json'), '--noEmit']],
  ['build', [path.join(app, 'scripts', 'build.mjs')]],
  ['static', [path.join(here, 'static.mjs')]],
  ['e2e', [path.join(here, 'e2e.mjs'), ...extra]],
  ['interactions', [path.join(here, 'interactions.mjs')]],
]
const summary = []
for (const [name, args] of steps) {
  console.log(`\n######## ${name} ########`)
  const r = spawnSync(node, args, { cwd: app, stdio: 'inherit' })
  summary.push([name, r.status === 0])
  if (r.status !== 0 && (name === 'typecheck' || name === 'build')) break
}
console.log('\n######## summary ########')
for (const [n, ok] of summary) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`)
process.exit(summary.every(([, ok]) => ok) && summary.length === steps.length ? 0 : 1)
