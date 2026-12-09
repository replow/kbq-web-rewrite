import { Link } from 'react-router'
import { useApi, useTitle } from '../../hooks'
import { useSession } from '../../lib/session'
import { CodeBlock, CopyButton } from '../../components/ui'
import { Markdown, isHttpUrl, isLikelyHtml } from '../../lib/markdown'
import type { PricingData } from './pricing-lib'
import '../../styles/public.css'

/** Stats come only from this site's own /api/pricing; nothing is shown when it is unavailable. */
function Stats({ enabled }: { enabled: boolean }) {
  const { data } = useApi<PricingData>(enabled ? '/api/pricing' : null)
  const rows = data?.data ?? []
  if (!rows.length) return null
  const vendors = new Set(rows.map((r) => r.vendor_id).filter((v) => v)).size
  const eps = new Set(rows.flatMap((r) => r.supported_endpoint_types ?? [])).size
  const groups = Object.keys(data?.group_ratio ?? {}).length
  const items = [
    { v: rows.length, l: '可用模型' },
    vendors ? { v: vendors, l: '模型供应商' } : null,
    eps ? { v: eps, l: '兼容端点类型' } : null,
    groups ? { v: groups, l: '计费分组' } : null,
  ].filter(Boolean) as { v: number; l: string }[]
  return (
    <section aria-labelledby="stats-h" className="home-stats">
      <h2 id="stats-h" className="sr-only">本站数据</h2>
      <dl>{items.map((s) => <div key={s.l}><dt>{s.l}</dt><dd className="num">{s.v.toLocaleString('zh-CN')}</dd></div>)}</dl>
      <p className="xs muted">数据来自本站模型定价接口，实时统计。</p>
    </section>
  )
}

const STEPS = [
  { t: '配置', d: '注册并在「令牌」页创建 API 令牌，按需设置额度、有效期、可用模型与 IP 白名单。' },
  { t: '接入', d: '把 Base URL 换成本站地址，使用 OpenAI、Claude、Gemini 等兼容接口直接调用。' },
  { t: '监控', d: '在仪表盘与使用日志中查看每次调用的模型、Token、耗时与费用。' },
]

export default function Home() {
  useTitle('首页')
  const { status, user } = useSession()
  const custom = useApi<string>('/api/home_page_content')
  const addr = status.server_address || location.origin
  const content = (custom.data ?? '').trim()

  // Admin-configured home content (原站 features/home): URL → sandboxed iframe, HTML → isolated
  // sanitized document, anything else → Markdown. All through DOMPurify (lib/markdown).
  if (content) {
    if (isHttpUrl(content)) return <><h1 className="sr-only">首页</h1><Markdown source={content} title="自定义首页" frameHeight="calc(100vh - 120px)" /></>
    const html = isLikelyHtml(content)
    return <><h1 className="sr-only">首页</h1><Markdown source={content} isolated={html} title="自定义首页" /></>
  }

  const sample = `curl ${addr}/v1/chat/completions \\
  -H "Authorization: Bearer $KBQ_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"你好"}]}'`

  return (
    <>
      <section className="hero">
        <h1>一个密钥，接入主流大模型</h1>
        <p>空悲切 KBQ API 统一转发 OpenAI、Claude、Gemini、DeepSeek、GLM 等模型，兼容 OpenAI 接口格式，按量计费、用量透明。</p>
        <div className="cta">
          <Link className="btn btn-primary btn-lg" to={user ? '/keys' : '/sign-up'}>{user ? '创建 API 令牌' : '免费注册'}</Link>
          <Link className="btn btn-lg" to="/pricing">查看模型与价格</Link>
        </div>
      </section>

      <Stats enabled={status.pricing_enabled !== false && !(status.pricing_require_auth && !user)} />

      <section aria-labelledby="addr-h" className="card card-pad" style={{ maxWidth: 760 }}>
        <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
          <h2 id="addr-h" style={{ fontSize: 'var(--fs-md)' }}>API 地址</h2>
          <code className="inline-code ellipsis" style={{ maxWidth: '100%' }}>{addr}</code>
          <CopyButton text={addr} label="复制地址" />
        </div>
        <CodeBlock lang="bash" code={sample} />
      </section>

      <h2 className="section-title">为什么选择</h2>
      <div className="feature-grid">
        <div><h3>统一接口</h3><p>OpenAI Chat / Responses、Anthropic Messages、Gemini 原生格式均可直连，切换模型只改一个字段。</p></div>
        <div><h3>多渠道容灾</h3><p>同一模型挂载多条上游，按优先级与权重分流，失败自动重试其他渠道。</p></div>
        <div><h3>用量透明</h3><p>每次调用记录模型、token、耗时与费用，支持按令牌、模型、时间筛选与导出。</p></div>
        <div><h3>令牌细粒度控制</h3><p>额度、有效期、可用模型、IP 白名单、分组，按项目分别管理。</p></div>
      </div>

      <section aria-labelledby="how-h">
        <h2 id="how-h" className="section-title">工作方式</h2>
        <ol className="how-steps">
          {STEPS.map((s, i) => <li key={s.t}><span className="how-num" aria-hidden>{i + 1}</span><div><h3>{s.t}</h3><p>{s.d}</p></div></li>)}
        </ol>
      </section>
    </>
  )
}
