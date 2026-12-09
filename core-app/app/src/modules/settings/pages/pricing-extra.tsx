import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettings } from '../context';
import type { ModelPricingIssue, ModelPricingSnapshot, PricingValues } from '../types';
import { Badge, Callout, Card, Empty, Skeleton, TableWrap } from '../ui';
import { isBaseUnset } from './pricing-core';
import { ISSUE_REASON } from './pricing-editor';

const msg = (e: unknown, d: string) => (e instanceof Error && e.message ? e.message : d);

/** 定价快照 + 定价问题；快照是保存时版本检查的基线 */
export function usePricingSnapshot() {
  const { adapter } = useSettings();
  const [snapshot, setSnapshot] = useState<ModelPricingSnapshot | null>(null);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<ModelPricingIssue[]>([]);
  const [issuesError, setIssuesError] = useState('');

  const loadIssues = useCallback(async () => {
    setIssuesError('');
    try {
      setIssues(await adapter.getModelPricingIssues());
    } catch (e) {
      setIssuesError(msg(e, '加载定价问题失败'));
    }
  }, [adapter]);

  const load = useCallback(async (): Promise<ModelPricingSnapshot | null> => {
    setError('');
    try {
      const s = await adapter.getModelPricing();
      setSnapshot(s);
      void loadIssues();
      return s;
    } catch (e) {
      setError(msg(e, '加载定价快照失败'));
      return null;
    }
  }, [adapter, loadIssues]);

  return { snapshot, error, load, issues, issuesError };
}

/** 原版 ModelPricingIssueSummary：插件任务模型价格缺失 / 过期告警 */
export function PricingIssueAlert({ issues, error, onReview }: { issues: ModelPricingIssue[]; error: string; onReview: (model: string) => void }) {
  const byModel = useMemo(() => {
    const m = new Map<string, ModelPricingIssue[]>();
    for (const i of issues) m.set(i.model_name, [...(m.get(i.model_name) ?? []), i]);
    return m;
  }, [issues]);
  if (error) return <p className="kbq-s-muted kbq-s-small">无法读取定价问题：{error}</p>;
  if (!byModel.size) return null;
  return (
    <Callout tone="warning" title={`${byModel.size} 个模型需要更新价格`}>
      <p>这些模型的插件价格缺失或已过期，用户调用时可能无法正确计费。点击模型查看需要修改的内容。</p>
      <ul className="kbq-s-list">
        {[...byModel].map(([model, list]) => (
          <li key={model}>
            <button type="button" className="kbq-s-linkbtn kbq-s-mono" onClick={() => onReview(model)}>
              {model}
            </button>
            ：{list.map((i) => `${i.plugin_name} — ${ISSUE_REASON[i.reason]}`).join('；')}
          </li>
        ))}
      </ul>
    </Callout>
  );
}

/**
 * 「未定价模型」页签（原版 ModelRatioForm variant=unset）：
 * 候选 = 已启用渠道提供的模型（GET /api/channel/models_enabled），过滤出已保存定价中没有基础价格的模型。
 */
export function UnsetModels({ saved, draft, onEdit }: { saved: Map<string, PricingValues>; draft: Map<string, PricingValues>; onEdit: (model: string) => void }) {
  const { adapter, mode } = useSettings();
  const [models, setModels] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    setError('');
    setModels(null);
    try {
      setModels(await adapter.listEnabledModels());
    } catch (e) {
      setError(msg(e, '加载已启用模型失败'));
    }
  }, [adapter]);
  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => (models ?? []).filter((m) => isBaseUnset(saved.get(m))).sort(), [models, saved]);
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((m) => !needle || m.toLowerCase().includes(needle));

  return (
    <Card
      title="未定价模型"
      desc="已启用渠道中尚未设置基础价格（无按次价、无模型倍率、非表达式计费）的模型。未定价模型的请求会按系统默认处理或被拒绝。"
      aside={
        <button type="button" className="kbq-s-btn" onClick={() => void load()} disabled={models === null && !error}>
          刷新
        </button>
      }
    >
      {mode === 'demo' ? <p className="kbq-s-muted kbq-s-small">演示数据：已启用模型列表为本地样例。</p> : null}
      {error ? (
        <div className="kbq-s-errorbox" role="alert">
          <p>{error}</p>
          <button type="button" className="kbq-s-btn" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : models === null ? (
        <Skeleton rows={4} />
      ) : rows.length === 0 ? (
        <Empty title="没有未定价的模型" desc="所有已启用模型都已设置价格。" />
      ) : (
        <>
          <input className="kbq-s-input" type="search" aria-label="搜索未定价模型" placeholder="搜索模型名…" value={q} onChange={(e) => setQ(e.target.value)} />
          <TableWrap label="未定价模型">
            <table className="kbq-s-table">
              <thead>
                <tr>
                  <th scope="col">模型</th>
                  <th scope="col">草稿状态</th>
                  <th scope="col" className="kbq-s-table__act">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m}>
                    <th scope="row" className="kbq-s-mono">
                      {m}
                    </th>
                    <td>{isBaseUnset(draft.get(m)) ? <Badge>未定价</Badge> : <Badge tone="accent">草稿已设置（待保存）</Badge>}</td>
                    <td className="kbq-s-table__act">
                      <button type="button" className="kbq-s-btn kbq-s-btn--sm" onClick={() => onEdit(m)}>
                        设置价格
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="kbq-s-muted kbq-s-small">
            共 {rows.length} 个{shown.length !== rows.length ? `，显示 ${shown.length} 个` : ''}。设置后需点击页面底部「保存设置」。
          </p>
        </>
      )}
    </Card>
  );
}
