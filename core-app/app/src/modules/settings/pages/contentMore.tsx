import { useId, useMemo, useState } from 'react';
import { useSettings } from '../context';
import { Badge, BoolField, Callout, Card, ConfirmDialog, Empty, FormActions, JsonField, Modal, MoveBtns, PageHeader, TableWrap, ViewToggle, moveItem } from '../ui';
import { collect, parseJson, useOptionForm, v, type Errors } from '../useOptionForm';
import { DraftInput, DraftTextArea, ListSection, consoleUrl, parseList, u16, unsafe, validateList, type ListItem } from './content';

/* =============================== content/chat =============================== */
/*
 * 原版格式（rc.52 content/chat-settings-section.tsx）：
 *   Chats = [ { "客户端名": "URL 模板" }, ... ]   每项必须是只有一个键值对的对象
 * URL 模板占位符由前端 /chat2link 与 /chat/$id 替换。
 */

const CHAT_PLACEHOLDERS: { token: string; desc: string }[] = [
  { token: '{key}', desc: '用户令牌（sk-…）' },
  { token: '{address}', desc: '服务器地址（ServerAddress）' },
  { token: '{cherryConfig}', desc: 'Cherry Studio 导入配置' },
  { token: '{aionuiConfig}', desc: 'AionUI 导入配置' },
  { token: '{deepchatConfig}', desc: 'DeepChat 导入配置' },
  { token: '{aqbotConfig}', desc: 'AQBot 导入配置' },
];

interface ChatEntry {
  name: string;
  url: string;
}

/** 返回 null 表示格式合法 */
function chatsShapeError(raw: string): string | null {
  const base = v.json(raw || '[]', 'array');
  if (base) return base;
  const arr = JSON.parse(raw || '[]') as unknown[];
  const names = new Set<string>();
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) return `第 ${i + 1} 项必须是对象`;
    const entries = Object.entries(it as Record<string, unknown>);
    if (entries.length !== 1) return `第 ${i + 1} 项必须恰好包含一个「名称: URL」键值对`;
    const [name, url] = entries[0];
    if (!name.trim()) return `第 ${i + 1} 项名称为空`;
    if (typeof url !== 'string' || !url.trim()) return `「${name}」的 URL 为空`;
    if (names.has(name)) return `名称「${name}」重复`;
    names.add(name);
  }
  return null;
}

function parseChats(raw: string): ChatEntry[] {
  const arr = parseJson<unknown>(raw || '[]', []);
  if (!Array.isArray(arr)) return [];
  const out: ChatEntry[] = [];
  for (const it of arr) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
    const e = Object.entries(it as Record<string, unknown>);
    if (e.length !== 1) continue;
    out.push({ name: e[0][0], url: String(e[0][1]) });
  }
  return out;
}
const serializeChats = (list: ChatEntry[]) => JSON.stringify(list.map((c) => ({ [c.name]: c.url })), null, 2);

/** 预览用示例令牌：明显不是真实密钥，不会通过任何后端校验 */
export const SAMPLE_CHAT_KEY = 'sk-EXAMPLE-preview-only-0000';

const b64 = (s: string) => {
  try {
    return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  } catch {
    return '';
  }
};

/** 占位符替换规则与原版 features/chat/lib/chat-links.ts resolveChatUrl 一致（客户端 id 使用 kbq-api） */
export function resolveChatUrl(template: string, apiKey: string, server: string): string {
  const key = apiKey.trim() ? (apiKey.trim().startsWith('sk-') ? apiKey.trim() : `sk-${apiKey.trim()}`) : '';
  const cfg = (extra: Record<string, string>) => encodeURIComponent(b64(JSON.stringify({ ...extra, baseUrl: server, apiKey: key })));
  if (template.includes('{cherryConfig}')) return template.split('{cherryConfig}').join(cfg({ id: 'kbq-api' }));
  if (template.includes('{aionuiConfig}')) return template.split('{aionuiConfig}').join(cfg({ platform: 'kbq-api' }));
  if (template.includes('{deepchatConfig}')) return template.split('{deepchatConfig}').join(cfg({ id: 'kbq-api' }));
  if (template.includes('{aqbotConfig}'))
    return template.split('{aqbotConfig}').join([`name=${encodeURIComponent('KBQ API')}`, `baseurl=${encodeURIComponent(server)}`, `apikey=${encodeURIComponent(key)}`, 'type=openai'].join('&'));
  let url = template;
  if (server) url = url.split('{address}').join(encodeURIComponent(server));
  if (key) url = url.split('{key}').join(key);
  return url;
}

