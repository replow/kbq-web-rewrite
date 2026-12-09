import { useId, useMemo, useState } from 'react';
import { Badge, Card, Field } from '../ui';

/**
 * 决策记录预览（原版 request-policies/decision-record.tsx 的展示形状 + policy-label.ts 文案）。
 * 原版的决策记录来自真实请求日志（PolicyEvent[]）；这里按当前草稿设置推演一次示例请求，
 * 只用于理解配置效果，标注「示例」，不代表任何真实请求，也不调用后端。
 */

export interface PolicyEvent {
  attempt: number;
  channel?: string;
  group?: string;
  rule?: string;
  status?: number;
  elapsed_ms: number;
  decision: { action: 'select' | 'retry' | 'failure' | 'stop' | 'success'; reason: string; source: string };
}

export const POLICY_LABEL: Record<string, string> = {
  upstream_failure: '上游请求失败',
  strict_session: '会话行为禁止切换渠道',
  attempt_budget_exhausted: '总尝试次数已用尽',
  status_not_retryable: '状态码不在重试规则内',
  system_retry_exclusion: '系统重试排除（2xx / 504 / 524 永不重试）',
  retry_status_matched: '状态码命中重试规则',
  session_rule_matched: '命中会话规则',
  channel_selected: '已选择渠道',
  request_completed: '请求完成',
  skip_retry_rule: '会话规则设置了失败不重试',
  global: '全局默认',
  session_rule: '会话规则',
  system: '系统约束',
  routing: '渠道选择',
  upstream: '上游响应',
};
const label = (x: string) => POLICY_LABEL[x] ?? x;

/** 与 parseStatusRules 的规范化输出一致：「401,429,500-599」 */
export function statusInRules(normalized: string, code: number): boolean {
  for (const part of normalized.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [a, b] = part.split('-').map(Number);
    if (Number.isFinite(a) && (b === undefined ? code === a : code >= a && code <= b)) return true;
  }
  return false;
}

export interface SimRule {
  name: string;
  session_mode?: string;
  skip_retry_on_failure: boolean;
}

export function simulateDecisions(p: {
  retryTimes: number;
  statusRules: string;
  affinityEnabled: boolean;
  globalMode: string;
  rule: SimRule | null;
  status: number;
  succeedOnAttempt: number;
}): PolicyEvent[] {
  const ev: PolicyEvent[] = [];
  const channels = ['渠道 A', '渠道 B', '渠道 C', '渠道 D'];
  const sessionMode = p.rule && p.rule.session_mode && p.rule.session_mode !== 'inherit' ? p.rule.session_mode : p.globalMode || 'prefer';
  const useRule = p.affinityEnabled && p.rule && sessionMode !== 'off';
  let t = 3;
  ev.push({
    attempt: 0,
    channel: channels[0],
    group: 'default',
    rule: useRule ? p.rule!.name : undefined,
    elapsed_ms: t,
    decision: useRule ? { action: 'select', reason: 'session_rule_matched', source: 'session_rule' } : { action: 'select', reason: 'channel_selected', source: 'routing' },
  });
  const maxAttempts = 1 + Math.max(0, p.retryTimes);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    t += 380 + attempt * 40;
    const ch = channels[Math.min(attempt - 1, channels.length - 1)];
    if (p.succeedOnAttempt === attempt || p.status < 300) {
      ev.push({ attempt, channel: ch, status: 200, elapsed_ms: t, decision: { action: 'success', reason: 'request_completed', source: 'upstream' } });
      return ev;
    }
    ev.push({ attempt, channel: ch, status: p.status, elapsed_ms: t, decision: { action: 'failure', reason: 'upstream_failure', source: 'upstream' } });
    let stop: PolicyEvent['decision'] | null = null;
    if (p.status === 504 || p.status === 524) stop = { action: 'stop', reason: 'system_retry_exclusion', source: 'system' };
    else if (!statusInRules(p.statusRules, p.status)) stop = { action: 'stop', reason: 'status_not_retryable', source: 'global' };
    else if (useRule && p.rule!.skip_retry_on_failure) stop = { action: 'stop', reason: 'skip_retry_rule', source: 'session_rule' };
    else if (useRule && sessionMode === 'strict') stop = { action: 'stop', reason: 'strict_session', source: 'session_rule' };
    else if (attempt >= maxAttempts) stop = { action: 'stop', reason: 'attempt_budget_exhausted', source: 'global' };
    if (stop) {
      ev.push({ attempt, rule: stop.source === 'session_rule' ? p.rule?.name : undefined, elapsed_ms: t + 1, decision: stop });
      return ev;
    }
    ev.push({ attempt, elapsed_ms: t + 1, decision: { action: 'retry', reason: 'retry_status_matched', source: 'global' } });
  }
  return ev;
}

