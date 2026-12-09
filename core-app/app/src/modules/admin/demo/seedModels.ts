/** 模型元数据 / 供应商 / 部署 种子数据（演示） */
import type { Deployment, ModelMeta, Vendor } from '../types';
import { nowSec } from './store';

const V: [string, string, string][] = [
  ['OpenAI', 'GPT、o 系列推理、图像与语音模型', 'openai'],
  ['Anthropic', 'Claude 系列对话与编码模型', 'anthropic'],
  ['Google', 'Gemini 多模态模型', 'google'],
  ['DeepSeek', '深度求索 对话与推理模型', 'deepseek'],
  ['xAI', 'Grok 系列', 'xai'],
  ['阿里云', '通义千问 Qwen 系列', 'qwen'],
  ['字节跳动', '豆包 Seed 系列', 'doubao'],
  ['Meta', 'Llama 开源权重模型', 'meta'],
  ['智谱 AI', 'GLM 系列', 'zhipu'],
  ['月之暗面', 'Kimi 系列', 'moonshot'],
  ['Mistral AI', 'Mistral / Codestral', 'mistral'],
];

export function seedVendors(): Vendor[] {
  const now = nowSec();
  return V.map(([name, description, icon], i) => ({
    id: i + 1, name, description, icon, status: i === 10 ? 0 : 1, sort: i + 1, model_count: 0,
    created_time: now - (200 - i * 3) * 86400,
  }));
}

type M = [name: string, vendor: number | null, tags: string, ctx: number, out: number, desc: string, price: [number, number, number?] | null, rule?: 0 | 1 | 2 | 3];
const MODELS: M[] = [
  ['gpt-4o', 1, '对话,视觉,工具调用', 128000, 16384, '通用旗舰多模态模型', null],
  ['gpt-4o-mini', 1, '对话,视觉,工具调用', 128000, 16384, '低成本快速模型', null],
  ['gpt-4.1', 1, '对话,工具调用,长上下文', 1047576, 32768, '长上下文编码与指令遵循', null],
  ['gpt-4.1-mini', 1, '对话,工具调用,长上下文', 1047576, 32768, '', null],
  ['gpt-5', 1, '对话,推理,工具调用', 400000, 128000, '新一代旗舰推理模型', [1.25, 10, 0.125]],
  ['gpt-5-mini', 1, '对话,推理', 400000, 128000, '', [0.25, 2, 0.025]],
  ['o3', 1, '推理', 200000, 100000, '深度推理模型', null],
  ['o4-mini', 1, '推理,视觉', 200000, 100000, '', null],
  ['text-embedding-3-large', 1, '向量', 8191, 0, '3072 维向量', null],
  ['text-embedding-3-small', 1, '向量', 8191, 0, '1536 维向量', null],
  ['dall-e-3', 1, '图像生成', 4000, 0, '', null],
  ['gpt-image-1', 1, '图像生成,图像编辑', 32000, 0, '', null],
  ['whisper-1', 1, '语音识别', 0, 0, '', null],
  ['tts-1', 1, '语音合成', 4096, 0, '', null],
  ['claude-sonnet-4-5', 2, '对话,推理,视觉,工具调用', 200000, 64000, '编码与智能体任务主力', [3, 15, 0.3]],
  ['claude-opus-4-1', 2, '对话,推理,视觉', 200000, 32000, '最强推理与写作', [15, 75, 1.5]],
  ['claude-haiku-4-5', 2, '对话,视觉', 200000, 64000, '快速低价', null],
  ['gemini-2.5-pro', 3, '对话,推理,视觉,长上下文', 1048576, 65536, '', null],
  ['gemini-2.5-flash', 3, '对话,视觉,长上下文', 1048576, 65536, '', null],
  ['gemini-2.0-flash', 3, '对话,视觉', 1048576, 8192, '', null],
  ['deepseek-chat', 4, '对话,工具调用', 128000, 8192, 'DeepSeek-V3.2 非思考模式', null],
  ['deepseek-reasoner', 4, '推理', 128000, 65536, 'DeepSeek-V3.2 思考模式', null],
  ['grok-4', 5, '对话,推理,视觉', 256000, 64000, '', null],
  ['grok-3-mini', 5, '对话,推理', 131072, 16384, '', null],
  ['qwen-max', 6, '对话', 32768, 8192, '', null],
  ['qwen-plus', 6, '对话,长上下文', 131072, 16384, '', null],
  ['qwen3-coder-plus', 6, '对话,编码', 1000000, 65536, '', null],
  ['qwen2.5:14b', 6, '对话,开源', 32768, 8192, '内网自部署', [0, 0], 0],
  ['doubao-seed-1-6', 7, '对话,推理,视觉', 256000, 32000, '', null],
  ['doubao-1-5-pro-32k', 7, '对话', 32768, 12288, '', null],
  ['llama3.1:8b', 8, '对话,开源', 131072, 8192, '内网自部署', [0, 0]],
  ['glm-4.6', 9, '对话,编码,工具调用', 200000, 128000, '', null],
  ['kimi-k2', 10, '对话,编码,工具调用', 131072, 16384, '', null],
  ['mistral-large', 11, '对话', 131072, 8192, '', null],
  ['claude-', 2, '对话', 200000, 64000, '前缀规则：匹配全部 claude- 开头模型的默认元数据', null, 1],
  ['-thinking', null, '推理', 0, 0, '后缀规则：思考变体', null, 3],
];

