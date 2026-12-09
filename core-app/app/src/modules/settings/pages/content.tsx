import { useId, useMemo, useState, type ReactNode } from 'react';
import { MarkdownPreview } from '../markdown';
import {
  Badge,
  BoolField,
  Callout,
  Card,
  ConfirmDialog,
  Empty,
  Field,
  FormActions,
  Grid,
  JsonField,
  Modal,
  MoveBtns,
  PageHeader,
  SelectField,
  TableWrap,
  TextField,
  ViewToggle,
  moveItem,
} from '../ui';
import { collect, parseJson, useOptionForm, v, type Errors, type OptionForm } from '../useOptionForm';

/* ===================================================================
 *  通用：存为 JSON 数组的列表编辑（公告 / API 地址 / FAQ / Uptime Kuma）
 *  - 对应原版 content/*-section.tsx：本地增删改，点「保存设置」后整体写入一个 option 键
 *  - 后端校验见 rc.52 setting/console_setting/validation.go（条数与字符上限）
 * =================================================================== */

export interface ListItem {
  id: number;
}

export interface ListColumn<T> {
  title: string;
  render: (row: T) => ReactNode;
  className?: string;
}

/** UTF-16 长度（与后端 exceedsMaxCharacters 一致） */
export const u16 = (s: string) => s.length;

export function parseList<T extends ListItem>(raw: string): T[] {
  const p = parseJson<unknown>(raw || '[]', []);
  if (!Array.isArray(p)) return [];
  return p
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x))
    .map((x, i) => ({ ...x, id: typeof x.id === 'number' && x.id > 0 ? x.id : i + 1 }) as unknown as T);
}

/** 校验整张列表：JSON 形状 + 条数 + 逐项规则（返回第一处错误） */
export function validateList<T extends ListItem>(raw: string, max: number, item: (d: T) => Errors, noun: string): string | null {
  const shape = v.json(raw || '[]', 'array');
  if (shape) return shape;
  const list = parseList<T>(raw);
  if (list.length > max) return `最多 ${max} 条${noun}（当前 ${list.length} 条）`;
  for (let i = 0; i < list.length; i++) {
    const e = item(list[i]);
    const first = Object.values(e)[0];
    if (first) return `第 ${i + 1} 条${noun}：${first}`;
  }
  return null;
}

interface ListSectionProps<T extends ListItem> {
  form: OptionForm;
  listKey: string;
  noun: string;
  max: number;
  columns: ListColumn<T>[];
  blank: () => Omit<T, 'id'>;
  validateItem: (d: T) => Errors;
  editor: (draft: T, set: (patch: Partial<T>) => void, errors: Errors) => ReactNode;
  label: (row: T) => string;
  toolbar?: ReactNode;
  emptyDesc?: ReactNode;
  /** 展示前过滤（搜索） */
  filter?: (row: T) => boolean;
}

