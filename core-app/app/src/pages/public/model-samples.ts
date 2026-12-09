// Code samples for /pricing/:modelId (原站 components/model-details-api.tsx buildSample):
// endpoint type × language (cURL / Python / Node.js). Paths come from /api/pricing
// `supported_endpoint` ({path, method}); known defaults are used when the map is absent.
export type Lang = 'curl' | 'python' | 'node'
export const LANG_LABELS: Record<Lang, string> = { curl: 'cURL', python: 'Python', node: 'Node.js' }

const DEFAULT_PATHS: Record<string, string> = {
  openai: '/v1/chat/completions', 'openai-response': '/v1/responses', anthropic: '/v1/messages',
  gemini: '/v1beta/models/{model}:generateContent', embeddings: '/v1/embeddings', 'jina-rerank': '/v1/rerank',
  'image-generation': '/v1/images/generations',
}

export interface Endpoint { type: string; path: string; method: string }
export function resolveEndpoints(types: string[] | undefined, map: Record<string, string | { path?: string; method?: string }> | undefined, model: string): Endpoint[] {
  return (types ?? []).map((type) => {
    const info = map?.[type]
    const raw = typeof info === 'string' ? info : info?.path || DEFAULT_PATHS[type] || ''
    const method = (typeof info === 'object' && info?.method) || 'POST'
    return { type, path: raw.replace('{model}', encodeURIComponent(model)), method }
  }).filter((e) => e.path)
}

