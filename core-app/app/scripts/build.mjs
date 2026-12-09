// Build script: esbuild bundle + static index.html + SPA-fallback preview server.
// Usage: node scripts/build.mjs [--serve] [--mode=demo|api]
// node_modules may live outside the workspace (iSH: workspace FS disallows
// symlinks/exec). Set KBQ_MODULES=/root/kbq-build/node_modules (default tries
// ./node_modules then /root/kbq-build/node_modules).
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const candidates = [process.env.KBQ_MODULES, path.join(root, 'node_modules'), '/root/kbq-build/node_modules'].filter(Boolean)
const modulesDir = candidates.find((d) => fs.existsSync(path.join(d, 'esbuild')))
if (!modulesDir) {
  console.error('[build] esbuild not found in', candidates.join(', '))
  process.exit(1)
}
const require = createRequire(path.join(modulesDir, 'noop.js'))
const esbuild = require('esbuild')

const args = process.argv.slice(2)
const serve = args.includes('--serve')
const mode = (args.find((a) => a.startsWith('--mode=')) || '--mode=demo').split('=')[1]
const outdir = path.join(root, 'dist')

fs.rmSync(outdir, { recursive: true, force: true })
fs.mkdirSync(path.join(outdir, 'assets'), { recursive: true })
for (const f of fs.readdirSync(path.join(root, 'public'))) {
  fs.copyFileSync(path.join(root, 'public', f), path.join(outdir, f))
}

const started = Date.now()
const result = await esbuild.build({
  entryPoints: { app: path.join(root, 'src/main.tsx') },
  bundle: true,
  outdir: path.join(outdir, 'assets'),
  format: 'esm',
  splitting: false,
  minify: !serve,
  sourcemap: serve ? 'inline' : false,
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  nodePaths: [modulesDir],
  define: {
    'process.env.NODE_ENV': JSON.stringify(serve ? 'development' : 'production'),
    __KBQ_DEFAULT_MODE__: JSON.stringify(mode),
    __KBQ_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  loader: { '.png': 'file', '.svg': 'file', '.woff': 'file', '.woff2': 'file', '.ttf': 'file' },
  metafile: true,
  logLevel: 'warning',
})

const outputs = Object.keys(result.metafile.outputs).map((p) => path.relative(outdir, path.resolve(p)))
const js = outputs.find((o) => o.endsWith('.js'))
const css = outputs.find((o) => o.endsWith('.css'))
const html = fs
  .readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace('<!--CSS-->', css ? `<link rel="stylesheet" href="/${css}">` : '')
  .replace('<!--JS-->', `<script type="module" src="/${js}"></script>`)
fs.writeFileSync(path.join(outdir, 'index.html'), html)

const sizes = outputs.map((o) => `${o} ${(fs.statSync(path.join(outdir, o)).size / 1024).toFixed(1)}KB`)
console.log(`[build] mode=${mode} ok in ${Date.now() - started}ms\n  ` + sizes.join('\n  '))