export function ListSection<T extends ListItem>({
  form,
  listKey,
  noun,
  max,
  columns,
  blank,
  validateItem,
  editor,
  label,
  toolbar,
  emptyDesc,
  filter,
}: ListSectionProps<T>) {
  const items = useMemo(() => parseList<T>(form.get(listKey)), [form, listKey]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [draft, setDraft] = useState<T | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [draftErr, setDraftErr] = useState<Errors>({});
  const [del, setDel] = useState<T | 'batch' | null>(null);
  const allId = useId();

  const write = (next: T[]) => form.set(listKey, JSON.stringify(next));
  const shown = filter ? items.filter(filter) : items;
  const listError = form.errors[listKey];

  const openNew = () => {
    if (items.length >= max) return;
    setDraft({ ...(blank() as object), id: Math.max(0, ...items.map((x) => x.id)) + 1 } as T);
    setIsNew(true);
    setDraftErr({});
  };
  const openEdit = (row: T) => {
    setDraft({ ...row });
    setIsNew(false);
    setDraftErr({});
  };
  const commitDraft = () => {
    if (!draft) return;
    const e = validateItem(draft);
    setDraftErr(e);
    if (Object.keys(e).length) return;
    write(isNew ? [...items, draft] : items.map((x) => (x.id === draft.id ? draft : x)));
    setDraft(null);
  };
  const doDelete = () => {
    if (del === 'batch') {
      write(items.filter((x) => !selected.has(x.id)));
      setSelected(new Set());
    } else if (del) {
      write(items.filter((x) => x.id !== del.id));
      setSelected((s) => {
        const n = new Set(s);
        n.delete(del.id);
        return n;
      });
    }
    setDel(null);
  };
  const toggle = (id: number, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const allOn = shown.length > 0 && shown.every((x) => selected.has(x.id));

  return (
    <>
      <div className="kbq-s-row kbq-s-listbar">
        <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={openNew} disabled={items.length >= max}>
          添加{noun}
        </button>
        <button type="button" className="kbq-s-btn kbq-s-btn--danger" disabled={selected.size === 0} onClick={() => setDel('batch')}>
          删除所选（{selected.size}）
        </button>
        {toolbar}
        <span className="kbq-s-muted kbq-s-small">
          {items.length} / {max} 条 · 修改后需点「保存设置」才会生效
        </span>
      </div>
      {listError ? <Callout tone="danger" title="列表未通过校验">{listError}</Callout> : null}
      {shown.length === 0 ? (
        <Empty title={items.length ? `没有匹配的${noun}` : `还没有${noun}`} desc={items.length ? undefined : emptyDesc ?? `点击「添加${noun}」创建第一条。`} />
      ) : (
        <TableWrap label={`${noun}列表`}>
          <table className="kbq-s-table">
            <thead>
              <tr>
                <th scope="col" className="kbq-s-table__check">
                  <input id={allId} type="checkbox" checked={allOn} aria-label="全选" onChange={(e) => setSelected(e.target.checked ? new Set(shown.map((x) => x.id)) : new Set())} />
                </th>
                {columns.map((c) => (
                  <th key={c.title} scope="col">
                    {c.title}
                  </th>
                ))}
                <th scope="col" className="kbq-s-table__actions">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const idx = items.findIndex((x) => x.id === row.id);
                return (
                  <tr key={row.id}>
                    <td className="kbq-s-table__check">
                      <input type="checkbox" checked={selected.has(row.id)} aria-label={`选择 ${label(row)}`} onChange={(e) => toggle(row.id, e.target.checked)} />
                    </td>
                    {columns.map((c) => (
                      <td key={c.title} className={c.className}>
                        {c.render(row)}
                      </td>
                    ))}
                    <td className="kbq-s-table__actions">
                      <MoveBtns index={idx} length={items.length} label={label(row)} onMove={(a, b) => write(moveItem(items, a, b))} />
                      <button type="button" className="kbq-s-linkbtn" onClick={() => openEdit(row)} aria-label={`编辑 ${label(row)}`}>
                        编辑
                      </button>
                      <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" onClick={() => setDel(row)} aria-label={`删除 ${label(row)}`}>
                        删除
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      <Modal
        open={draft !== null}
        title={`${isNew ? '添加' : '编辑'}${noun}`}
        onClose={() => setDraft(null)}
        footer={
          <>
            <button type="button" className="kbq-s-btn" onClick={() => setDraft(null)}>
              取消
            </button>
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={commitDraft}>
              {isNew ? '添加' : '更新'}
            </button>
          </>
        }
      >
        {draft ? editor(draft, (p) => setDraft((d) => (d ? ({ ...d, ...p } as T) : d)), draftErr) : null}
      </Modal>

      <ConfirmDialog
        open={del !== null}
        title={del === 'batch' ? `删除 ${selected.size} 条${noun}？` : `删除这条${noun}？`}
        body={
          <p>
            {del === 'batch' ? `将从列表中移除所选的 ${selected.size} 条。` : del ? `「${label(del)}」将从列表中移除。` : ''}
            点「保存设置」前可用「重置」撤销。
          </p>
        }
        confirmLabel="删除"
        danger
        onCancel={() => setDel(null)}
        onConfirm={doDelete}
      />
    </>
  );
}

/* ----------------------------- 小型受控输入（列表弹窗内使用） ----------------------------- */

export function DraftInput({
  label,
  value,
  onChange,
  error,
  hint,
  placeholder,
  type = 'text',
  maxLength,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: ReactNode;
  placeholder?: string;
  type?: 'text' | 'url' | 'datetime-local';
  maxLength?: number;
  mono?: boolean;
}) {
  const id = useId();
  return (
    <Field label={label} error={error} hint={hint} htmlFor={id} wide>
      <input
        id={id}
        className={`kbq-s-input${mono ? ' kbq-s-mono' : ''}`}
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function DraftTextArea({
  label,
  value,
  onChange,
  error,
  hint,
  rows = 4,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: ReactNode;
  rows?: number;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <Field label={label} error={error} hint={hint} htmlFor={id} wide>
      <textarea
        id={id}
        className="kbq-s-textarea"
        rows={rows}
        value={value}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function DraftSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} wide>
      <select id={id} className="kbq-s-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** 后端 validation.go 使用的 URL 规则（http/https + 主机名或 IPv4） */
const URL_RE =
  /^https?:\/\/(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?|(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?))(?::[0-9]{1,5})?(?:\/.*)?$/;
export function consoleUrl(s: string, max = 500): string | null {
  if (!s.trim()) return '必填';
  if (u16(s) > max) return `不超过 ${max} 个字符`;
  return URL_RE.test(s.trim()) ? null : '需为 http:// 或 https:// 开头的有效地址';
}
/** 后端 checkDangerousContent 会拒绝脚本类内容，这里提前提示 */
export function unsafe(s: string): string | null {
  return /<\s*script|javascript:|on\w+\s*=/i.test(s) ? '包含不允许的内容（脚本或事件属性）' : null;
}

/** 面板开关 + 编辑模式切换（四个列表页共用的页头工具） */
function useListView() {
  return useState<'visual' | 'json'>('visual');
}

/* =============================== content/dashboard =============================== */

export function ContentDashboard() {
  const form = useOptionForm({
    id: 'content/dashboard',
    keys: ['DataExportEnabled', 'DataExportInterval', 'DataExportDefaultTime'],
    defaults: { DataExportEnabled: 'false', DataExportInterval: '5', DataExportDefaultTime: 'hour' },
    validate: (x) =>
      collect([
        ['DataExportInterval', v.int(x.DataExportInterval, { min: 1, max: 1440 })],
        ['DataExportDefaultTime', ['hour', 'day', 'week'].includes(x.DataExportDefaultTime) ? null : '只能是 小时 / 天 / 周'],
      ]),
  });
  const on = form.bool('DataExportEnabled');
  const panel = useOptionForm({
    id: 'content/dashboard-panels',
    keys: ['console_setting.announcements_enabled', 'console_setting.api_info_enabled', 'console_setting.faq_enabled', 'console_setting.uptime_kuma_enabled'],
    defaults: {
      'console_setting.announcements_enabled': 'true',
      'console_setting.api_info_enabled': 'true',
      'console_setting.faq_enabled': 'true',
      'console_setting.uptime_kuma_enabled': 'true',
    },
  });

  return (
    <div className="kbq-s-page">
      <PageHeader title="控制台面板" desc="数据看板的统计采集，以及概览页（/dashboard/overview）各面板的显示开关。" />
      <Card title="数据看板" desc="开启后后台定时把使用数据汇总到看板表，供「数据看板」页查询。">
        <BoolField form={form} k="DataExportEnabled" label="启用数据看板" desc="关闭后看板不再更新，历史数据保留" />
        <Grid>
          <TextField form={form} k="DataExportInterval" label="汇总间隔" type="number" suffix="分钟" hint="1–1440；过小会增加数据库压力" disabled={!on} />
          <SelectField
            form={form}
            k="DataExportDefaultTime"
            label="默认时间粒度"
            hint="仅影响看板默认展示粒度；数据仍按小时聚合"
            options={[
              { value: 'hour', label: '小时' },
              { value: 'day', label: '天' },
              { value: 'week', label: '周' },
            ]}
          />
        </Grid>
      </Card>
      <FormActions form={form} saveLabel="保存看板设置" />

      <Card title="概览页面板" desc="与各内容页顶部的「启用」开关是同一组设置。">
        <BoolField form={panel} k="console_setting.announcements_enabled" label="系统公告" desc="内容 → 系统公告" />
        <BoolField form={panel} k="console_setting.api_info_enabled" label="API 地址" desc="内容 → API 地址" />
        <BoolField form={panel} k="console_setting.faq_enabled" label="常见问题" desc="内容 → 常见问题" />
        <BoolField form={panel} k="console_setting.uptime_kuma_enabled" label="服务状态（Uptime Kuma）" desc="内容 → Uptime Kuma" />
      </Card>
      <FormActions form={panel} saveLabel="保存面板开关" />
    </div>
  );
}

/* =============================== content/announcements =============================== */

interface Announcement extends ListItem {
  content: string;
  publishDate: string;
  type: 'default' | 'ongoing' | 'success' | 'warning' | 'error';
  extra?: string;
}

const ANN_TYPES = [
  { value: 'default', label: '默认' },
  { value: 'ongoing', label: '进行中' },
  { value: 'success', label: '成功' },
  { value: 'warning', label: '警告' },
  { value: 'error', label: '错误' },
];
const annTone = (t: string) => (t === 'success' ? 'ok' : t === 'warning' ? 'warn' : t === 'error' ? 'danger' : t === 'ongoing' ? 'accent' : undefined);

/** ISO(RFC3339) ⇄ <input type="datetime-local"> */
const pad = (n: number) => String(n).padStart(2, '0');
export function isoToLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function localToIso(local: string): string {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '（无效日期）' : d.toLocaleString('zh-CN', { hour12: false });
};
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const validateAnn = (d: Announcement): Errors =>
  collect([
    ['content', !d.content?.trim() ? '内容不能为空' : u16(d.content) > 500 ? '不超过 500 个字符' : unsafe(d.content)],
    ['publishDate', !d.publishDate ? '请选择发布时间' : RFC3339.test(d.publishDate) ? null : '发布时间格式无效'],
    ['type', ANN_TYPES.some((t) => t.value === d.type) ? null : '类型无效'],
    ['extra', d.extra && u16(d.extra) > 100 ? '不超过 100 个字符' : null],
  ]);

export function ContentAnnouncements() {
  const KEY = 'console_setting.announcements';
  const form = useOptionForm({
    id: 'content/announcements',
    keys: ['console_setting.announcements_enabled', KEY],
    defaults: { 'console_setting.announcements_enabled': 'true', [KEY]: '[]' },
    validate: (x) => collect([[KEY, validateList<Announcement>(x[KEY], 100, validateAnn, '公告')]]),
    normalize: (x) => ({ ...x, [KEY]: JSON.stringify(parseList<Announcement>(x[KEY])) }),
  });
  const [view, setView] = useListView();
  const sortByDate = () => {
    const list = parseList<Announcement>(form.get(KEY));
    form.set(KEY, JSON.stringify([...list].sort((a, b) => new Date(b.publishDate).getTime() - new Date(a.publishDate).getTime())));
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="系统公告" desc="显示在概览页的公告时间线（最多 100 条，内容支持 Markdown）。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Card>
        <BoolField form={form} k="console_setting.announcements_enabled" label="在概览页显示公告面板" />
      </Card>
      <Card title="公告列表">
        {view === 'visual' ? (
          <ListSection<Announcement>
            form={form}
            listKey={KEY}
            noun="公告"
            max={100}
            label={(r) => r.content.slice(0, 20) || `#${r.id}`}
            blank={() => ({ content: '', publishDate: new Date().toISOString(), type: 'default', extra: '' })}
            validateItem={validateAnn}
            toolbar={
              <button type="button" className="kbq-s-btn" onClick={sortByDate}>
                按发布时间倒序整理
              </button>
            }
            columns={[
              { title: '内容', render: (r) => <span className="kbq-s-ellipsis">{r.content}</span> },
              { title: '发布时间', render: (r) => <span className="kbq-s-nowrap">{fmtDate(r.publishDate)}</span> },
              { title: '类型', render: (r) => <Badge tone={annTone(r.type)}>{ANN_TYPES.find((t) => t.value === r.type)?.label ?? r.type}</Badge> },
              { title: '附加说明', render: (r) => <span className="kbq-s-muted">{r.extra || '—'}</span> },
            ]}
            editor={(d, set, e) => (
              <div className="kbq-s-stack">
                <DraftTextArea label="内容（Markdown）" value={d.content} onChange={(x) => set({ content: x })} error={e.content} hint={`${u16(d.content)} / 500`} rows={5} />
                <div className="kbq-s-preview">
                  <p className="kbq-s-preview__label">预览</p>
                  <MarkdownPreview source={d.content} />
                </div>
                <Grid>
                  <DraftInput label="发布时间" type="datetime-local" value={isoToLocal(d.publishDate)} onChange={(x) => set({ publishDate: localToIso(x) })} error={e.publishDate} />
                  <DraftSelect label="类型" value={d.type} onChange={(x) => set({ type: x as Announcement['type'] })} options={ANN_TYPES} />
                </Grid>
                <DraftInput label="附加说明" value={d.extra ?? ''} onChange={(x) => set({ extra: x })} error={e.extra} hint="可选，显示在公告下方的小字，不超过 100 字" />
              </div>
            )}
          />
        ) : (
          <JsonField form={form} k={KEY} label="公告 JSON" rows={14} hint="数组；每项 {id, content, publishDate(RFC3339), type, extra}" />
        )}
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== content/api-info =============================== */

interface ApiInfo extends ListItem {
  url: string;
  route: string;
  description: string;
  color: string;
}

/** 后端 validColors（console_setting/validation.go） */
const API_COLORS: { value: string; label: string }[] = [
  ['blue', '蓝'],
  ['green', '绿'],
  ['cyan', '青'],
  ['purple', '紫'],
  ['pink', '粉'],
  ['red', '红'],
  ['orange', '橙'],
  ['amber', '琥珀'],
  ['yellow', '黄'],
  ['lime', '青柠'],
  ['light-green', '浅绿'],
  ['teal', '蓝绿'],
  ['light-blue', '浅蓝'],
  ['indigo', '靛'],
  ['violet', '紫罗兰'],
  ['grey', '灰'],
  ['slate', '石板灰'],
].map(([value, label]) => ({ value, label: `${label}（${value}）` }));

const validateApi = (d: ApiInfo): Errors =>
  collect([
    ['url', consoleUrl(d.url)],
    ['route', !d.route?.trim() ? '线路名称不能为空' : u16(d.route) > 100 ? '不超过 100 个字符' : unsafe(d.route)],
    ['description', !d.description?.trim() ? '说明不能为空' : u16(d.description) > 200 ? '不超过 200 个字符' : unsafe(d.description)],
    ['color', API_COLORS.some((c) => c.value === d.color) ? null : '请选择颜色'],
  ]);

export function ContentApiInfo() {
  const KEY = 'console_setting.api_info';
  const form = useOptionForm({
    id: 'content/api-info',
    keys: ['console_setting.api_info_enabled', KEY],
    defaults: { 'console_setting.api_info_enabled': 'true', [KEY]: '[]' },
    validate: (x) => collect([[KEY, validateList<ApiInfo>(x[KEY], 50, validateApi, 'API 地址')]]),
    normalize: (x) => ({ ...x, [KEY]: JSON.stringify(parseList<ApiInfo>(x[KEY])) }),
  });
  const [view, setView] = useListView();
  return (
    <div className="kbq-s-page">
      <PageHeader title="API 地址" desc="概览页展示给用户的接入地址与线路（可一键复制，最多 50 条）。排序即展示顺序。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Card>
        <BoolField form={form} k="console_setting.api_info_enabled" label="在概览页显示 API 地址面板" />
      </Card>
      <Card title="线路列表">
        {view === 'visual' ? (
          <ListSection<ApiInfo>
            form={form}
            listKey={KEY}
            noun="API 地址"
            max={50}
            label={(r) => r.route || r.url}
            blank={() => ({ url: '', route: '', description: '', color: 'blue' })}
            validateItem={validateApi}
            emptyDesc="还没有接入地址。点击「添加API 地址」创建，例如主线路、备用线路。"
            columns={[
              { title: '地址', render: (r) => <code className="kbq-s-mono kbq-s-ellipsis">{r.url}</code> },
              { title: '线路', render: (r) => r.route },
              { title: '说明', render: (r) => <span className="kbq-s-ellipsis">{r.description}</span> },
              { title: '颜色', render: (r) => <Badge>{r.color}</Badge> },
            ]}
            editor={(d, set, e) => (
              <div className="kbq-s-stack">
                <DraftInput label="API 地址" type="url" mono value={d.url} onChange={(x) => set({ url: x })} error={e.url} placeholder="https://api.example.com" />
                <DraftInput label="线路名称" value={d.route} onChange={(x) => set({ route: x })} error={e.route} placeholder="例如：CN2 GIA" maxLength={100} />
                <DraftInput label="说明" value={d.description} onChange={(x) => set({ description: x })} error={e.description} placeholder="例如：国内直连，低延迟" maxLength={200} />
                <DraftSelect label="标记颜色" value={d.color} onChange={(x) => set({ color: x })} options={API_COLORS} />
              </div>
            )}
          />
        ) : (
          <JsonField form={form} k={KEY} label="API 地址 JSON" rows={12} hint="数组；每项 {id, url, route, description, color}" />
        )}
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== content/faq =============================== */

interface Faq extends ListItem {
  question: string;
  answer: string;
}

const validateFaq = (d: Faq): Errors =>
  collect([
    ['question', !d.question?.trim() ? '问题不能为空' : u16(d.question) > 200 ? '不超过 200 个字符' : unsafe(d.question)],
    ['answer', !d.answer?.trim() ? '回答不能为空' : u16(d.answer) > 1000 ? '不超过 1000 个字符' : unsafe(d.answer)],
  ]);

export function ContentFaq() {
  const KEY = 'console_setting.faq';
  const form = useOptionForm({
    id: 'content/faq',
    keys: ['console_setting.faq_enabled', KEY],
    defaults: { 'console_setting.faq_enabled': 'true', [KEY]: '[]' },
    validate: (x) => collect([[KEY, validateList<Faq>(x[KEY], 100, validateFaq, '问答')]]),
    normalize: (x) => ({ ...x, [KEY]: JSON.stringify(parseList<Faq>(x[KEY])) }),
  });
  const [view, setView] = useListView();
  const [q, setQ] = useState('');
  const searchId = useId();
  const needle = q.trim().toLowerCase();
  return (
    <div className="kbq-s-page">
      <PageHeader title="常见问题" desc="概览页的 FAQ 折叠列表（最多 100 条；回答支持 Markdown）。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Card>
        <BoolField form={form} k="console_setting.faq_enabled" label="在概览页显示常见问题面板" />
      </Card>
      <Card title="问答列表">
        {view === 'visual' ? (
          <ListSection<Faq>
            form={form}
            listKey={KEY}
            noun="问答"
            max={100}
            label={(r) => r.question || `#${r.id}`}
            blank={() => ({ question: '', answer: '' })}
            validateItem={validateFaq}
            filter={needle ? (r) => r.question.toLowerCase().includes(needle) || r.answer.toLowerCase().includes(needle) : undefined}
            toolbar={
              <>
                <label htmlFor={searchId} className="kbq-s-sr">
                  搜索问答
                </label>
                <input id={searchId} className="kbq-s-input kbq-s-search" type="search" placeholder="搜索问题或回答" value={q} onChange={(e) => setQ(e.target.value)} />
              </>
            }
            columns={[
              { title: '问题', render: (r) => <strong className="kbq-s-ellipsis">{r.question}</strong> },
              { title: '回答', render: (r) => <span className="kbq-s-muted kbq-s-ellipsis">{r.answer}</span> },
            ]}
            editor={(d, set, e) => (
              <div className="kbq-s-stack">
                <DraftInput label="问题" value={d.question} onChange={(x) => set({ question: x })} error={e.question} hint={`${u16(d.question)} / 200`} placeholder="例如：如何重置额度？" />
                <DraftTextArea label="回答（Markdown）" value={d.answer} onChange={(x) => set({ answer: x })} error={e.answer} hint={`${u16(d.answer)} / 1000`} rows={6} />
                <div className="kbq-s-preview">
                  <p className="kbq-s-preview__label">预览</p>
                  <MarkdownPreview source={d.answer} />
                </div>
              </div>
            )}
          />
        ) : (
          <JsonField form={form} k={KEY} label="FAQ JSON" rows={12} hint="数组；每项 {id, question, answer}" />
        )}
      </Card>
      <FormActions form={form} />
    </div>
  );
}
