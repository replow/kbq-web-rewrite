import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSession } from '../../../lib/session';
import { useSettings } from '../context';
import { MarkdownPreview } from '../markdown';
import { BoolField, Callout, Card, ConfirmDialog, Field, FormActions, Grid, PageHeader, Segmented, Skeleton, Switch, TextField } from '../ui';
import type { LogCleanupTask, PerformanceStats, ServerLogInfo, UpdateCheckResult } from '../types';
import { collect, useOptionForm, v } from '../useOptionForm';
import { isoToLocal } from './content';

export function formatBytes(n: number | undefined, d = 1): string {
  const b = Number(n) || 0;
  if (b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i === 0 ? 0 : d)} ${u[i]}`;
}
const errMsg = (e: unknown, fb = '请求失败') => (e instanceof Error ? e.message : fb);
const demoTag = (mode: string) => (mode === 'demo' ? '演示：' : '');

/* =============================== 历史日志清理（后台任务） =============================== */

const PRESETS: { label: string; hours: number }[] = [
  { label: '24 小时前', hours: 24 },
  { label: '7 天前', hours: 24 * 7 },
  { label: '30 天前', hours: 24 * 30 },
  { label: '90 天前', hours: 24 * 90 },
];
const hoursAgo = (h: number) => isoToLocal(new Date(Date.now() - h * 3600_000).toISOString());

function HistoryLogCleanup() {
  const { adapter, toast } = useSettings();
  const [when, setWhen] = useState(() => hoursAgo(24 * 30));
  const [confirm, setConfirm] = useState(false);
  const [starting, setStarting] = useState(false);
  const [task, setTask] = useState<LogCleanupTask | null>(null);
  const [pollErr, setPollErr] = useState('');
  const id = useId();
  const timer = useRef<number | null>(null);

  const ts = when ? Math.floor(new Date(when).getTime() / 1000) : NaN;
  const future = Number.isFinite(ts) && ts * 1000 > Date.now();
  const active = task?.status === 'pending' || task?.status === 'running';

  const poll = useCallback(
    (taskId: string) => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(async () => {
        try {
          const t = await adapter.getSystemTask(taskId);
          setTask(t);
          setPollErr('');
          if (t.status === 'succeeded') {
            const n = t.result?.deleted_count ?? 0;
            toast(`${demoTag(adapter.mode)}${n > 0 ? `已删除 ${n.toLocaleString()} 条日志` : '没有早于所选时间的日志'}`, 'success');
          } else if (t.status === 'failed') {
            toast(`日志清理失败：${t.error || '未知错误'}`, 'error');
          } else poll(taskId);
        } catch (e) {
          setPollErr(`无法获取任务进度：${errMsg(e)}`);
        }
      }, 1500);
    },
    [adapter, toast],
  );

  useEffect(() => {
    let alive = true;
    adapter
      .currentLogCleanupTask()
      .then((t) => {
        if (alive && t) {
          setTask(t);
          poll(t.task_id);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [adapter, poll]);

  const start = async () => {
    setStarting(true);
    try {
      const t = await adapter.cleanupLogs(ts);
      setTask(t);
      setConfirm(false);
      toast(`${demoTag(adapter.mode)}日志清理任务已开始`, 'info');
      poll(t.task_id);
    } catch (e) {
      toast(`无法开始清理：${errMsg(e)}`, 'error');
    } finally {
      setStarting(false);
    }
  };

  const st = task?.state;
  return (
    <Card title="清理历史日志" desc="删除所选时间之前的全部使用日志。以后台任务执行，可离开页面。" tone="danger">
      <Field label="删除此时间之前的日志" htmlFor={id} error={future ? '不能选择未来时间' : !when ? '请选择时间' : undefined}>
        <input id={id} className="kbq-s-input" type="datetime-local" value={when} max={hoursAgo(0)} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      <div className="kbq-s-row">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" className="kbq-s-btn kbq-s-btn--ghost" onClick={() => setWhen(hoursAgo(p.hours))}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn kbq-s-btn--danger" disabled={!when || future || !Number.isFinite(ts) || active || starting} onClick={() => setConfirm(true)}>
          {active ? '清理中…' : '清理日志'}
        </button>
      </div>
      <div aria-live="polite">
        {task ? (
          <div className="kbq-s-stack">
            <p className="kbq-s-small">
              任务 <code className="kbq-s-code">{task.task_id}</code>：
              {task.status === 'succeeded' ? '已完成' : task.status === 'failed' ? '失败' : task.status === 'pending' ? '排队中' : '进行中'}
              {st ? ` · ${st.processed.toLocaleString()} / ${st.total.toLocaleString()}（${st.progress}%）` : ''}
            </p>
            <div className="kbq-s-progress" role="progressbar" aria-label="日志清理进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={st?.progress ?? 0}>
              <span style={{ width: `${Math.min(100, Math.max(0, st?.progress ?? 0))}%` }} />
            </div>
            {task.status === 'failed' && task.error ? <Callout tone="danger">{task.error}</Callout> : null}
            {pollErr ? (
              <Callout tone="warning">
                {pollErr}{' '}
                <button type="button" className="kbq-s-linkbtn" onClick={() => poll(task.task_id)}>
                  重试
                </button>
              </Callout>
            ) : null}
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm}
        title="确认清理历史日志？"
        body={
          <p>
            将<strong>永久删除</strong> {when ? new Date(when).toLocaleString('zh-CN', { hour12: false }) : ''} 之前的全部使用日志，无法恢复。
            {adapter.mode === 'demo' ? '（演示模式：只修改本地模拟数据）' : ''}
          </p>
        }
        confirmLabel="永久删除"
        danger
        requireText="清理日志"
        busy={starting}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void start()}
      />
    </Card>
  );
}

/* =============================== 服务器日志文件 =============================== */

function ServerLogFiles() {
  const { adapter, toast } = useSettings();
  const [info, setInfo] = useState<ServerLogInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'by_count' | 'by_days'>('by_count');
  const [value, setValue] = useState('10');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = { mode: useId(), val: useId() };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setInfo(await adapter.getServerLogInfo());
    } catch (e) {
      setError(errMsg(e, '加载失败'));
    } finally {
      setLoading(false);
    }
  }, [adapter]);
  useEffect(() => {
    void load();
  }, [load]);

  const max = mode === 'by_count' ? 1000 : 3650;
  const n = Number(value);
  const valErr = !/^\d+$/.test(value) || n < 1 || n > max ? `请输入 1–${max} 的整数` : null;

  const run = async () => {
    setBusy(true);
    try {
      const r = await adapter.clearServerLogFiles(mode, n);
      toast(`${demoTag(adapter.mode)}已清理 ${r.deleted_count} 个日志文件，释放 ${formatBytes(r.freed_bytes)}`, 'success');
      setConfirm(false);
      void load();
    } catch (e) {
      toast(`清理失败：${errMsg(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="服务器日志文件"
      desc="进程写到磁盘的运行日志（非使用日志）。"
      aside={
        <button type="button" className="kbq-s-btn" onClick={() => void load()} disabled={loading}>
          刷新
        </button>
      }
    >
      {loading && !info ? (
        <Skeleton rows={3} />
      ) : error ? (
        <Callout tone="danger" title="无法读取日志目录">
          {error}
        </Callout>
      ) : info && !info.enabled ? (
        <Callout tone="info">服务器未启用文件日志（未设置日志目录），无需清理。</Callout>
      ) : info ? (
        <>
          {adapter.mode === 'demo' ? <p className="kbq-s-muted kbq-s-small">演示数据</p> : null}
          <dl className="kbq-s-kv">
            <dt>日志目录</dt>
            <dd>
              <code className="kbq-s-mono">{info.log_dir}</code>
            </dd>
            <dt>文件数</dt>
            <dd className="kbq-s-num">{info.file_count}</dd>
            <dt>总大小</dt>
            <dd className="kbq-s-num">{formatBytes(info.total_size)}</dd>
            <dt>时间范围</dt>
            <dd>{info.oldest_time && info.newest_time ? `${info.oldest_time.slice(0, 10)} ~ ${info.newest_time.slice(0, 10)}` : '—'}</dd>
          </dl>
          <Grid>
            <Field label="清理方式" htmlFor={ids.mode}>
              <select id={ids.mode} className="kbq-s-select" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="by_count">保留最近 N 个文件</option>
                <option value="by_days">保留最近 N 天</option>
              </select>
            </Field>
            <Field label={mode === 'by_count' ? '保留文件数' : '保留天数'} htmlFor={ids.val} error={valErr ?? undefined}>
              <input id={ids.val} className="kbq-s-input" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.trim())} aria-invalid={valErr ? true : undefined} />
            </Field>
          </Grid>
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn kbq-s-btn--danger" disabled={Boolean(valErr) || info.file_count === 0} onClick={() => setConfirm(true)}>
              清理日志文件
            </button>
          </div>
        </>
      ) : null}
      <ConfirmDialog
        open={confirm}
        title="确认清理日志文件？"
        body={<p>{mode === 'by_count' ? `只保留最近 ${n} 个日志文件，其余将被删除。` : `${n} 天之前的日志文件将被删除。`}删除后无法恢复。</p>}
        confirmLabel="确认清理"
        danger
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void run()}
      />
    </Card>
  );
}