export function seedModels(): ModelMeta[] {
  const now = nowSec();
  return MODELS.map(([model_name, vendor_id, tags, context_length, max_output, description, price, rule], i) => ({
    id: i + 1,
    model_name, description, icon: '', tags, vendor_id, context_length, max_output,
    status: model_name === 'gemini-2.0-flash' || model_name === 'mistral-large' ? 0 : 1,
    price_override: price ? { input: price[0], output: price[1], ...(price[2] !== undefined ? { cache: price[2] } : {}) } : null,
    name_rule: rule ?? 0,
    sync_official: vendor_id !== null && !model_name.includes(':') && rule === undefined,
    bound_channels: 0,
    enable_groups: model_name.startsWith('o3') || model_name === 'claude-opus-4-1' ? ['vip', 'svip', 'enterprise'] : ['default', 'vip', 'svip', 'enterprise'],
    created_time: now - (150 - i * 2) * 86400,
    updated_time: now - (i % 9) * 86400 - i * 1300,
  }));
}

export function seedDeployments(): Deployment[] {
  const now = nowSec();
  const H = 3600;
  const d = (id: string, name: string, model: string, hardware: string, gpu_count: number, replicas: number, region: string,
    status: Deployment['status'], hourly_cost: number, createdAgoH: number, expiresInH: number, env_keys: string[]): Deployment => ({
    id, name, model, provider: 'io.net', hardware, gpu_count, replicas, region, status,
    endpoint: status === 'running' ? `https://${id}.deploy.kbq.local/v1` : '',
    hourly_cost, created_time: now - createdAgoH * H, expires_at: now + expiresInH * H, env_keys,
  });
  return [
    d('dep-7f3a21', 'qwen2.5-14b 生产', 'Qwen/Qwen2.5-14B-Instruct', 'NVIDIA A100 80GB', 1, 2, 'us-east', 'running', 2.86, 240, 480, ['HF_TOKEN', 'MAX_MODEL_LEN']),
    d('dep-91c0be', 'llama3.1-70b 评测', 'meta-llama/Llama-3.1-70B-Instruct', 'NVIDIA H100 80GB', 4, 1, 'eu-west', 'running', 11.4, 30, 18, ['HF_TOKEN']),
    d('dep-2b8d47', 'deepseek-r1-distill 实验', 'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B', 'NVIDIA L40S', 2, 1, 'ap-southeast', 'pending', 3.1, 1, 72, []),
    d('dep-c4e910', 'embedding 批处理', 'BAAI/bge-m3', 'NVIDIA RTX 4090', 1, 1, 'us-west', 'stopped', 0.69, 400, 0, ['BATCH_SIZE']),
    d('dep-5a06f2', 'glm-4 镜像压测', 'THUDM/glm-4-9b-chat', 'NVIDIA A6000', 1, 1, 'us-east', 'failed', 0.98, 50, 46, ['HF_TOKEN']),
    d('dep-e83317', 'mixtral 旧实例', 'mistralai/Mixtral-8x7B-Instruct-v0.1', 'NVIDIA A100 40GB', 2, 1, 'eu-central', 'expired', 3.4, 900, -168, []),
  ];
}
