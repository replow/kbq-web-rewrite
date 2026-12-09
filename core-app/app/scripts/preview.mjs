// Static preview server with SPA fallback (all unknown non-asset paths -> index.html).
// Usage: node scripts/preview.mjs [port]   (default 4174, binds 127.0.0.1)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..', 'dist')
const port = Number(process.argv[2] || process.env.PORT || 4174)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json' }

http
  .createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let file = path.join(root, path.normalize(p).replace(/^(\.\.[/\\])+/, ''))
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // Asset requests that miss are real 404s; routes fall back to the SPA shell.
      if (p.startsWith('/assets/')) { res.writeHead(404); return res.end('not found') }
      file = path.join(root, 'index.html')
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
    fs.createReadStream(file).pipe(res)
  })
  .listen(port, '127.0.0.1', () => console.log(`[preview] http://127.0.0.1:${port}/  root=${root}`))