/* =============================== operations/logs =============================== */

export function OpsLogs() {
  const form = useOptionForm({
    id: 'operations/logs',
    keys: ['LogConsumeEnabled', 'log_setting.user_export_enabled', 'log_setting.max_range_days', 'system_task_setting.retention_days'],
    defaults: { LogConsumeEnabled: 'true', 'log_setting.user_export_enabled': 'true', 'log_setting.max_range_days': '365', 'system_task_setting.retention_days': '30' },
    validate: (x) =>
      collect([
        ['log_setting.max_range_days', v.int(x['log_setting.max_range_days'], { min: 1 })],
        ['system_task_setting.retention_days', v.int(x['system_task_setting.retention_days'], { min: 1 })],
      ]),
  });
  return (
    <div className="kbq-s-page">
      <PageHeader title="日志维护" desc="使用日志的记录、查询范围与清理，以及服务器运行日志文件。" />
      {!form.bool('LogConsumeEnabled') ? <Callout tone="warning">关闭消费日志后，使用日志页与数据看板将缺少新数据。</Callout> : null}
      <Card title="日志记录与查询">
        <BoolField form={form} k="LogConsumeEnabled" label="记录额度消费" desc="每次请求写入一条使用日志" />
        <BoolField form={form} k="log_setting.user_export_enabled" label="允许用户导出日志" desc="用户可在使用日志页下载自己的日志；管理员始终可导出" />
        <Grid>
          <TextField form={form} k="log_setting.max_range_days" label="最长查询时间范围" type="number" suffix="天" hint="用户一次可查询的最大天数" />
          <TextField form={form} k="system_task_setting.retention_days" label="系统任务记录保留" type="number" suffix="天" hint="已结束的后台任务（如日志清理）记录保留天数" />
        </Grid>
      </Card>
      <FormActions form={form} />
      <HistoryLogCleanup />
      <ServerLogFiles />
    </div>
  );
}

