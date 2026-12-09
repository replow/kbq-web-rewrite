import { useState } from 'react';
import { useSettings } from '../context';
import { BoolField, Callout, Card, FormActions, Grid, JsonField, PageHeader, SecretField, TextField } from '../ui';
import { collect, parseJson, useOptionForm, v, type OptionForm } from '../useOptionForm';

/* ------------------------------------------------------------------ */
/* JSON 校验小工具                                                      */
/* ------------------------------------------------------------------ */

const j2 = (x: unknown) => JSON.stringify(x, null, 2);

function stringArray(raw: string, allowEmpty = true): string | null {
  const e = v.json(raw, 'array', allowEmpty);
  if (e) return e;
  if (!raw.trim()) return null;
  const arr = JSON.parse(raw) as unknown[];
  return arr.every((s) => typeof s === 'string' && s.trim()) ? null : '数组元素必须是非空字符串';
}

/** 去掉多余空白；空 = 使用 fallback */
const compactJson = (raw: string, fallback: string) => {
  if (!raw.trim()) return fallback;
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw;
  }
};

/* =============================== models/global =============================== */

const BLACKLIST_EXAMPLE = j2(['moonshotai/kimi-k2-thinking', 'kimi-k2-thinking', 're:.*@sha256:.*']);
const POLICY_EXAMPLE = j2({ enabled: true, all_channels: false, channel_ids: [1, 2], model_patterns: ['^gpt-4o.*$', '^gpt-5.*$'] });
const POLICY_ALL_EXAMPLE = j2({ enabled: true, all_channels: true, model_patterns: ['^gpt-4o.*$', '^gpt-5.*$'] });

