// Assistant message renderer for /playground: fenced code → <CodeBlock> (copy button),
// other text → Markdown (lib/markdown renderMarkdown: marked GFM + DOMPurify) with
// KaTeX math ($…$, $$…$$, \(…\), \[…\]). Math is cut out before Markdown parsing,
// replaced by alphanumeric placeholders, then filled with katex.renderToString
// output (trust:false, throwOnError:false — KaTeX escapes its input), so the
// sanitizer never strips KaTeX's inline layout styles. Inline code spans are left
// untouched so `$x$` inside backticks stays literal.
import { useMemo } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { renderMarkdown } from '../../lib/markdown'
import { CodeBlock } from '../../components/ui'

function splitFences(s: string) {
  const out: { text?: string; code?: string; lang?: string }[] = []
  const re = /```([^\n`]*)\n([\s\S]*?)(?:\n?```|$)/g
  let last = 0, m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) })
    out.push({ code: m[2], lang: m[1].trim() || undefined })
    last = re.lastIndex
    if (m[0].length === 0) re.lastIndex++
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out
}

const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])([^\n$]+?)(?<!\s)\$(?![\d$])/g

function renderMath(expr: string, display: boolean) {
  try { return katex.renderToString(expr.trim(), { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', output: 'htmlAndMathml' }) }
  catch { const d = document.createElement('code'); d.textContent = expr; return d.outerHTML }
}

export function mathMarkdownToHtml(text: string): string {
  const store: string[] = []
  // keep inline code literal: split on backtick spans, only scan the rest
  const withHolders = text.split(/(`+[^`\n]*`+)/).map((seg, i) => i % 2 ? seg : seg.replace(MATH, (_all, dd, db, ip, id) => {
    const display = dd !== undefined || db !== undefined
    const n = store.push(renderMath(dd ?? db ?? ip ?? id ?? '', display)) - 1
    return display ? `\n\nKBQMATHD${n}Z\n\n` : `KBQMATHI${n}Z`
  })).join('')
  let html = renderMarkdown(withHolders)
  if (store.length) {
    html = html.replace(/<p>KBQMATHD(\d+)Z<\/p>/g, (_m, n) => `<div class="kbq-math-block">${store[Number(n)]}</div>`)
      .replace(/KBQMATH[DI](\d+)Z/g, (_m, n) => store[Number(n)] ?? '')
  }
  return html
}

function TextPart({ text }: { text: string }) {
  const html = useMemo(() => mathMarkdownToHtml(text), [text])
  return <div className="prose md-body kbq-c-md" dangerouslySetInnerHTML={{ __html: html }} />
}

export function Rich({ text }: { text: string }) {
  const parts = useMemo(() => splitFences(text), [text])
  return <>{parts.map((p, i) => p.code !== undefined ? <CodeBlock key={i} code={p.code} lang={p.lang} /> : p.text!.trim() ? <TextPart key={i} text={p.text!} /> : null)}</>
}