const linkType = (u: string) => (/^https?:\/\//i.test(u) ? '网页' : u.toLowerCase().startsWith('fluent') ? 'Fluent' : '客户端协议');
const needsKey = (u: string) => ['{key}', '{cherryConfig}', '{aionuiConfig}', '{deepchatConfig}', '{aqbotConfig}'].some((t) => u.includes(t));

function ChatPreview({ list }: { list: ChatEntry[] }) {
  const { options } = useSettings();
  const id = useId();
  const [pick, setPick] = useState(0);
  const server = (options.ServerAddress ?? '').trim().replace(/\/+$/, '') || (typeof window !== 'undefined' ? window.location.origin : '');
  const item = list[Math.min(pick, list.length - 1)];
  if (!item) return null;
  const url = resolveChatUrl(item.url, SAMPLE_CHAT_KEY, server);
  return (
    <Card title="链接预览" desc={`按占位符替换后的示例链接。令牌为示例值「${SAMPLE_CHAT_KEY}」，服务器地址取自站点信息；用户实际打开时使用其第一个启用的令牌。`}>
      <label htmlFor={id} className="kbq-s-field__label">
        预览哪个预设
      </label>
      <select id={id} className="kbq-s-select" value={Math.min(pick, list.length - 1)} onChange={(e) => setPick(Number(e.target.value))}>
        {list.map((c, i) => (
          <option key={c.name} value={i}>
            {i} · {c.name}
          </option>
        ))}
      </select>
      <p className="kbq-s-small">
        类型：<Badge>{linkType(item.url)}</Badge> {needsKey(item.url) ? <Badge tone="warn">需要用户令牌</Badge> : <Badge>不含令牌</Badge>}
      </p>
      <pre className="kbq-s-mono kbq-s-break kbq-s-preview" aria-label="替换后的链接">
        {url}
      </pre>
    </Card>
  );
}

export function ContentChat() {
  const form = useOptionForm({
    id: 'content/chat',
    keys: ['Chats'],
    defaults: { Chats: '[]' },
    validate: (x) => collect([['Chats', chatsShapeError(x.Chats)]]),
    normalize: (x) => ({ ...x, Chats: JSON.stringify(JSON.parse(x.Chats || '[]')) }),
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<{ index: number; name: string; url: string } | null>(null);
  const [draftErr, setDraftErr] = useState<Errors>({});
  const [del, setDel] = useState<number | null>(null);
  const searchId = useId();

  const raw = form.get('Chats');
  const shapeErr = chatsShapeError(raw);
  const list = useMemo(() => parseChats(raw), [raw]);
  const needle = q.trim().toLowerCase();
  const shown = list.map((c, i) => ({ ...c, i })).filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.url.toLowerCase().includes(needle));
  const write = (next: ChatEntry[]) => form.set('Chats', serializeChats(next));

  const commit = () => {
    if (!draft) return;
    const name = draft.name.trim();
    const e = collect([
      ['name', !name ? '名称不能为空' : list.some((c, i) => c.name === name && i !== draft.index) ? '名称已存在' : null],
      ['url', !draft.url.trim() ? 'URL 不能为空' : /^\s*javascript:/i.test(draft.url) ? '不允许 javascript: 链接' : null],
    ]);
    setDraftErr(e);
    if (Object.keys(e).length) return;
    const item = { name, url: draft.url.trim() };
    write(draft.index < 0 ? [...list, item] : list.map((c, i) => (i === draft.index ? item : c)));
    setDraft(null);
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="聊天预设" desc="令牌页「聊天」菜单中的客户端列表；/chat2link 与 /chat/{序号} 按此顺序取用。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Callout tone="info" title="URL 模板占位符">
        <ul className="kbq-s-taglist">
          {CHAT_PLACEHOLDERS.map((p) => (
            <li key={p.token}>
              <code className="kbq-s-code">{p.token}</code> {p.desc}
            </li>
          ))}
        </ul>
      </Callout>
      {view === 'visual' ? (
        <Card title="客户端列表">
          {shapeErr ? (
            <Callout tone="danger" title="当前 JSON 不合法">
              {shapeErr}。可视化视图只显示能解析的项，请切到 JSON 视图修复。
            </Callout>
          ) : null}
          <div className="kbq-s-row kbq-s-listbar">
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={() => { setDraft({ index: -1, name: '', url: '' }); setDraftErr({}); }}>
              添加聊天预设
            </button>
            <label htmlFor={searchId} className="kbq-s-sr">
              搜索聊天预设
            </label>
            <input id={searchId} className="kbq-s-input kbq-s-search" type="search" placeholder="搜索名称或 URL" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="kbq-s-muted kbq-s-small">{list.length} 项 · 修改后需保存</span>
          </div>
          {shown.length === 0 ? (
            <Empty title={list.length ? '没有匹配的聊天预设' : '还没有聊天预设'} desc={list.length ? undefined : '用户将看不到「聊天」快捷入口。'} />
          ) : (
            <TableWrap label="聊天预设列表">
              <table className="kbq-s-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">客户端名称</th>
                    <th scope="col">URL 模板</th>
                    <th scope="col" className="kbq-s-table__actions">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.name}>
                      <td className="kbq-s-num">{c.i}</td>
                      <td>
                        <strong>{c.name}</strong>
                      </td>
                      <td>
                        <code className="kbq-s-mono kbq-s-ellipsis" title={c.url}>
                          {c.url}
                        </code>
                      </td>
                      <td className="kbq-s-table__actions">
                        <MoveBtns index={c.i} length={list.length} label={c.name} onMove={(a, b) => write(moveItem(list, a, b))} />
                        <button type="button" className="kbq-s-linkbtn" onClick={() => { setDraft({ index: c.i, name: c.name, url: c.url }); setDraftErr({}); }}>
                          编辑
                        </button>
                        <button type="button" className="kbq-s-linkbtn kbq-s-danger-text" onClick={() => setDel(c.i)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      ) : (
        <Card>
          <JsonField
            form={form}
            k="Chats"
            label="聊天配置 JSON"
            rows={14}
            hint="数组；每项是只含一个键值对的对象：{ 客户端名: URL 模板 }"
            example={serializeChats([{ name: 'NextChat', url: 'https://app.nextchat.dev/#/?settings={"key":"{key}","url":"{address}"}' }])}
          />
        </Card>
      )}
      {list.length ? <ChatPreview list={list} /> : null}
      <FormActions form={form} />

      <Modal
        open={draft !== null}
        title={draft && draft.index >= 0 ? '编辑聊天预设' : '添加聊天预设'}
        onClose={() => setDraft(null)}
        footer={
          <>
            <button type="button" className="kbq-s-btn" onClick={() => setDraft(null)}>
              取消
            </button>
            <button type="button" className="kbq-s-btn kbq-s-btn--primary" onClick={commit}>
              {draft && draft.index >= 0 ? '更新' : '添加'}
            </button>
          </>
        }
      >
        {draft ? (
          <div className="kbq-s-stack">
            <DraftInput label="客户端名称" value={draft.name} onChange={(x) => setDraft({ ...draft, name: x })} error={draftErr.name} placeholder="例如：Cherry Studio" />
            <DraftTextArea label="URL 模板" value={draft.url} onChange={(x) => setDraft({ ...draft, url: x })} error={draftErr.url} rows={3} hint="可使用上方占位符；支持 https:// 与客户端自定义协议" />
          </div>
        ) : null}
      </Modal>
      <ConfirmDialog
        open={del !== null}
        title="删除聊天预设？"
        body={<p>「{del !== null ? list[del]?.name : ''}」将从列表移除，之后的 /chat/序号 会前移。保存前可重置撤销。</p>}
        confirmLabel="删除"
        danger
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (del !== null) write(list.filter((_, i) => i !== del));
          setDel(null);
        }}
      />
    </div>
  );
}

/* =============================== content/drawing =============================== */

export function ContentDrawing() {
  const form = useOptionForm({
    id: 'content/drawing',
    keys: ['DrawingEnabled', 'MjNotifyEnabled', 'MjAccountFilterEnabled', 'MjForwardUrlEnabled', 'MjModeClearEnabled', 'MjActionCheckSuccessEnabled'],
    defaults: { DrawingEnabled: 'false', MjNotifyEnabled: 'false', MjAccountFilterEnabled: 'false', MjForwardUrlEnabled: 'true', MjModeClearEnabled: 'false', MjActionCheckSuccessEnabled: 'true' },
  });
  const on = form.bool('DrawingEnabled');
  return (
    <div className="kbq-s-page">
      <PageHeader title="绘图" desc="Midjourney 类绘图接口的转发行为。" />
      <Card>
        <BoolField form={form} k="DrawingEnabled" label="启用绘图功能" desc="关闭后 /mj 相关接口与绘图日志入口不可用" />
      </Card>
      <Card title="转发选项" desc={on ? undefined : '需先启用绘图功能'}>
        <BoolField form={form} k="MjNotifyEnabled" label="允许上游回调" desc="允许请求中携带 notifyHook，任务状态变化时由上游回调" disabled={!on} />
        <BoolField form={form} k="MjAccountFilterEnabled" label="允许 accountFilter 参数" desc="允许用户指定上游账号筛选条件" disabled={!on} />
        <BoolField form={form} k="MjForwardUrlEnabled" label="回调地址改写为本站" desc="把上游返回的图片/回调地址替换为服务器地址" disabled={!on} />
        <BoolField form={form} k="MjModeClearEnabled" label="清除提示词中的模式参数" desc="移除 --fast / --relax / --turbo 等标记" disabled={!on} />
        <BoolField form={form} k="MjActionCheckSuccessEnabled" label="后续动作需原任务成功" desc="放大、变体等操作仅允许基于已成功的任务" disabled={!on} />
      </Card>
      <FormActions form={form} />
    </div>
  );
}

/* =============================== content/uptime-kuma =============================== */

interface UptimeGroup extends ListItem {
  categoryName: string;
  url: string;
  slug: string;
  description?: string;
}

const validateGroup = (d: UptimeGroup): Errors =>
  collect([
    ['categoryName', !d.categoryName?.trim() ? '分组名称不能为空' : u16(d.categoryName) > 50 ? '不超过 50 个字符' : unsafe(d.categoryName)],
    ['url', consoleUrl(d.url)],
    ['slug', !d.slug?.trim() ? '状态页 slug 不能为空' : u16(d.slug) > 100 ? '不超过 100 个字符' : /^[a-zA-Z0-9_-]+$/.test(d.slug) ? null : '只能包含字母、数字、- 和 _'],
    ['description', d.description && u16(d.description) > 200 ? '不超过 200 个字符' : d.description ? unsafe(d.description) : null],
  ]);

export function ContentUptimeKuma() {
  const KEY = 'console_setting.uptime_kuma_groups';
  const form = useOptionForm({
    id: 'content/uptime-kuma',
    keys: ['console_setting.uptime_kuma_enabled', KEY],
    defaults: { 'console_setting.uptime_kuma_enabled': 'true', [KEY]: '[]' },
    validate: (x) => collect([[KEY, validateList<UptimeGroup>(x[KEY], 20, validateGroup, '分组')]]),
    normalize: (x) => ({ ...x, [KEY]: JSON.stringify(parseList<UptimeGroup>(x[KEY])) }),
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  return (
    <div className="kbq-s-page">
      <PageHeader title="Uptime Kuma" desc="概览页的服务状态面板：每个分组对应一个 Uptime Kuma 状态页（URL + slug），后端通过 /api/uptime/status 代取。最多 20 组。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Card>
        <BoolField form={form} k="console_setting.uptime_kuma_enabled" label="在概览页显示服务状态面板" />
      </Card>
      <Card title="监控分组">
        {view === 'visual' ? (
          <ListSection<UptimeGroup>
            form={form}
            listKey={KEY}
            noun="分组"
            max={20}
            label={(r) => r.categoryName || r.slug}
            blank={() => ({ categoryName: '', url: '', slug: '', description: '' })}
            validateItem={validateGroup}
            emptyDesc="未配置任何状态页，概览页将显示空态。"
            columns={[
              { title: '分组名称', render: (r) => <strong>{r.categoryName}</strong> },
              { title: 'Uptime Kuma 地址', render: (r) => <code className="kbq-s-mono kbq-s-ellipsis">{r.url}</code> },
              { title: '状态页 slug', render: (r) => <code className="kbq-s-mono">{r.slug}</code> },
              { title: '说明', render: (r) => <span className="kbq-s-muted">{r.description || '—'}</span> },
            ]}
            editor={(d, set, e) => (
              <div className="kbq-s-stack">
                <DraftInput label="分组名称" value={d.categoryName} onChange={(x) => set({ categoryName: x })} error={e.categoryName} placeholder="例如：核心接口、OpenAI、Claude" maxLength={50} />
                <DraftInput label="Uptime Kuma 地址" type="url" mono value={d.url} onChange={(x) => set({ url: x })} error={e.url} placeholder="https://status.example.com" hint="Uptime Kuma 实例根地址，不含 /status/…" />
                <DraftInput label="状态页 slug" mono value={d.slug} onChange={(x) => set({ slug: x })} error={e.slug} placeholder="core-api" hint="状态页地址 /status/<slug> 中的 slug" />
                {d.url && d.slug && !e.url && !e.slug ? <p className="kbq-s-muted kbq-s-small">对应状态页：{`${d.url.replace(/\/+$/, '')}/status/${d.slug}`}</p> : null}
                <DraftInput label="说明（可选）" value={d.description ?? ''} onChange={(x) => set({ description: x })} error={e.description} maxLength={200} />
              </div>
            )}
          />
        ) : (
          <JsonField form={form} k={KEY} label="分组 JSON" rows={12} hint="数组；每项 {id, categoryName, url, slug, description}" />
        )}
      </Card>
      <FormActions form={form} />
    </div>
  );
}