const KEY = 'KBQ_API_KEY'
export function buildSample(lang: Lang, ep: Endpoint, base: string, model: string): string {
  const url = `${base}${ep.path}`
  if (ep.type === 'anthropic') {
    if (lang === 'curl') return [`curl ${url} \\`, `  -H "x-api-key: $${KEY}" \\`, `  -H "anthropic-version: 2023-06-01" \\`, `  -H "Content-Type: application/json" \\`, `  -d '{"model":"${model}","max_tokens":1024,"messages":[{"role":"user","content":"Hello"}]}'`].join('\n')
    if (lang === 'python') return ['import os, anthropic', '', `client = anthropic.Anthropic(base_url="${base}", api_key=os.environ["${KEY}"])`, `msg = client.messages.create(model="${model}", max_tokens=1024, messages=[{"role": "user", "content": "Hello"}])`, 'print(msg.content[0].text)'].join('\n')
    return [`import Anthropic from '@anthropic-ai/sdk'`, '', `const client = new Anthropic({ baseURL: '${base}', apiKey: process.env.${KEY} })`, `const msg = await client.messages.create({ model: '${model}', max_tokens: 1024, messages: [{ role: 'user', content: 'Hello' }] })`, 'console.log(msg.content[0].text)'].join('\n')
  }
  if (ep.type === 'gemini') {
    const body = `{"contents":[{"parts":[{"text":"Hello"}]}]}`
    if (lang === 'curl') return [`curl "${url}" \\`, `  -H "x-goog-api-key: $${KEY}" \\`, `  -H "Content-Type: application/json" \\`, `  -d '${body}'`].join('\n')
    if (lang === 'python') return ['import os, requests', '', `r = requests.post("${url}", headers={"x-goog-api-key": os.environ["${KEY}"]}, json=${body})`, 'print(r.json()["candidates"][0]["content"]["parts"][0]["text"])'].join('\n')
    return [`const r = await fetch('${url}', {`, `  method: 'POST',`, `  headers: { 'x-goog-api-key': process.env.${KEY}, 'Content-Type': 'application/json' },`, `  body: JSON.stringify(${body}),`, '})', 'console.log((await r.json()).candidates[0].content.parts[0].text)'].join('\n')
  }
  if (ep.type === 'embeddings' || ep.type === 'jina-rerank') {
    const body = ep.type === 'jina-rerank' ? `{"model":"${model}","query":"什么是向量检索","documents":["文档一","文档二"]}` : `{"model":"${model}","input":"Hello"}`
    if (lang === 'curl') return [`curl ${url} \\`, `  -H "Authorization: Bearer $${KEY}" \\`, `  -H "Content-Type: application/json" \\`, `  -d '${body}'`].join('\n')
    if (lang === 'python' && ep.type === 'embeddings') return ['import os', 'from openai import OpenAI', '', `client = OpenAI(base_url="${base}/v1", api_key=os.environ["${KEY}"])`, `res = client.embeddings.create(model="${model}", input="Hello")`, 'print(len(res.data[0].embedding))'].join('\n')
    if (lang === 'python') return ['import os, requests', '', `r = requests.post("${url}", headers={"Authorization": f"Bearer {os.environ['${KEY}']}"}, json=${body})`, 'print(r.json())'].join('\n')
    return [`const r = await fetch('${url}', {`, `  method: 'POST',`, `  headers: { Authorization: \`Bearer \${process.env.${KEY}}\`, 'Content-Type': 'application/json' },`, `  body: JSON.stringify(${body}),`, '})', 'console.log(await r.json())'].join('\n')
  }
  if (ep.type === 'image-generation') {
    if (lang === 'curl') return [`curl ${url} \\`, `  -H "Authorization: Bearer $${KEY}" \\`, `  -H "Content-Type: application/json" \\`, `  -d '{"model":"${model}","prompt":"一只在月球上的猫","size":"1024x1024"}'`].join('\n')
    if (lang === 'python') return ['import os', 'from openai import OpenAI', '', `client = OpenAI(base_url="${base}/v1", api_key=os.environ["${KEY}"])`, `img = client.images.generate(model="${model}", prompt="一只在月球上的猫", size="1024x1024")`, 'print(img.data[0].url)'].join('\n')
    return [`import OpenAI from 'openai'`, '', `const client = new OpenAI({ baseURL: '${base}/v1', apiKey: process.env.${KEY} })`, `const img = await client.images.generate({ model: '${model}', prompt: '一只在月球上的猫', size: '1024x1024' })`, 'console.log(img.data[0].url)'].join('\n')
  }
  if (ep.type === 'openai-response') {
    if (lang === 'curl') return [`curl ${url} \\`, `  -H "Authorization: Bearer $${KEY}" \\`, `  -H "Content-Type: application/json" \\`, `  -d '{"model":"${model}","input":"Hello"}'`].join('\n')
    if (lang === 'python') return ['import os', 'from openai import OpenAI', '', `client = OpenAI(base_url="${base}/v1", api_key=os.environ["${KEY}"])`, `resp = client.responses.create(model="${model}", input="Hello")`, 'print(resp.output_text)'].join('\n')
    return [`import OpenAI from 'openai'`, '', `const client = new OpenAI({ baseURL: '${base}/v1', apiKey: process.env.${KEY} })`, `const resp = await client.responses.create({ model: '${model}', input: 'Hello' })`, 'console.log(resp.output_text)'].join('\n')
  }
  if (lang === 'curl') return [`curl ${url} \\`, `  -H "Authorization: Bearer $${KEY}" \\`, `  -H "Content-Type: application/json" \\`, `  -d '{"model":"${model}","messages":[{"role":"user","content":"Hello"}],"stream":true}'`].join('\n')
  if (lang === 'python') return ['import os', 'from openai import OpenAI', '', `client = OpenAI(base_url="${base}/v1", api_key=os.environ["${KEY}"])`, `resp = client.chat.completions.create(model="${model}", messages=[{"role": "user", "content": "Hello"}])`, 'print(resp.choices[0].message.content)'].join('\n')
  return [`import OpenAI from 'openai'`, '', `const client = new OpenAI({ baseURL: '${base}/v1', apiKey: process.env.${KEY} })`, `const resp = await client.chat.completions.create({ model: '${model}', messages: [{ role: 'user', content: 'Hello' }] })`, 'console.log(resp.choices[0].message.content)'].join('\n')
}
