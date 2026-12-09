/**
 * 插件文档与源码对比（纯前端，对齐 rc.52 task-plugins/components/{source-diff,plugin-readme-section,plugin-changelog-panel}
 * 与 lib/{plugin-document,plugin-readme,plugin-changelog}）。
 * - SourceDiff：按行 LCS 对比两段源码（行数过大时诚实提示不对比）。
 * - 文档：README.md / CHANGELOG.md 由浏览器从市场源读取（api.fetchMarketplaceDocument，演示态读本地示例）。
 *   读取后按原版格式规则校验：不允许原始 HTML 与图片，链接只允许 http/https/mailto/相对地址；CHANGELOG 需要
 *   front matter（changelogVersion: 1、plugin、version、locale）、`# Changelog`、`## [版本]` 与按固定顺序的 `### 分类` 列表。
 *   渲染统一经 lib/markdown（marked + DOMPurify）。
 */
import { useEffect, useMemo, useState } from 'react'
import { Lexer, type Token, type Tokens } from 'marked'
import { Markdown } from '../../../lib/markdown'
import { ErrorState, Loading } from '../../../components/ui'
import { useAdmin } from '../context'
import type { MarketplaceDocument, MarketplaceIndexVersion, MarketplacePlugin } from '../types'
import { errMsg } from './sys-shared'

/* ---------------- 行级 diff ---------------- */
export type DiffLine = { kind: 'same' | 'added' | 'removed'; text: string; a?: number; b?: number }
const MAX_CELLS = 4_000_000

/** 行级 LCS；规模过大（行数乘积超过上限）返回 null */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const L = before.split('\n'), R = after.split('\n')
  if ((L.length + 1) * (R.length + 1) > MAX_CELLS) return null
  const w = R.length + 1
  const len = new Uint32Array((L.length + 1) * w)
  for (let i = L.length - 1; i >= 0; i--) for (let j = R.length - 1; j >= 0; j--)
    len[i * w + j] = L[i] === R[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
  const out: DiffLine[] = []
  let i = 0, j = 0
  while (i < L.length || j < R.length) {
    if (i < L.length && j < R.length && L[i] === R[j]) { out.push({ kind: 'same', text: L[i], a: i + 1, b: j + 1 }); i++; j++ }
    else if (j < R.length && (i === L.length || len[i * w + j + 1] >= len[(i + 1) * w + j])) { out.push({ kind: 'added', text: R[j], b: j + 1 }); j++ }
    else { out.push({ kind: 'removed', text: L[i], a: i + 1 }); i++ }
  }
  return out
}

