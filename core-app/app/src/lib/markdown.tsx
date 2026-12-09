// Shared renderer for admin/backend-supplied rich content (原站 components/rich-content.tsx
// + lib/content-format.ts). Everything passes through DOMPurify before it touches the DOM.
//
//   <Markdown source={text} />                 auto: URL → iframe, HTML → sanitized HTML, else Markdown
//   <Markdown source={text} url="link" />      URL → external link card (legal documents, 原站 behaviour)
//   <Markdown source={text} html />            force HTML mode
//   <Markdown source={text} markdown />        force Markdown mode (e.g. chat messages)
//   <Markdown source={text} isolated />        HTML rendered inside a script-less sandboxed iframe
//                                              (admin <style> cannot leak into the app)
// Helpers: renderMarkdown(src) → sanitized HTML string, sanitizeHtml(html), isHttpUrl, isLikelyHtml.
import { useEffect, useMemo, useRef, useState } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import '../styles/markdown.css'

export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value.trim())) return false
  try { const u = new URL(value.trim()); return u.protocol === 'http:' || u.protocol === 'https:' } catch { return false }
}
export function isLikelyHtml(value: string): boolean {
  return /<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]|<style[\s>]|<script[\s>]|<\/?[a-z][\s\S]*>/i.test(value)
}

let hooked = false
function ensureHooks() {
  if (hooked) return
  hooked = true
  // External links open in a new tab without opener / referrer.
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node instanceof Element && node.tagName === 'A' && node.hasAttribute('href')) {
      const href = node.getAttribute('href') || ''
      if (/^(https?:)?\/\//i.test(href)) { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer') }
    }
  })
}

/** Sanitizes HTML for inline rendering: no scripts, no <style>, no event handlers, no forms. */
export function sanitizeHtml(html: string): string {
  ensureHooks()
  return DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'], FORBID_ATTR: ['style'] }) as unknown as string
}

/** Sanitizes a (possibly full) HTML document for an isolated, script-less iframe. Styles are kept. */
function sanitizeDocument(html: string): string {
  ensureHooks()
  const body = DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style'], FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select'] }) as unknown as string
  return body.replace(/<head>/i, '<head><meta charset="utf-8"><base target="_blank">')
}

/** Markdown → sanitized HTML string (GFM, optional single-line breaks). */
export function renderMarkdown(src: string, breaks = false): string {
  const raw = marked.parse(src, { gfm: true, breaks, async: false }) as string
  return sanitizeHtml(raw)
}

export interface MarkdownProps {
  source: string | null | undefined
  /** Force HTML mode. */
  html?: boolean
  /** Force Markdown mode (skip URL / HTML detection). */
  markdown?: boolean
  /** What to do when the whole content is one http(s) URL. Default 'iframe'. */
  url?: 'iframe' | 'link' | 'text'
  /** Render HTML in a sandboxed iframe (no scripts) so admin CSS stays contained. */
  isolated?: boolean
  breaks?: boolean
  className?: string
  /** Accessible title for iframes. */
  title?: string
  /** iframe height for URL mode (CSS value). Default 80vh. */
  frameHeight?: string
}

export function Markdown({ source, html, markdown, url = 'iframe', isolated, breaks, className, title = '自定义内容', frameHeight = '80vh' }: MarkdownProps) {
  const text = (source ?? '').trim()
  const kind: 'empty' | 'url' | 'html' | 'md' = !text ? 'empty'
    : markdown ? 'md' : html ? 'html' : isHttpUrl(text) ? 'url' : isLikelyHtml(text) ? 'html' : 'md'
  const out = useMemo(() => {
    if (kind === 'md') return renderMarkdown(text, breaks)
    if (kind === 'html') return isolated ? sanitizeDocument(text) : sanitizeHtml(text)
    return ''
  }, [kind, text, breaks, isolated])

  if (kind === 'empty') return null
  if (kind === 'url') {
    if (url === 'link') return (
      <div className={className}>
        <p>管理员为此内容配置了外部链接。</p>
        <a className="btn" href={text} target="_blank" rel="noopener noreferrer">查看文档</a>
      </div>
    )
    if (url === 'text') return <p className={className}><a href={text} target="_blank" rel="noopener noreferrer">{text}</a></p>
    return (
      <iframe title={title} src={text} className={className} style={{ width: '100%', height: frameHeight, border: 0, display: 'block' }}
        sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox allow-scripts allow-top-navigation-by-user-activation"
        referrerPolicy="strict-origin-when-cross-origin" loading="lazy" />
    )
  }
  if (kind === 'html' && isolated) return <IsolatedHtml doc={out} title={title} className={className} />
  return <div className={`prose md-body${className ? ` ${className}` : ''}`} dangerouslySetInnerHTML={{ __html: out }} />
}

/** Script-less same-origin sandbox: parent may measure height; content cannot run code. */
function IsolatedHtml({ doc, title, className }: { doc: string; title: string; className?: string }) {
  const ref = useRef<HTMLIFrameElement | null>(null)
  const [h, setH] = useState(400)
  useEffect(() => {
    const f = ref.current
    if (!f) return
    let ro: ResizeObserver | null = null
    const measure = () => { try { const b = f.contentDocument?.documentElement; if (b) setH(Math.max(120, b.scrollHeight)) } catch { /* ignore */ } }
    const onLoad = () => {
      measure()
      try { const b = f.contentDocument?.body; if (b && 'ResizeObserver' in window) { ro = new ResizeObserver(measure); ro.observe(b) } } catch { /* ignore */ }
    }
    f.addEventListener('load', onLoad)
    return () => { f.removeEventListener('load', onLoad); ro?.disconnect() }
  }, [doc])
  return <iframe ref={ref} title={title} srcDoc={doc} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
    className={className} style={{ width: '100%', height: h, border: 0, display: 'block' }} />
}