export function DecisionRecord({ events }: { events: PolicyEvent[] }) {
  return (
    <ol className="kbq-s-timeline" aria-label="请求决策流程">
      {events.map((e, i) => (
        <li key={i} className={`kbq-s-timeline__item${e.decision.action === 'stop' ? ' is-stop' : e.decision.action === 'success' ? ' is-ok' : ''}`}>
          <span className="kbq-s-timeline__no" aria-hidden="true">
            {i + 1}
          </span>
          <p className="kbq-s-timeline__title">
            {label(e.decision.reason)}
            {e.channel ? ` · ${e.channel}` : ''}
            {e.status && e.decision.action === 'failure' ? ` · HTTP ${e.status}` : ''}
          </p>
          <p className="kbq-s-muted kbq-s-small">
            {e.attempt > 0 ? `第 ${e.attempt} 次尝试 · ` : ''}
            {e.elapsed_ms} ms{e.group ? ` · ${e.group}` : ''}
            {e.rule ? ` · ${e.rule}` : ''} · 来源：{label(e.decision.source)}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function DecisionPreview(props: { retryTimes: number; statusRules: string; affinityEnabled: boolean; globalMode: string; rules: SimRule[] }) {
  const ids = { status: useId(), rule: useId(), ok: useId() };
  const [status, setStatus] = useState('429');
  const [ruleName, setRuleName] = useState('');
  const [okOn, setOkOn] = useState('0');
  const code = Number(status);
  const valid = /^\d{3}$/.test(status) && code >= 100 && code <= 599;
  const rule = props.rules.find((r) => r.name === ruleName) ?? null;
  const events = useMemo(
    () => (valid ? simulateDecisions({ ...props, rule, status: code, succeedOnAttempt: Number(okOn) }) : []),
    [valid, props, rule, code, okOn],
  );
  return (
    <Card title="决策记录预览" desc="按当前草稿设置推演一次请求失败后的路由与重试决策。真实决策记录见使用日志详情。" aside={<Badge>示例</Badge>}>
      <div className="kbq-s-grid kbq-s-grid--3">
        <Field label="上游返回状态码" htmlFor={ids.status} error={valid ? undefined : '请输入 100–599 的状态码'}>
          <input id={ids.status} className="kbq-s-input kbq-s-mono" inputMode="numeric" value={status} onChange={(e) => setStatus(e.target.value.trim())} />
        </Field>
        <Field label="命中的会话规则" htmlFor={ids.rule}>
          <select id={ids.rule} className="kbq-s-select" value={ruleName} onChange={(e) => setRuleName(e.target.value)}>
            <option value="">不命中任何规则</option>
            {props.rules.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="第几次尝试成功" htmlFor={ids.ok}>
          <select id={ids.ok} className="kbq-s-select" value={okOn} onChange={(e) => setOkOn(e.target.value)}>
            <option value="0">一直失败</option>
            {Array.from({ length: Math.min(5, 1 + Math.max(0, props.retryTimes)) }, (_, i) => (
              <option key={i + 1} value={String(i + 1)}>
                第 {i + 1} 次
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div aria-live="polite">{valid ? <DecisionRecord events={events} /> : null}</div>
    </Card>
  );
}