export function SourceDiff({ before, after, beforeLabel, afterLabel }: { before: string; after: string; beforeLabel: string; afterLabel: string }) {
  const lines = useMemo(() => (before === after ? [] : diffLines(before, after)), [before, after])
  if (before === after) return <p role="status" className="kbq-a-diff-empty">两个版本的源码完全相同。</p>
  if (!lines) return <p role="status" className="kbq-a-diff-empty">源码过大，无法在浏览器内逐行对比。请分别查看两个版本的源码。</p>
  const add = lines.filter((l) => l.kind === 'added').length, del = lines.filter((l) => l.kind === 'removed').length
  return (
    <div className="stack-sm">
      <div className="row-wrap small" aria-live="polite">
        <span className="mono">{beforeLabel} → {afterLabel}</span><span className="spacer" />
        <span className="kbq-a-diff-add">+{add}</span><span className="kbq-a-diff-del">−{del}</span>
      </div>
      <div className="kbq-a-diff" role="table" aria-label={`源码对比：${beforeLabel} 与 ${afterLabel}`}>
        {lines.map((l, k) => (
          <div key={k} role="row" className={`kbq-a-diff-row is-${l.kind}`}>
            <span role="cell" className="kbq-a-diff-no" aria-label={l.a ? `旧行 ${l.a}` : undefined}>{l.a ?? ''}</span>
            <span role="cell" className="kbq-a-diff-no" aria-label={l.b ? `新行 ${l.b}` : undefined}>{l.b ?? ''}</span>
            <span role="cell" className="kbq-a-diff-sign" aria-label={l.kind === 'added' ? '新增' : l.kind === 'removed' ? '删除' : undefined}>{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ' '}</span>
            <span role="cell" className="kbq-a-diff-text">{l.text || ' '}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------- 文档读取与校验 ---------------- */
const LOCALE = 'zh-CN'
export class DocFormatError extends Error {
  constructor(readonly file: string, readonly problem: string, readonly sourceUrl: string) { super(`${file}：${problem}`); this.name = 'DocFormatError' }
}

/** 相对索引地址解析（原版 resolvePluginSourceUrl：只允许 https，且不带账号信息） */
export function resolveDocUrl(indexUrl: string, path: string): string | null {
  try { const u = new URL(path, indexUrl); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null }
}

/** 极简 front matter：只支持 `key: value` 与一层 `translations:` 映射（原版用 YAML 解析，键集合受限） */
function frontMatter(text: string, file: string, src: string, required: boolean, keys: string[]) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines[0] !== '---') { if (required) throw new DocFormatError(file, '缺少 front matter', src); return { data: {} as Record<string, unknown>, body: lines.join('\n') } }
  const end = lines.indexOf('---', 1)
  if (end < 1) throw new DocFormatError(file, 'front matter 未闭合', src)
  const data: Record<string, unknown> = {}
  let nest: Record<string, string> | null = null
  for (const raw of lines.slice(1, end)) {
    if (!raw.trim()) continue
    const m = raw.match(/^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!m) throw new DocFormatError(file, `front matter 无法解析：${raw.trim()}`, src)
    const [, ind, k, v] = m
    if (ind && nest) { nest[k] = v.replace(/^["']|["']$/g, ''); continue }
    if (!keys.includes(k)) throw new DocFormatError(file, `front matter 含不允许的键 ${k}`, src)
    if (!v) { nest = {}; data[k] = nest; continue }
    nest = null
    data[k] = /^\d+$/.test(v) ? Number(v) : v.replace(/^["']|["']$/g, '')
  }
  return { data, body: lines.slice(end + 1).join('\n') }
}

const linkOk = (href: string) => { try { return ['http:', 'https:', 'mailto:'].includes(new URL(href).protocol) } catch { return true } }

/** 原版 checkReadmeTokens：不允许 HTML、图片与危险链接（含嵌套） */
function checkTokens(tokens: Token[] | undefined, file: string, src: string, depth = 0): void {
  if (!tokens || depth > 32) return
  for (const t of tokens) {
    if (t.type === 'html') throw new DocFormatError(file, '不允许原始 HTML', src)
    if (t.type === 'image') throw new DocFormatError(file, '不允许图片', src)
    if (t.type === 'link' && !linkOk((t as Tokens.Link).href)) throw new DocFormatError(file, `不允许的链接 ${(t as Tokens.Link).href}`, src)
    if (t.type === 'list') for (const it of (t as Tokens.List).items) checkTokens(it.tokens, file, src, depth + 1)
    else if (t.type === 'table') { const tb = t as Tokens.Table; tb.header.forEach((c) => checkTokens(c.tokens, file, src, depth + 1)); tb.rows.forEach((r) => r.forEach((c) => checkTokens(c.tokens, file, src, depth + 1))) }
    else if ('tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)) checkTokens((t as { tokens: Token[] }).tokens, file, src, depth + 1)
  }
}

type DocFile = { url: string; name: string; sourceUrl: string; locale: string }
function docFiles(indexUrl: string, doc: MarketplaceDocument, base: 'README' | 'CHANGELOG') {
  const cu = resolveDocUrl(indexUrl, doc.path)
  const tr = doc.translations?.[LOCALE]
  const tu = tr ? resolveDocUrl(indexUrl, tr.path) : null
  return {
    canonical: cu ? { url: cu, name: `${base}.md`, sourceUrl: doc.sourceUrl ?? cu, locale: 'en' } as DocFile : null,
    translation: tr && tu ? { url: tu, name: `${base}.${LOCALE}.md`, sourceUrl: tr.sourceUrl ?? tu, locale: LOCALE } as DocFile : null,
  }
}

export type Readme = { locale: string; sourceUrl: string; markdown: string }
function parseReadme(text: string, f: DocFile): Readme {
  const fm = frontMatter(text, f.name, f.sourceUrl, false, ['locale', 'translations'])
  if (fm.data.locale !== undefined && fm.data.locale !== f.locale) throw new DocFormatError(f.name, `locale 应为 ${f.locale}`, f.sourceUrl)
  const tokens = Lexer.lex(fm.body, { gfm: true })
  const first = tokens.find((t) => t.type !== 'space' && t.type !== 'def')
  if (first?.type !== 'heading' || (first as Tokens.Heading).depth !== 1) throw new DocFormatError(f.name, '第一行必须是一级标题', f.sourceUrl)
  checkTokens(tokens, f.name, f.sourceUrl)
  return { locale: f.locale, sourceUrl: f.sourceUrl, markdown: fm.body }
}

export const CHANGELOG_CATEGORIES = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security', 'Migration'] as const
const CAT_ZH: Record<string, string> = { Added: '新增', Changed: '变更', Deprecated: '弃用', Removed: '移除', Fixed: '修复', Security: '安全', Migration: '迁移说明' }
export type Changelog = { version: string; locale: string; sourceUrl: string; sections: { category: string; markdown: string }[]; translations: Record<string, string> }

function parseChangelog(text: string, f: DocFile, plugin: string, version: string): Changelog {
  const fm = frontMatter(text, f.name, f.sourceUrl, true, ['changelogVersion', 'plugin', 'version', 'locale', 'translations'])
  if (fm.data.changelogVersion !== 1) throw new DocFormatError(f.name, 'changelogVersion 必须为 1', f.sourceUrl)
  const want: Record<string, string> = { plugin, version, locale: f.locale }
  for (const k of ['plugin', 'version', 'locale']) if (fm.data[k] !== want[k]) throw new DocFormatError(f.name, `${k} 应为 ${want[k]}`, f.sourceUrl)
  const tokens = Lexer.lex(fm.body, { gfm: true }).filter((t) => t.type !== 'space')
  const h = (i: number, d: number) => tokens[i]?.type === 'heading' && (tokens[i] as Tokens.Heading).depth === d ? (tokens[i] as Tokens.Heading).text : null
  if (h(0, 1) !== 'Changelog') throw new DocFormatError(f.name, '第一行必须是 # Changelog', f.sourceUrl)
  if (h(1, 2) !== `[${version}]`) throw new DocFormatError(f.name, `第二个标题必须是 ## [${version}]`, f.sourceUrl)
  const sections: Changelog['sections'] = []
  let prev = -1
  for (let i = 2; i < tokens.length; i += 2) {
    const cat = h(i, 3)
    const idx = cat ? (CHANGELOG_CATEGORIES as readonly string[]).indexOf(cat) : -1
    if (idx < 0) throw new DocFormatError(f.name, `未知分类 ${cat ?? tokens[i].type}`, f.sourceUrl)
    if (idx <= prev) throw new DocFormatError(f.name, '分类顺序不正确', f.sourceUrl)
    prev = idx
    const list = tokens[i + 1] as Tokens.List | undefined
    if (list?.type !== 'list' || list.ordered || !list.items.length) throw new DocFormatError(f.name, `${cat} 下必须是无序列表`, f.sourceUrl)
    for (const it of list.items) { if (it.task) throw new DocFormatError(f.name, '不允许任务复选框', f.sourceUrl); checkTokens(it.tokens, f.name, f.sourceUrl) }
    sections.push({ category: cat!, markdown: list.raw })
  }
  if (!sections.some((s) => s.category !== 'Migration')) throw new DocFormatError(f.name, '至少需要一个非迁移说明的分类', f.sourceUrl)
  const tr = fm.data.translations
  return { version, locale: f.locale, sourceUrl: f.sourceUrl, sections, translations: tr && typeof tr === 'object' ? tr as Record<string, string> : {} }
}

/** 为未在索引中列出 changelog 的旧版本推导 plugin.js 同目录的 CHANGELOG.md */
function fallbackChangelog(indexUrl: string, v: MarketplaceIndexVersion): DocFile | null {
  const src = resolveDocUrl(indexUrl, v.path)
  if (!src || !new URL(src).pathname.endsWith('/plugin.js')) return null
  const url = new URL('CHANGELOG.md', src).href
  return { url, name: 'CHANGELOG.md', sourceUrl: url, locale: 'en' }
}

type Fetch = (url: string) => Promise<string | null>
async function loadReadme(get: Fetch, indexUrl: string, v: MarketplaceIndexVersion): Promise<Readme | null> {
  if (!v.readme) return null
  const files = docFiles(indexUrl, v.readme, 'README')
  if (files.translation) { try { const t = await get(files.translation.url); if (t !== null) return parseReadme(t, files.translation) } catch { /* 翻译缺失或无效时回落英文 */ } }
  if (!files.canonical) return null
  const t = await get(files.canonical.url)
  return t === null ? null : parseReadme(t, files.canonical)
}
async function loadChangelog(get: Fetch, indexUrl: string, plugin: string, v: MarketplaceIndexVersion): Promise<Changelog | null> {
  let canonical: DocFile | null, translation: DocFile | null = null
  if (v.changelog) ({ canonical, translation } = docFiles(indexUrl, v.changelog, 'CHANGELOG'))
  else canonical = fallbackChangelog(indexUrl, v)
  if (!canonical) return null
  const t = await get(canonical.url)
  if (t === null) return null
  const en = parseChangelog(t, canonical, plugin, v.version)
  if (!v.changelog && en.translations[LOCALE]) { const u = new URL(en.translations[LOCALE], canonical.url).href; translation = { url: u, name: `CHANGELOG.${LOCALE}.md`, sourceUrl: u, locale: LOCALE } }
  if (!translation) return en
  try {
    const tt = await get(translation.url)
    if (tt !== null) {
      const zh = parseChangelog(tt, translation, plugin, v.version)
      // 原版：译文分类必须与英文逐一对应，否则回落英文
      if (zh.sections.length === en.sections.length && zh.sections.every((s, i) => s.category === en.sections[i].category)) return zh
    }
  } catch { /* 回落英文 */ }
  return en
}

function useDoc<T>(load: (get: Fetch) => Promise<T | null>, deps: unknown[]) {
  const { api } = useAdmin()
  const [st, setSt] = useState<{ loading: boolean; data: T | null; error: unknown }>({ loading: true, data: null, error: null })
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    setSt({ loading: true, data: null, error: null })
    load((u) => api.fetchMarketplaceDocument(u)).then((d) => alive && setSt({ loading: false, data: d, error: null }), (e) => alive && setSt({ loading: false, data: null, error: e }))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, n, ...deps])
  return { ...st, retry: () => setN((x) => x + 1) }
}

const SrcLink = ({ href, children }: { href: string; children: string }) => <a className="small" href={href} target="_blank" rel="noopener noreferrer">{children}</a>

export function ReadmeSection({ indexUrl, plugin, version }: { indexUrl: string; plugin: MarketplacePlugin; version: MarketplaceIndexVersion }) {
  const d = useDoc((get) => loadReadme(get, indexUrl, version), [indexUrl, plugin.key, version.version, version.readme?.path])
  if (!version.readme) return <p className="small muted" style={{ margin: 0 }}>该版本没有使用说明。</p>
  if (d.loading) return <Loading rows={2} />
  if (d.error instanceof DocFormatError) return <p className="small muted">无法显示使用说明：{d.error.problem}。<SrcLink href={d.error.sourceUrl}>查看源文件</SrcLink></p>
  if (d.error) return <ErrorState message={`无法加载使用说明：${errMsg(d.error)}`} onRetry={d.retry} />
  if (!d.data) return <p className="small muted" style={{ margin: 0 }}>该版本没有使用说明。</p>
  return (
    <section className="kbq-a-doc" aria-label="使用说明">
      {d.data.locale !== LOCALE && <p className="xs muted" role="status" style={{ margin: 0 }}>该使用说明没有中文版本，显示英文原文。</p>}
      <div lang={d.data.locale}><Markdown source={d.data.markdown} markdown /></div>
    </section>
  )
}

export function ChangelogPanel({ indexUrl, plugin, version }: { indexUrl: string; plugin: MarketplacePlugin; version: MarketplaceIndexVersion }) {
  const d = useDoc((get) => loadChangelog(get, indexUrl, plugin.key, version), [indexUrl, plugin.key, version.version, version.changelog?.path, version.path])
  if (d.loading) return <Loading rows={3} />
  if (d.error instanceof DocFormatError) return <div className="stack-sm"><ErrorState message={`无法显示更新日志：${d.error.problem}`} /><SrcLink href={d.error.sourceUrl}>查看更新日志源文件</SrcLink></div>
  if (d.error) return <ErrorState message={`无法加载更新日志：${errMsg(d.error)}`} onRetry={d.retry} />
  if (!d.data) return <p className="small muted" style={{ margin: 0 }}>该版本没有更新日志。</p>
  const c = d.data
  return (
    <div className="stack" aria-label={`v${c.version} 更新日志`}>
      <div className="row-wrap"><span className="mono small muted">v{c.version}</span><span className="spacer" /><SrcLink href={c.sourceUrl}>查看更新日志源文件</SrcLink></div>
      {c.locale !== LOCALE && <p className="xs muted" role="status" style={{ margin: 0 }}>该更新日志没有中文版本，显示英文原文。</p>}
      {c.sections.map((s) => (
        <section key={s.category} className="stack-sm">
          <h4 style={{ margin: 0 }}>{CAT_ZH[s.category] ?? s.category}</h4>
          <div lang={c.locale}><Markdown source={s.markdown} markdown /></div>
        </section>
      ))}
    </div>
  )
}
