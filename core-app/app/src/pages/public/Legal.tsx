import { useApi, useTitle } from '../../hooks'
import { Empty, ErrorState, Loading } from '../../components/ui'
import { Markdown, isHttpUrl, isLikelyHtml } from '../../lib/markdown'
import { isDemo } from '../../lib/mode'

const META = {
  about: { title: '关于', api: '/api/about', empty: '管理员尚未设置「关于」内容。可在 系统设置 → 站点 中填写，支持 Markdown、HTML 或 URL。' },
  'privacy-policy': { title: '隐私政策', api: '/api/privacy-policy', empty: '站点尚未发布隐私政策。' },
  'user-agreement': { title: '用户协议', api: '/api/user-agreement', empty: '站点尚未发布用户协议。' },
} as const

/**
 * /about, /privacy-policy, /user-agreement (原站 features/about + features/legal/legal-document.tsx).
 * Admin text is rendered through lib/markdown (DOMPurify). URL: /about embeds it in a sandboxed
 * iframe, legal documents show an external-link card (原站 behaviour). Full HTML documents are
 * rendered isolated so admin CSS cannot leak into the app.
 */
export default function Legal({ kind }: { kind: keyof typeof META }) {
  const m = META[kind]
  useTitle(m.title)
  const { data, loading, error, reload } = useApi<string>(m.api)
  const text = (data ?? '').trim()
  const isAbout = kind === 'about'
  const html = !!text && !isHttpUrl(text) && isLikelyHtml(text)

  if (!loading && !error && text && isAbout && isHttpUrl(text))
    return <><h1 className="sr-only">{m.title}</h1><Markdown source={text} title={m.title} frameHeight="calc(100vh - 140px)" /></>

  return (
    <article className="stack" style={{ maxWidth: html ? undefined : 860, margin: '0 auto', width: '100%' }}>
      <h1 className={html ? 'sr-only' : undefined} style={{ fontSize: 'var(--fs-2xl)' }}>{m.title}</h1>
      {isDemo() && text && <p className="small muted" role="note">演示模式：以下为本地示例文本。</p>}
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} />
        : !text ? <Empty title={isAbout ? '尚未设置关于内容' : '暂无内容'}><p>{m.empty}</p></Empty>
        : <Markdown source={text} url="link" isolated={html} title={m.title} className={html ? undefined : 'card card-pad'} />}
    </article>
  )
}