/* =============================== operations/performance =============================== */

const PS = 'performance_setting.';

function PerfMonitor({ maxMb }: { maxMb: number }) {
  const { adapter, toast } = useSettings();
  const [stats, setStats] = useState<PerformanceStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<'clear' | 'reset' | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setStats(await adapter.diskCacheStats());
    } catch (e) {
      setError(errMsg(e, '加载失败'));
    } finally {
      setLoading(false);
    }
  }, [adapter]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (what: 'clear' | 'reset' | 'gc') => {
    setBusy(true);
    try {
      if (what === 'clear') await adapter.clearDiskCache();
      else if (what === 'reset') await adapter.resetPerfStats();
      else await adapter.forceGC();
      toast(`${demoTag(adapter.mode)}${what === 'clear' ? '已清理不活跃的磁盘缓存' : what === 'reset' ? '统计已重置' : '已执行 GC'}`, 'success');
      setAsk(null);
      void load();
    } catch (e) {
      toast(`${what === 'gc' ? '执行 GC' : what === 'clear' ? '清理' : '重置'}失败：${errMsg(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const c = stats?.cache_stats;
  const disk = stats?.disk_space_info;
  const mem = stats?.memory_stats;
  const lowSpace = disk && disk.free < maxMb * 1024 * 1024;

  return (
    <Card
      title="运行状态"
      aside={
        <button type="button" className="kbq-s-btn" onClick={() => void load()} disabled={loading}>
          {loading ? '刷新中…' : '刷新'}
        </button>
      }
    >
      {loading && !stats ? (
        <Skeleton rows={4} />
      ) : error ? (
        <Callout tone="danger" title="无法读取性能数据">
          {error}
        </Callout>
      ) : stats ? (
        <>
          {adapter.mode === 'demo' ? <p className="kbq-s-muted kbq-s-small">演示数据（本地模拟）</p> : null}
          {lowSpace ? (
            <Callout tone="warning">
              缓存目录可用空间（{formatBytes(disk.free)}）小于配置的最大缓存（{maxMb} MB），可能导致缓存写入失败。
            </Callout>
          ) : null}
          {stats.config?.is_running_in_container ? <p className="kbq-s-muted kbq-s-small">检测到运行在容器中：磁盘数据以容器内视角为准。</p> : null}
          <div className="kbq-s-cards2">
            <dl className="kbq-s-kv">
              <dt>请求体磁盘缓存</dt>
              <dd className="kbq-s-num">
                {formatBytes(c?.current_disk_usage_bytes)} / {formatBytes(c?.disk_cache_max_bytes)}
              </dd>
              <dt>活跃文件</dt>
              <dd className="kbq-s-num">{c?.active_disk_files ?? 0}</dd>
              <dt>磁盘命中</dt>
              <dd className="kbq-s-num">{(c?.disk_cache_hits ?? 0).toLocaleString()}</dd>
              <dt>内存缓存</dt>
              <dd className="kbq-s-num">
                {formatBytes(c?.current_memory_usage_bytes)} · {c?.active_memory_buffers ?? 0} 个
              </dd>
              <dt>内存命中</dt>
              <dd className="kbq-s-num">{(c?.memory_cache_hits ?? 0).toLocaleString()}</dd>
            </dl>
            <dl className="kbq-s-kv">
              <dt>缓存目录磁盘</dt>
              <dd className="kbq-s-num">{disk ? `已用 ${formatBytes(disk.used)} / 共 ${formatBytes(disk.total)}（${disk.used_percent.toFixed(0)}%）` : '—'}</dd>
              <dt>缓存目录</dt>
              <dd>
                <code className="kbq-s-mono">{stats.disk_cache_info?.path || '—'}</code>
              </dd>
              <dt>目录文件</dt>
              <dd className="kbq-s-num">
                {stats.disk_cache_info?.file_count ?? 0} 个 · {formatBytes(stats.disk_cache_info?.total_size)}
              </dd>
              <dt>Go 内存</dt>
              <dd className="kbq-s-num">{mem ? `已分配 ${formatBytes(mem.alloc)} · 系统 ${formatBytes(mem.sys)}` : '—'}</dd>
              <dt>GC / 协程</dt>
              <dd className="kbq-s-num">{mem ? `${mem.num_gc} 次 · ${mem.num_goroutine} 个` : '—'}</dd>
            </dl>
          </div>
          <div className="kbq-s-row">
            <button type="button" className="kbq-s-btn kbq-s-btn--danger" disabled={busy} onClick={() => setAsk('clear')}>
              清理不活跃缓存
            </button>
            <button type="button" className="kbq-s-btn" disabled={busy} onClick={() => setAsk('reset')}>
              重置统计
            </button>
            <button type="button" className="kbq-s-btn" disabled={busy} onClick={() => void act('gc')}>
              执行 GC
            </button>
          </div>
        </>
      ) : null}
      <ConfirmDialog
        open={ask !== null}
        title={ask === 'clear' ? '清理不活跃的磁盘缓存？' : '重置性能统计？'}
        body={<p>{ask === 'clear' ? '删除当前未被请求使用的缓存文件，正在处理的请求不受影响。' : '命中次数等计数将归零。'}</p>}
        confirmLabel="确认"
        danger={ask === 'clear'}
        busy={busy}
        onCancel={() => setAsk(null)}
        onConfirm={() => ask && void act(ask)}
      />
    </Card>
  );
}

export function OpsPerformance() {
  const form = useOptionForm({
    id: 'operations/performance',
    keys: [`${PS}disk_cache_enabled`, `${PS}disk_cache_threshold_mb`, `${PS}disk_cache_max_size_mb`, `${PS}disk_cache_path`, `${PS}monitor_enabled`, `${PS}monitor_cpu_threshold`, `${PS}monitor_memory_threshold`, `${PS}monitor_disk_threshold`],
    defaults: {
      [`${PS}disk_cache_enabled`]: 'false',
      [`${PS}disk_cache_threshold_mb`]: '10',
      [`${PS}disk_cache_max_size_mb`]: '1024',
      [`${PS}disk_cache_path`]: '',
      [`${PS}monitor_enabled`]: 'true',
      [`${PS}monitor_cpu_threshold`]: '90',
      [`${PS}monitor_memory_threshold`]: '90',
      [`${PS}monitor_disk_threshold`]: '95',
    },
    validate: (x) =>
      collect([
        [`${PS}disk_cache_threshold_mb`, v.int(x[`${PS}disk_cache_threshold_mb`], { min: 1 })],
        [`${PS}disk_cache_max_size_mb`, v.int(x[`${PS}disk_cache_max_size_mb`], { min: 100 })],
        [`${PS}monitor_cpu_threshold`, v.int(x[`${PS}monitor_cpu_threshold`], { min: 0, max: 100 })],
        [`${PS}monitor_memory_threshold`, v.int(x[`${PS}monitor_memory_threshold`], { min: 0, max: 100 })],
        [`${PS}monitor_disk_threshold`, v.int(x[`${PS}monitor_disk_threshold`], { min: 0, max: 100 })],
      ]),
    normalize: (x) => ({ ...x, [`${PS}disk_cache_path`]: x[`${PS}disk_cache_path`].trim() }),
  });
  const disk = form.bool(`${PS}disk_cache_enabled`);
  const mon = form.bool(`${PS}monitor_enabled`);
  return (
    <div className="kbq-s-page">
      <PageHeader title="性能与缓存" desc="大请求体落盘缓存（以磁盘换内存）与系统资源监控。" />
      <Card title="磁盘缓存">
        <BoolField form={form} k={`${PS}disk_cache_enabled`} label="启用磁盘缓存" desc="请求体超过阈值时写入磁盘，降低内存占用" />
        <Grid cols={3}>
          <TextField form={form} k={`${PS}disk_cache_threshold_mb`} label="触发阈值" type="number" suffix="MB" hint="≥ 1" disabled={!disk} />
          <TextField form={form} k={`${PS}disk_cache_max_size_mb`} label="最大缓存" type="number" suffix="MB" hint="≥ 100" disabled={!disk} />
          <TextField form={form} k={`${PS}disk_cache_path`} label="缓存目录" placeholder="留空使用系统临时目录" disabled={!disk} />
        </Grid>
      </Card>
      <Card title="系统资源监控" desc="超过阈值时拒绝新请求，保护服务不被拖垮。">
        <BoolField form={form} k={`${PS}monitor_enabled`} label="启用性能监控" />
        <Grid cols={3}>
          <TextField form={form} k={`${PS}monitor_cpu_threshold`} label="CPU 阈值" type="number" suffix="%" disabled={!mon} />
          <TextField form={form} k={`${PS}monitor_memory_threshold`} label="内存阈值" type="number" suffix="%" disabled={!mon} />
          <TextField form={form} k={`${PS}monitor_disk_threshold`} label="磁盘阈值" type="number" suffix="%" disabled={!mon} />
        </Grid>
      </Card>
      <FormActions form={form} />
      <PerfMonitor maxMb={Number(form.get(`${PS}disk_cache_max_size_mb`)) || 0} />
    </div>
  );
}

/* =============================== operations/update-checker =============================== */

/**
 * 更新检查偏好：原版 system-update/store.ts 也只存在浏览器（忽略的版本按用户 ID 记录），后端没有对应设置项。
 * KBQ 额外提供「版本通道」：全部（含预发布，与原版一致）/ 仅正式版。
 */
interface UpdatePrefs {
  channel: 'all' | 'stable';
  autoCheck: boolean;
  ignored: string[];
  lastCheckedAt: number;
}
const PREFS_KEY = 'kbq-update-prefs-v1';
function readPrefs(): UpdatePrefs {
  const d: UpdatePrefs = { channel: 'all', autoCheck: false, ignored: [], lastCheckedAt: 0 };
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<UpdatePrefs>;
    return {
      channel: p.channel === 'stable' ? 'stable' : 'all',
      autoCheck: p.autoCheck === true,
      ignored: Array.isArray(p.ignored) ? p.ignored.filter((x) => typeof x === 'string').slice(-50) : [],
      lastCheckedAt: typeof p.lastCheckedAt === 'number' ? p.lastCheckedAt : 0,
    };
  } catch {
    return d;
  }
}
function writePrefs(p: UpdatePrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* 存储不可用时只保留内存状态 */
  }
}

export function OpsUpdateChecker() {
  const { adapter } = useSettings();
  const { status } = useSession();
  const version = typeof status?.version === 'string' && status.version ? status.version : '';
  const start = Number(status?.start_time) || 0;
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [error, setError] = useState<{ demo: boolean; text: string } | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [prefs, setPrefsState] = useState<UpdatePrefs>(readPrefs);
  const setPrefs = (p: Partial<UpdatePrefs>) =>
    setPrefsState((cur) => {
      const n = { ...cur, ...p };
      writePrefs(n);
      return n;
    });

  const check = async () => {
    setChecking(true);
    setError(null);
    setResult(null);
    try {
      setResult(await adapter.checkUpdate(version, { includePrerelease: prefs.channel === 'all' }));
      setPrefs({ lastCheckedAt: Date.now() });
    } catch (e) {
      setError({ demo: adapter.mode === 'demo', text: errMsg(e, '检查失败') });
    } finally {
      setChecking(false);
    }
  };
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || !prefs.autoCheck || adapter.mode === 'demo') return;
    autoRan.current = true;
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.autoCheck, adapter.mode]);
  const ignored = result ? prefs.ignored.includes(result.latest) : false;

  return (
    <div className="kbq-s-page">
      <PageHeader title="系统维护" desc="当前运行版本与新版本检查。检查只读取发行列表，不会自动升级。" />
      <Card title="运行信息">
        <dl className="kbq-s-kv">
          <dt>当前版本</dt>
          <dd>
            <code className="kbq-s-mono">{version || '未知'}</code>
          </dd>
          <dt>启动时间</dt>
          <dd>{start ? new Date(start * 1000).toLocaleString('zh-CN', { hour12: false }) : '未知'}</dd>
          <dt>上次检查</dt>
          <dd>{prefs.lastCheckedAt ? new Date(prefs.lastCheckedAt).toLocaleString('zh-CN', { hour12: false }) : '尚未检查'}</dd>
        </dl>
      </Card>
      <Card title="更新检查设置" desc="这些偏好只保存在当前浏览器，不写入服务器（后端没有对应设置项）。">
        <Field label="版本通道" htmlFor="">
          <Segmented
            label="版本通道"
            value={prefs.channel}
            onChange={(x) => setPrefs({ channel: x === 'stable' ? 'stable' : 'all' })}
            options={[
              { value: 'all', label: '全部（含预发布）' },
              { value: 'stable', label: '仅正式版' },
            ]}
          />
        </Field>
        <Switch label="打开本页时自动检查" desc={adapter.mode === 'demo' ? '演示模式下不会自动访问外网' : '每次进入本页检查一次'} checked={prefs.autoCheck} onChange={(b) => setPrefs({ autoCheck: b })} />
        {prefs.ignored.length ? (
          <div className="kbq-s-row">
            <span className="kbq-s-small">已忽略：{prefs.ignored.join('、')}</span>
            <button type="button" className="kbq-s-linkbtn" onClick={() => setPrefs({ ignored: [] })}>
              全部恢复提醒
            </button>
          </div>
        ) : null}
      </Card>
      <Card title="检查更新" desc={adapter.mode === 'demo' ? '演示模式不访问外网，检查会被拦截并如实提示。' : '由浏览器直接读取上游发行列表（10 秒超时），失败会显示原因。'}>
        <div className="kbq-s-row">
          <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={checking} onClick={() => void check()}>
            {checking ? '检查中…' : '检查更新'}
          </button>
        </div>
        <div aria-live="polite">
          {error ? (
            <Callout tone={error.demo ? 'warning' : 'danger'} title={error.demo ? '演示模式：未检查' : '检查失败'}>
              {error.text}
              {error.demo ? null : ' 当前无法确认是否为最新版本。'}
            </Callout>
          ) : null}
          {result ? (
            result.has_update && !ignored ? (
              <Callout tone="info" title={`发现新版本 ${result.latest}${result.prerelease ? '（预发布）' : ''}`}>
                当前 {result.current}
                {result.published_at ? `，发布于 ${new Date(result.published_at).toLocaleDateString('zh-CN')}` : ''}。
                {result.changelog ? (
                  <>
                    {' '}
                    <button type="button" className="kbq-s-linkbtn" onClick={() => setShowLog((s) => !s)} aria-expanded={showLog}>
                      {showLog ? '收起更新说明' : '查看更新说明'}
                    </button>
                  </>
                ) : null}
                {result.release_url ? (
                  <>
                    {' '}
                    <a href={result.release_url} target="_blank" rel="noreferrer noopener">
                      打开发行页
                    </a>
                  </>
                ) : null}{' '}
                <button type="button" className="kbq-s-linkbtn" onClick={() => setPrefs({ ignored: [...prefs.ignored.filter((x) => x !== result.latest), result.latest] })}>
                  忽略此版本
                </button>
              </Callout>
            ) : result.has_update && ignored ? (
              <Callout tone="info" title={`已忽略版本 ${result.latest}`}>
                <button type="button" className="kbq-s-linkbtn" onClick={() => setPrefs({ ignored: prefs.ignored.filter((x) => x !== result.latest) })}>
                  恢复此版本的提醒
                </button>
              </Callout>
            ) : (
              <Callout tone="success" title="已是最新版本">
                当前 {result.current}，{prefs.channel === 'stable' ? '正式版通道' : '上游'}最新 {result.latest}。
              </Callout>
            )
          ) : null}
        </div>
        {result && showLog ? (
          <div className="kbq-s-preview">
            <MarkdownPreview source={result.changelog} />
          </div>
        ) : null}
      </Card>
      <Card title="应用升级">
        <p className="kbq-s-muted">
          后端没有提供在线升级接口（原版的更新操作也只是打开发行页），本页不会、也无法替你升级服务器。请按部署方式（Docker 镜像、二进制或面板）手动升级，升级后刷新本页确认版本号。
        </p>
      </Card>
    </div>
  );
}
