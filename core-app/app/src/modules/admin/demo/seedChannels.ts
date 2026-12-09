/** 渠道种子数据（演示）。密钥明文从不入库，仅记录 key_configured / key_count。 */
import type { Channel, ChannelStatus } from '../types';
import { nowSec, rng } from './store';

export const DEMO_GROUPS = ['default', 'vip', 'svip', 'enterprise', 'internal'];

type Row = [
  name: string, type: number, status: ChannelStatus, group: string, models: string, tag: string,
  priority: number, weight: number, base_url: string, keyCount: number, balance: number, rt: number, remark: string,
];

const ROWS: Row[] = [
  ['OpenAI 主线路-东京', 1, 1, 'default,vip', 'gpt-4o,gpt-4o-mini,gpt-4.1,gpt-4.1-mini,o4-mini', 'openai-main', 10, 60, 'https://api.openai.com', 3, 412.38, 820, '官方直连，日常主力'],
  ['OpenAI 主线路-新加坡', 1, 1, 'default,vip', 'gpt-4o,gpt-4o-mini,gpt-4.1,gpt-4.1-mini,o4-mini', 'openai-main', 10, 40, 'https://api.openai.com', 2, 186.04, 960, ''],
  ['OpenAI 推理专线', 1, 1, 'vip,svip,enterprise', 'o3,o4-mini,gpt-5,gpt-5-mini', 'openai-reasoning', 8, 100, 'https://api.openai.com', 1, 958.2, 2140, '仅高阶分组，限流 500 RPM'],
  ['OpenAI 图像与语音', 1, 1, 'default,vip,svip', 'dall-e-3,gpt-image-1,whisper-1,tts-1', 'openai-media', 5, 100, 'https://api.openai.com', 1, 73.5, 3310, ''],
  ['Azure 华东2 部署', 3, 1, 'enterprise', 'gpt-4o,gpt-4.1,text-embedding-3-large', 'azure', 9, 70, 'https://kbq-eastasia.openai.azure.com', 2, 0, 640, '企业合同额度，按月结算'],
  ['Azure 美西备份', 3, 2, 'enterprise', 'gpt-4o,gpt-4o-mini', 'azure', 2, 30, 'https://kbq-westus.openai.azure.com', 1, 0, 1180, '合同到期前手动停用'],
  ['Claude 官方-A', 14, 1, 'default,vip,svip', 'claude-sonnet-4-5,claude-haiku-4-5,claude-opus-4-1', 'claude-main', 10, 50, 'https://api.anthropic.com', 4, 523.91, 1320, ''],
  ['Claude 官方-B', 14, 3, 'default,vip,svip', 'claude-sonnet-4-5,claude-haiku-4-5', 'claude-main', 10, 50, 'https://api.anthropic.com', 2, 0.42, 0, '余额不足触发自动禁用'],
  ['Bedrock 东京', 33, 1, 'enterprise,svip', 'claude-sonnet-4-5,claude-opus-4-1', 'claude-cloud', 6, 100, '', 1, 0, 1560, 'IAM 角色鉴权'],
  ['Vertex 亚太', 41, 1, 'enterprise', 'claude-sonnet-4-5,gemini-2.5-pro', 'claude-cloud', 6, 100, '', 1, 0, 1710, ''],
  ['Gemini 官方', 24, 1, 'default,vip', 'gemini-2.5-pro,gemini-2.5-flash,gemini-2.0-flash', 'gemini', 7, 100, 'https://generativelanguage.googleapis.com', 5, 0, 890, '5 个项目轮询'],
  ['Gemini 免费层池', 24, 3, 'internal', 'gemini-2.5-flash,gemini-2.0-flash', 'gemini', 1, 100, 'https://generativelanguage.googleapis.com', 12, 0, 0, '429 过多被自动禁用'],
  ['DeepSeek 官方', 43, 1, 'default,vip,svip,enterprise', 'deepseek-chat,deepseek-reasoner,deepseek-v3.2-exp', 'deepseek', 9, 100, 'https://api.deepseek.com', 2, 264.17, 730, ''],
  ['xAI Grok', 48, 1, 'vip,svip', 'grok-4,grok-3-mini', 'xai', 5, 100, 'https://api.x.ai', 1, 91.3, 1480, ''],
  ['火山方舟-豆包', 45, 1, 'default,enterprise', 'doubao-seed-1-6,doubao-1-5-pro-32k,kimi-k2', 'cn-cloud', 6, 100, 'https://ark.cn-beijing.volces.com', 1, 1520.0, 410, '国内低延迟'],
  ['通义千问 百炼', 17, 1, 'default,enterprise', 'qwen-max,qwen-plus,qwen3-coder-plus', 'cn-cloud', 6, 100, 'https://dashscope.aliyuncs.com', 1, 860.75, 380, ''],
  ['OpenRouter 兜底', 20, 1, 'default,vip,svip', 'gpt-4o,claude-sonnet-4-5,gemini-2.5-pro,mistral-large,glm-4.6', 'fallback', 0, 100, 'https://openrouter.ai/api', 1, 48.66, 1890, '最低优先级兜底'],
  ['智谱兼容网关', 8, 1, 'default', 'glm-4.6', 'cn-cloud', 4, 100, 'https://open.bigmodel.cn/api/paas', 1, 0, 620, '走 OpenAI 兼容协议'],
  ['内网 Ollama-GPU01', 4, 1, 'internal', 'llama3.1:8b,qwen2.5:14b', 'self-hosted', 3, 60, 'http://10.0.3.21:11434', 0, 0, 260, '内网测试，不对外'],
  ['内网 Ollama-GPU02', 4, 2, 'internal', 'llama3.1:8b,qwen2.5:14b', 'self-hosted', 3, 40, 'http://10.0.3.22:11434', 0, 0, 0, '显卡维护中'],
  ['自建 vLLM 集群', 8, 1, 'internal,enterprise', 'qwen2.5:14b,llama3.1:8b', 'self-hosted', 4, 100, 'http://10.0.4.10:8000', 1, 0, 340, ''],
  ['Codex 插件渠道', 900, 1, 'vip,svip', 'gpt-5,gpt-5-mini,gpt-5-codex', 'plugin', 7, 100, '', 1, 0, 1630, '插件登录授权'],
  ['Embedding 专线', 1, 1, 'default,vip,svip,enterprise', 'text-embedding-3-large,text-embedding-3-small', 'openai-media', 5, 100, 'https://api.openai.com', 1, 37.2, 280, ''],
  ['OpenAI 旧账号', 1, 3, 'default', 'gpt-4o-mini', 'openai-main', 1, 10, 'https://api.openai.com', 1, 0, 0, '401 鉴权失败自动禁用'],
];