export function ModelsGlobal() {
  const form = useOptionForm({
    id: 'models/global',
    keys: [
      'global.pass_through_request_enabled',
      'global.thinking_model_blacklist',
      'global.chat_completions_to_responses_policy',
      'general_setting.ping_interval_enabled',
      'general_setting.ping_interval_seconds',
    ],
    defaults: {
      'global.pass_through_request_enabled': 'false',
      'global.thinking_model_blacklist': '[]',
      'global.chat_completions_to_responses_policy': '{}',
      'general_setting.ping_interval_enabled': 'false',
      'general_setting.ping_interval_seconds': '60',
    },
    validate: (x) => {
      const policyErr = v.json(x['global.chat_completions_to_responses_policy'], 'object');
      let policyShape: string | null = null;
      if (!policyErr && x['global.chat_completions_to_responses_policy'].trim()) {
        const p = JSON.parse(x['global.chat_completions_to_responses_policy']) as Record<string, unknown>;
        if (p.channel_ids !== undefined && !(Array.isArray(p.channel_ids) && p.channel_ids.every((n) => Number.isInteger(n))))
          policyShape = 'channel_ids 必须是整数数组';
        else if (p.model_patterns !== undefined && !Array.isArray(p.model_patterns)) policyShape = 'model_patterns 必须是数组';
        else if (Array.isArray(p.model_patterns)) {
          const bad = (p.model_patterns as unknown[]).find((r) => {
            try {
              new RegExp(String(r));
              return false;
            } catch {
              return true;
            }
          });
          if (bad !== undefined) policyShape = `正则无效：${String(bad)}`;
        }
      }
      return collect([
        ['global.thinking_model_blacklist', stringArray(x['global.thinking_model_blacklist'])],
        ['global.chat_completions_to_responses_policy', policyErr ?? policyShape],
        [
          'general_setting.ping_interval_seconds',
          x['general_setting.ping_interval_enabled'] === 'true' ? v.int(x['general_setting.ping_interval_seconds'], { min: 1 }) : v.int(x['general_setting.ping_interval_seconds'], { min: 1, allowEmpty: true }),
        ],
      ]);
    },
    normalize: (x) => ({
      ...x,
      'global.thinking_model_blacklist': compactJson(x['global.thinking_model_blacklist'], '[]'),
      'global.chat_completions_to_responses_policy': compactJson(x['global.chat_completions_to_responses_policy'], '{}'),
    }),
  });
  const policy = parseJson<Record<string, unknown>>(form.get('global.chat_completions_to_responses_policy'), {});
  const pingOn = form.bool('general_setting.ping_interval_enabled');

  return (
    <div className="kbq-s-page">
      <PageHeader title="全局模型配置" desc="对所有渠道生效的请求处理行为。" />
      <Card title="请求透传">
        <BoolField
          form={form}
          k="global.pass_through_request_enabled"
          label="启用请求透传"
          desc="直接把客户端请求体转发给上游，不做参数改写。会绕过部分兼容处理，请谨慎开启。"
        />
      </Card>

      <Card title="思考后缀黑名单" desc="这些模型名不做 -thinking 等后缀解析">
        <JsonField form={form} k="global.thinking_model_blacklist" label="模型列表（JSON 数组）" rows={6} example={BLACKLIST_EXAMPLE} hint="字符串数组；以 re: 开头表示正则。留空保存为 []。" />
      </Card>

      <Card title="ChatCompletions → Responses 兼容" desc="把 /v1/chat/completions 请求转换为上游 Responses API">
        <Callout tone="warning">实验性功能：转换会改变上游计费与字段语义，建议先在少量渠道上验证。</Callout>
        <JsonField
          form={form}
          k="global.chat_completions_to_responses_policy"
          label="策略 JSON"
          rows={9}
          example={POLICY_EXAMPLE}
          hint="enabled、all_channels、channel_ids、model_patterns（正则）。留空保存为 {}。"
        />
        <div className="kbq-s-row">
          <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => form.set('global.chat_completions_to_responses_policy', POLICY_ALL_EXAMPLE)}>
            填入示例（全部渠道）
          </button>
        </div>
        <p className="kbq-s-muted kbq-s-small" aria-live="polite">
          当前：
          {policy.enabled === true
            ? policy.all_channels === true
              ? '对全部渠道启用'
              : `对 ${Array.isArray(policy.channel_ids) ? policy.channel_ids.length : 0} 个渠道启用`
            : '未启用'}
          {Array.isArray(policy.model_patterns) ? `，匹配 ${policy.model_patterns.length} 条模型规则` : ''}
        </p>
      </Card>

      <Card title="流式保活">
        <BoolField form={form} k="general_setting.ping_interval_enabled" label="保活 Ping" desc="流式响应长时间无数据时定期发送 ping，防止连接被中间代理断开" />
        <Grid>
          <TextField form={form} k="general_setting.ping_interval_seconds" label="Ping 间隔" type="number" inputMode="numeric" suffix="秒" disabled={!pingOn} />
        </Grid>
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== models/gemini =============================== */

export function ModelsGemini() {
  const form = useOptionForm({
    id: 'models/gemini',
    keys: [
      'gemini.safety_settings',
      'gemini.version_settings',
      'gemini.supported_imagine_models',
      'gemini.thinking_adapter_enabled',
      'gemini.thinking_adapter_budget_tokens_percentage',
      'gemini.function_call_thought_signature_enabled',
      'gemini.remove_function_response_id_enabled',
    ],
    defaults: {
      'gemini.thinking_adapter_enabled': 'false',
      'gemini.thinking_adapter_budget_tokens_percentage': '0.6',
      'gemini.function_call_thought_signature_enabled': 'true',
      'gemini.remove_function_response_id_enabled': 'true',
    },
    validate: (x) =>
      collect([
        ['gemini.safety_settings', v.json(x['gemini.safety_settings'], 'object')],
        ['gemini.version_settings', v.json(x['gemini.version_settings'], 'object')],
        ['gemini.supported_imagine_models', stringArray(x['gemini.supported_imagine_models'])],
        ['gemini.thinking_adapter_budget_tokens_percentage', v.num(x['gemini.thinking_adapter_budget_tokens_percentage'], { min: 0.002, max: 1 })],
      ]),
  });
  const thinking = form.bool('gemini.thinking_adapter_enabled');

  return (
    <div className="kbq-s-page">
      <PageHeader title="Gemini" desc="Google Gemini 渠道专用设置。" />
      <Card title="安全与版本">
        <JsonField
          form={form}
          k="gemini.safety_settings"
          label="安全设置"
          rows={6}
          example={j2({ default: 'OFF', HARM_CATEGORY_CIVIC_INTEGRITY: 'BLOCK_NONE' })}
          hint="按类别覆盖安全阈值，default 为兜底值。后端会再次校验。"
        />
        <JsonField form={form} k="gemini.version_settings" label="API 版本覆盖" rows={5} example={j2({ default: 'v1beta', 'gemini-1.0-pro': 'v1' })} hint="按模型指定 API 版本，default 为兜底" />
        <JsonField form={form} k="gemini.supported_imagine_models" label="支持图像生成的模型" rows={4} example={j2(['gemini-2.0-flash-exp-image-generation'])} hint="字符串数组" />
      </Card>
      <Card title="思考适配">
        <BoolField form={form} k="gemini.thinking_adapter_enabled" label="思考后缀适配" desc="支持 -thinking、-thinking-<预算>、-nothinking 后缀" />
        <Grid>
          <TextField
            form={form}
            k="gemini.thinking_adapter_budget_tokens_percentage"
            label="预算 Token 比例"
            type="number"
            disabled={!thinking}
            hint="0.002–1；思考预算 = max_tokens × 该比例"
          />
        </Grid>
      </Card>
      <Card title="函数调用兼容">
        <BoolField form={form} k="gemini.function_call_thought_signature_enabled" label="补全 FunctionCall thoughtSignature" desc="为缺少签名的函数调用补齐 thoughtSignature，避免上游报错" />
        <BoolField form={form} k="gemini.remove_function_response_id_enabled" label="移除 functionResponse.id" desc="部分 Gemini 版本不接受该字段" />
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== models/claude =============================== */

export function ModelsClaude() {
  const form = useOptionForm({
    id: 'models/claude',
    keys: ['claude.model_headers_settings', 'claude.default_max_tokens', 'claude.thinking_adapter_enabled', 'claude.thinking_adapter_budget_tokens_percentage'],
    defaults: { 'claude.thinking_adapter_enabled': 'true', 'claude.thinking_adapter_budget_tokens_percentage': '0.8' },
    validate: (x) => {
      const mt = v.json(x['claude.default_max_tokens'], 'object');
      let mtShape: string | null = null;
      if (!mt && x['claude.default_max_tokens'].trim()) {
        const o = JSON.parse(x['claude.default_max_tokens']) as Record<string, unknown>;
        const bad = Object.entries(o).find(([, n]) => !(Number.isInteger(n) && (n as number) > 0));
        if (bad) mtShape = `「${bad[0]}」的值必须是正整数`;
      }
      const hd = v.json(x['claude.model_headers_settings'], 'object');
      return collect([
        ['claude.model_headers_settings', hd],
        ['claude.default_max_tokens', mt ?? mtShape],
        ['claude.thinking_adapter_budget_tokens_percentage', v.num(x['claude.thinking_adapter_budget_tokens_percentage'], { min: 0.1, max: 1 })],
      ]);
    },
  });
  const thinking = form.bool('claude.thinking_adapter_enabled');

  return (
    <div className="kbq-s-page">
      <PageHeader title="Claude" desc="Anthropic Claude 渠道专用设置。" />
      <Card title="请求头与默认值">
        <JsonField
          form={form}
          k="claude.model_headers_settings"
          label="请求头覆盖"
          rows={7}
          example={j2({ 'claude-sonnet-4-5': { 'anthropic-beta': ['context-1m-2025-08-07'] } })}
          hint="按模型追加请求头，值为字符串数组"
        />
        <JsonField
          form={form}
          k="claude.default_max_tokens"
          label="默认 max_tokens"
          rows={6}
          example={j2({ default: 8192, 'claude-3-haiku-20240307': 4096, 'claude-3-opus-20240229': 4096 })}
          hint="客户端未传 max_tokens 时使用；default 为兜底，值为正整数"
        />
      </Card>
      <Card title="思考适配">
        <BoolField form={form} k="claude.thinking_adapter_enabled" label="思考后缀适配" desc="支持 -thinking 后缀开启扩展思考" />
        <Grid>
          <TextField form={form} k="claude.thinking_adapter_budget_tokens_percentage" label="预算 Token 比例" type="number" disabled={!thinking} hint="0.1–1；budget_tokens = max_tokens × 该比例" />
        </Grid>
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== models/grok =============================== */

export function ModelsGrok() {
  const form = useOptionForm({
    id: 'models/grok',
    keys: ['grok.violation_deduction_enabled', 'grok.violation_deduction_amount'],
    defaults: { 'grok.violation_deduction_enabled': 'true', 'grok.violation_deduction_amount': '0.05' },
    validate: (x) => collect([['grok.violation_deduction_amount', v.num(x['grok.violation_deduction_amount'], { min: 0 })]]),
  });
  const on = form.bool('grok.violation_deduction_enabled');
  return (
    <div className="kbq-s-page">
      <PageHeader title="Grok" desc="xAI Grok 渠道专用设置。" />
      <Card title="违规扣费">
        <BoolField
          form={form}
          k="grok.violation_deduction_enabled"
          label="启用违规扣费"
          desc="开启后，上游判定为违规的请求会额外扣费（对应 xAI 官方的违规费规则）。"
        />
        <Grid>
          <TextField form={form} k="grok.violation_deduction_amount" label="基础扣费金额" type="number" suffix="USD" disabled={!on} hint="实际扣费 = 基础金额 × 用户分组倍率" />
        </Grid>
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== models/model-deployment =============================== */

export function ModelsDeployment() {
  const { secrets, mode } = useSettings();
  const form = useOptionForm({
    id: 'models/model-deployment',
    keys: ['model_deployment.ionet.enabled'],
    secretKeys: ['model_deployment.ionet.api_key'],
    defaults: { 'model_deployment.ionet.enabled': 'false' },
    validate: (x, d) =>
      collect([
        [
          'model_deployment.ionet.api_key',
          x['model_deployment.ionet.enabled'] === 'true' && secrets['model_deployment.ionet.api_key'] === 'empty' && !(d['model_deployment.ionet.api_key'] ?? '').trim()
            ? '启用前请填写 io.net API Key'
            : null,
        ],
      ]),
  });
  const on = form.bool('model_deployment.ionet.enabled');

  return (
    <div className="kbq-s-page">
      <PageHeader title="模型部署" desc="io.net 模型部署服务的接入配置。运行中的部署实例在「模型 → 部署」页管理。" />
      <Card title="io.net">
        <BoolField form={form} k="model_deployment.ionet.enabled" label="启用 io.net 部署" desc="在控制台中启用 io.net 模型部署功能" />
        {on ? (
          <>
            <SecretField form={form} k="model_deployment.ionet.api_key" label="io.net API Key" state={secrets['model_deployment.ionet.api_key']} />
            <Callout tone="info" title="获取 API Key">
              打开 io.net 控制台的 API Keys 页面，创建或选择 Project 为 io.cloud 的 Key，复制后粘贴到这里。{' '}
              <a href="https://ai.io.net/ai/api-keys" target="_blank" rel="noreferrer" className="kbq-s-link">
                前往 io.net API Keys
              </a>
            </Callout>
            <IoNetTest form={form} configured={secrets['model_deployment.ionet.api_key'] === 'configured'} demo={mode === 'demo'} />
          </>
        ) : null}
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/** 后端 TestIoNetConnection 的英文错误 → 中文；其他上游消息原样显示 */
function ioNetMessage(msg: string): string {
  if (/api_key is required/i.test(msg)) return '未填写 API Key，且后端没有已保存的 Key';
  if (/failed to validate api key/i.test(msg)) return 'io.net 未能验证该 API Key';
  if (/invalid request payload/i.test(msg)) return '请求体格式无效';
  return msg;
}

type TestState = { phase: 'idle' | 'loading' } | { phase: 'ok'; hardware: number; available: number; usedDraft: boolean } | { phase: 'fail'; message: string };

/**
 * 与原版 ionet-deployment-settings-section.tsx 一致：取输入框当前值（可在保存前测试），
 * 留空则由后端使用已保存的 Key。密钥只进入请求体，不回显。
 */
function IoNetTest({ form, configured, demo }: { form: OptionForm; configured: boolean; demo: boolean }) {
  const { adapter } = useSettings();
  const [st, setSt] = useState<TestState>({ phase: 'idle' });
  const draft = (form.secretDraft['model_deployment.ionet.api_key'] ?? '').trim();

  const run = async () => {
    setSt({ phase: 'loading' });
    try {
      const r = await adapter.testIoNetConnection(draft || undefined);
      setSt({ phase: 'ok', hardware: r.hardware_count, available: r.total_available, usedDraft: Boolean(draft) });
    } catch (e) {
      setSt({ phase: 'fail', message: ioNetMessage(e instanceof Error ? e.message : '连接失败') });
    }
  };

  return (
    <div>
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn" onClick={run} disabled={st.phase === 'loading' || form.saving}>
          {st.phase === 'loading' ? '测试中…' : '测试连接'}
        </button>
        <span className="kbq-s-field__hint">
          {draft ? '将使用刚输入（尚未保存）的 Key 测试。' : configured ? '将使用已保存的 Key 测试。' : '尚未配置 Key：请先在上方输入。'}
          {demo ? ' 演示模式不会连接 io.net。' : ''}
        </span>
      </div>
      <div aria-live="polite">
        {st.phase === 'ok' ? (
          <Callout tone="success" title="连接成功">
            io.net 返回 {st.hardware} 种硬件，可用 GPU 共 {st.available} 个。{st.usedDraft ? '当前 Key 尚未保存，请记得保存设置。' : ''}
          </Callout>
        ) : st.phase === 'fail' ? (
          <Callout tone="danger" title="连接失败">
            {st.message}
          </Callout>
        ) : null}
      </div>
    </div>
  );
}