export function seedChannels(): Channel[] {
  const r = rng(20261208);
  const now = nowSec();
  return ROWS.map((row, i) => {
    const [name, type, status, group, models, tag, priority, weight, base_url, keyCount, balance, rt, remark] = row;
    const created = now - Math.floor((180 - i * 6) * 86400 + r() * 3600);
    return {
      id: i + 1,
      name, type, status, group, models, tag, priority, weight, base_url,
      key_configured: keyCount > 0 || type === 900,
      key_count: keyCount,
      multi_key_mode: keyCount > 1 ? (i % 2 ? 'polling' : 'random') : undefined,
      model_mapping: i === 16 ? JSON.stringify({ 'gpt-4o': 'openai/gpt-4o', 'claude-sonnet-4-5': 'anthropic/claude-sonnet-4.5' }, null, 2) : '',
      status_code_mapping: i === 0 ? JSON.stringify({ '400': '500' }) : '',
      param_override: i === 2 ? JSON.stringify({ reasoning_effort: 'medium' }) : '',
      header_override: '',
      test_model: models.split(',')[0] ?? '',
      auto_ban: !tag.startsWith('self-hosted'),
      remark,
      balance,
      balance_updated_time: balance > 0 ? now - Math.floor(r() * 86400 * 3) : 0,
      response_time: rt,
      test_time: rt > 0 ? now - Math.floor(r() * 86400) : 0,
      used_quota: Math.floor(r() * 9e8) + (status === 1 ? 5e7 : 0),
      created_time: created,
      plugin_key: type === 900 ? 'codex-login' : undefined,
    };
  });
}
