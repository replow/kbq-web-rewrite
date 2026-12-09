import { useMemo, useState } from 'react';
import { useSettings } from '../context';
import { MarkdownPreview } from '../markdown';
import {
  Callout,
  Card,
  CopyField,
  FormActions,
  Grid,
  JsonField,
  PageHeader,
  Segmented,
  Switch,
  TextArea,
  TextField,
  ViewToggle,
} from '../ui';
import { collect, parseJson, useOptionForm, v } from '../useOptionForm';

/* =============================== site/system-info =============================== */

export function SiteSystemInfo() {
  const { adapter, toast } = useSettings();
  const form = useOptionForm({
    id: 'site/system-info',
    keys: [
      'SystemName',
      'Logo',
      'Footer',
      'About',
      'HomePageContent',
      'ServerAddress',
      'TaskPublicAddress',
      'general_setting.docs_link',
      'legal.user_agreement',
      'legal.privacy_policy',
    ],
    validate: (x) =>
      collect([
        ['SystemName', x.SystemName.trim() ? (x.SystemName.length > 64 ? '不超过 64 个字符' : null) : '系统名称不能为空'],
        ['Logo', x.Logo.trim() && !x.Logo.startsWith('/') ? v.url(x.Logo) : null],
        ['ServerAddress', v.url(x.ServerAddress.replace(/\/+$/, ''))],
        ['TaskPublicAddress', v.url(x.TaskPublicAddress, { allowEmpty: true })],
        ['general_setting.docs_link', v.url(x['general_setting.docs_link'], { allowEmpty: true })],
        [
          'HomePageContent',
          x.HomePageContent.trim().startsWith('{') || x.HomePageContent.trim().startsWith('[') ? v.json(x.HomePageContent) : null,
        ],
      ]),
    normalize: (x) => ({ ...x, ServerAddress: x.ServerAddress.trim().replace(/\/+$/, '') }),
  });
  const [aboutTab, setAboutTab] = useState<'edit' | 'preview'>('edit');
  const [legalTab, setLegalTab] = useState<'legal.user_agreement' | 'legal.privacy_policy'>('legal.user_agreement');
  const [testing, setTesting] = useState(false);

  const server = form.get('ServerAddress').replace(/\/+$/, '');
  const homeKind = useMemo(() => {
    const h = form.get('HomePageContent').trim();
    if (!h) return '留空：使用内置首页';
    if (/^https?:\/\//.test(h)) return '以 URL 开头：首页将以 iframe 嵌入该地址';
    if (h.startsWith('{') || h.startsWith('[')) return 'JSON：结构化首页内容';
    return 'Markdown / HTML：直接渲染';
  }, [form]);

  const testServer = async () => {
    const err = v.url(server);
    if (err) {
      toast(`服务器地址无效：${err}`, 'error');
      return;
    }
    if (adapter.mode === 'demo') {
      toast('演示模式不会访问外部地址；请在真实模式下测试连通性', 'warning');
      return;
    }
    setTesting(true);
    try {
      const r = await fetch(`${server}/api/status`, { credentials: 'omit' });
      toast(r.ok ? `连通：${server}/api/status 返回 HTTP ${r.status}` : `可达但返回 HTTP ${r.status}`, r.ok ? 'success' : 'warning');
    } catch {
      toast('无法从浏览器访问该地址（网络不可达或被 CORS 拦截）', 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="kbq-s-page">
      <PageHeader title="站点信息" desc="系统名称、Logo、对外地址、文档链接与法律文本。这些值通过 /api/status 下发到全站。" />

      <Card title="品牌">
        <Grid>
          <TextField form={form} k="SystemName" label="系统名称" hint="显示在浏览器标题、顶栏和邮件中" maxLength={64} />
          <TextField form={form} k="Logo" label="Logo 地址" hint="可填绝对 URL 或站内路径（如 /logo.png）" placeholder="/logo.png" />
        </Grid>
        {form.get('Logo') ? (
          <div className="kbq-s-logoprev">
            <span className="kbq-s-muted">预览</span>
            <img src={form.get('Logo')} alt="Logo 预览" width={32} height={32} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          </div>
        ) : null}
        <TextArea form={form} k="Footer" label="页脚" hint="支持 HTML；留空使用默认页脚。原样输出，请仅填写可信内容。" rows={3} mono />
      </Card>

      <Card title="对外地址" desc="用于生成 OAuth 回调、支付回调、邮件链接与任务结果地址">
        <Grid>
          <TextField form={form} k="ServerAddress" label="服务器地址" type="url" placeholder="https://api.example.com" hint="不要以 / 结尾" />
          <TextField form={form} k="TaskPublicAddress" label="任务结果公网地址" type="url" hint="异步任务产物对外访问前缀；留空同服务器地址" />
        </Grid>
        <div className="kbq-s-row">
          <button type="button" className="kbq-s-btn" onClick={() => void testServer()} disabled={testing}>
            {testing ? '测试中…' : '测试 /api/status 连通性'}
          </button>
        </div>
        {server ? <CopyField label="OpenAI 兼容 Base URL" value={`${server}/v1`} hint="可复制给用户在客户端中使用" /> : null}
        <TextField form={form} k="general_setting.docs_link" label="文档链接" type="url" wide hint="顶栏「文档」入口跳转地址；留空隐藏" />
      </Card>

      <Card
        title="关于页"
        aside={
          <Segmented
            label="关于页视图"
            value={aboutTab}
            onChange={(x) => setAboutTab(x as 'edit' | 'preview')}
            options={[
              { value: 'edit', label: '编辑' },
              { value: 'preview', label: '预览' },
            ]}
          />
        }
      >
        {aboutTab === 'edit' ? (
          <TextArea form={form} k="About" label="关于内容" hint="Markdown；也可填一个 https:// 地址以 iframe 嵌入" rows={8} mono />
        ) : (
          <div className="kbq-s-preview">
            <MarkdownPreview source={form.get('About')} />
          </div>
        )}
      </Card>

      <Card title="首页内容" desc={homeKind}>
        <TextArea form={form} k="HomePageContent" label="首页内容" rows={6} mono hint="Markdown、HTML、JSON 或单个 URL" />
      </Card>

      <Card
        title="法律文本"
        desc="填写正文即在注册页要求勾选同意；清空正文即关闭（后端无单独开关）"
        aside={
          <Segmented
            label="法律文本"
            value={legalTab}
            onChange={(x) => setLegalTab(x as typeof legalTab)}
            options={[
              { value: 'legal.user_agreement', label: '用户协议' },
              { value: 'legal.privacy_policy', label: '隐私政策' },
            ]}
          />
        }
      >
        <TextArea key={legalTab} form={form} k={legalTab} label={legalTab === 'legal.user_agreement' ? '用户协议' : '隐私政策'} rows={10} mono hint="Markdown 或 URL" />
      </Card>

      <FormActions form={form} />
    </div>
  );
}

/* =============================== site/notice =============================== */

export function SiteNotice() {
  const form = useOptionForm({
    id: 'site/notice',
    keys: ['Notice'],
    validate: (x) => collect([['Notice', x.Notice.length > 20000 ? '公告过长（上限 20000 字符）' : null]]),
  });
  const [view, setView] = useState<'split' | 'edit' | 'preview'>('split');
  const text = form.get('Notice');
  const hasHtml = /<[a-z][\s\S]*>/i.test(text);

  return (
    <div className="kbq-s-page">
      <PageHeader title="公告通知" desc="用户进入控制台时弹出的通知，同时由 GET /api/notice 公开下发。留空 = 不显示。">
        <Segmented
          label="视图"
          value={view}
          onChange={(x) => setView(x as typeof view)}
          options={[
            { value: 'split', label: '分栏' },
            { value: 'edit', label: '编辑' },
            { value: 'preview', label: '预览' },
          ]}
        />
      </PageHeader>
      {hasHtml ? (
        <Callout tone="warning" title="检测到 HTML">
          预览不会执行 HTML（以纯文本显示）。前台渲染是否允许 HTML 取决于主工程的公告组件。
        </Callout>
      ) : null}
      <Card>
        <div className={`kbq-s-split kbq-s-split--${view}`}>
          {view !== 'preview' ? (
            <TextArea form={form} k="Notice" label="公告内容（Markdown）" rows={14} mono placeholder="例如：**维护通知**：…" />
          ) : null}
          {view !== 'edit' ? (
            <div className="kbq-s-preview" aria-label="公告预览">
              <p className="kbq-s-preview__label">预览</p>
              <MarkdownPreview source={text} empty="（空：用户不会看到公告）" />
            </div>
          ) : null}
        </div>
        <p className="kbq-s-muted kbq-s-small">{text.length} / 20000 字符</p>
      </Card>
      <FormActions
        form={form}
        extra={
          <button type="button" className="kbq-s-btn" disabled={!text} onClick={() => form.set('Notice', '')}>
            清空公告
          </button>
        }
      />
    </div>
  );
}

/* =============================== site/header-navigation =============================== */

interface NavGate {
  enabled: boolean;
  requireAuth: boolean;
}
interface HeaderNav {
  home: boolean;
  console: boolean;
  pricing: NavGate;
  rankings: NavGate;
  docs: boolean;
  about: boolean;
}

const HEADER_DEFAULT: HeaderNav = {
  home: true,
  console: true,
  pricing: { enabled: true, requireAuth: false },
  rankings: { enabled: true, requireAuth: false },
  docs: true,
  about: true,
};

/** 原版语义：空值/解析失败 = 全开（fail-open）；旧版 pricing 可能是布尔 */
function parseHeaderNav(raw: string): HeaderNav {
  const p = parseJson<Record<string, unknown>>(raw, {});
  const gate = (x: unknown, d: NavGate): NavGate =>
    typeof x === 'boolean'
      ? { enabled: x, requireAuth: false }
      : x && typeof x === 'object'
        ? { enabled: (x as NavGate).enabled !== false, requireAuth: Boolean((x as NavGate).requireAuth) }
        : d;
  const b = (x: unknown) => (typeof x === 'boolean' ? x : true);
  return {
    home: b(p.home),
    console: b(p.console),
    pricing: gate(p.pricing, HEADER_DEFAULT.pricing),
    rankings: gate(p.rankings, HEADER_DEFAULT.rankings),
    docs: b(p.docs),
    about: b(p.about),
  };
}

export function SiteHeaderNavigation() {
  const form = useOptionForm({
    id: 'site/header-navigation',
    keys: ['HeaderNavModules'],
    defaults: { HeaderNavModules: JSON.stringify(HEADER_DEFAULT) },
    validate: (x) => collect([['HeaderNavModules', v.json(x.HeaderNavModules, 'object')]]),
    normalize: (x) => ({ ...x, HeaderNavModules: JSON.stringify(parseHeaderNav(x.HeaderNavModules)) }),
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const nav = parseHeaderNav(form.get('HeaderNavModules'));
  const jsonBroken = v.json(form.get('HeaderNavModules'), 'object') !== null;
  const write = (n: HeaderNav) => form.set('HeaderNavModules', JSON.stringify(n));

  const simple: { k: 'home' | 'console' | 'docs' | 'about'; label: string; desc: string }[] = [
    { k: 'home', label: '首页', desc: '顶栏「首页」入口' },
    { k: 'console', label: '控制台', desc: '顶栏「控制台」入口（登录后）' },
    { k: 'docs', label: '文档', desc: '需在站点信息中设置文档链接' },
    { k: 'about', label: '关于', desc: '/about 页面入口' },
  ];
  const gated: { k: 'pricing' | 'rankings'; label: string }[] = [
    { k: 'pricing', label: '模型定价 /pricing' },
    { k: 'rankings', label: '排行榜 /rankings' },
  ];

  return (
    <div className="kbq-s-page">
      <PageHeader title="顶栏导航" desc="控制公共顶栏的入口。定价与排行榜还会影响路由守卫：关闭后直接访问会被拒绝；要求登录时匿名访问跳转登录。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      {view === 'visual' ? (
        <>
          {jsonBroken ? (
            <Callout tone="danger" title="JSON 无法解析">
              可视化视图展示的是默认值。请切到 JSON 视图修复，或点击「重置」。
            </Callout>
          ) : null}
          <Card title="基础入口">
            {simple.map((s) => (
              <Switch key={s.k} label={s.label} desc={s.desc} checked={nav[s.k]} onChange={(b) => write({ ...nav, [s.k]: b })} />
            ))}
          </Card>
          <Card title="受控页面" desc="可单独设置「需要登录」">
            {gated.map((g) => (
              <div key={g.k} className="kbq-s-subrow">
                <Switch label={g.label} checked={nav[g.k].enabled} onChange={(b) => write({ ...nav, [g.k]: { ...nav[g.k], enabled: b } })} />
                <Switch
                  label="需要登录才能访问"
                  disabled={!nav[g.k].enabled}
                  checked={nav[g.k].requireAuth}
                  onChange={(b) => write({ ...nav, [g.k]: { ...nav[g.k], requireAuth: b } })}
                />
              </div>
            ))}
          </Card>
          <Card title="顶栏预览">
            <div className="kbq-s-navprev" aria-label="顶栏预览">
              {nav.home ? <span>首页</span> : null}
              {nav.pricing.enabled ? <span>定价{nav.pricing.requireAuth ? ' 🔒' : ''}</span> : null}
              {nav.rankings.enabled ? <span>排行{nav.rankings.requireAuth ? ' 🔒' : ''}</span> : null}
              {nav.docs ? <span>文档</span> : null}
              {nav.about ? <span>关于</span> : null}
              {nav.console ? <span className="kbq-s-navprev__cta">控制台</span> : null}
            </div>
          </Card>
        </>
      ) : (
        <Card>
          <JsonField form={form} k="HeaderNavModules" label="HeaderNavModules" rows={14} example={JSON.stringify(HEADER_DEFAULT, null, 2)} hint="未知键会在保存时被丢弃；缺失键视为开启" />
        </Card>
      )}
      <FormActions form={form} />
    </div>
  );
}

/* =============================== site/sidebar-modules =============================== */

type SidebarSection = { enabled: boolean } & Record<string, boolean>;
type SidebarCfg = Record<'chat' | 'console' | 'personal' | 'admin', SidebarSection>;

const SIDEBAR_SCHEMA: { k: keyof SidebarCfg; title: string; items: { k: string; label: string }[] }[] = [
  { k: 'chat', title: '对话', items: [{ k: 'playground', label: '操练场' }, { k: 'chat', label: '聊天' }] },
  {
    k: 'console',
    title: '控制台',
    items: [
      { k: 'detail', label: '数据看板' },
      { k: 'token', label: '令牌' },
      { k: 'log', label: '使用日志' },
      { k: 'audit', label: '审计日志' },
      { k: 'midjourney', label: '绘图日志' },
      { k: 'task', label: '任务日志' },
    ],
  },
  { k: 'personal', title: '个人', items: [{ k: 'topup', label: '钱包' }, { k: 'personal', label: '个人设置' }, { k: 'security', label: '安全' }] },
  {
    k: 'admin',
    title: '管理',
    items: [
      { k: 'channel', label: '渠道' },
      { k: 'models', label: '模型' },
      { k: 'user', label: '用户' },
      { k: 'redemption', label: '兑换码' },
      { k: 'subscription', label: '订阅' },
      { k: 'setting', label: '系统设置' },
    ],
  },
];

function parseSidebar(raw: string): SidebarCfg {
  const p = parseJson<Record<string, Record<string, unknown>>>(raw, {});
  const out = {} as SidebarCfg;
  for (const sec of SIDEBAR_SCHEMA) {
    const src = (p[sec.k] && typeof p[sec.k] === 'object' ? p[sec.k] : {}) as Record<string, unknown>;
    const s: SidebarSection = { enabled: src.enabled !== false };
    for (const it of sec.items) s[it.k] = src[it.k] !== false;
    out[sec.k] = s;
  }
  return out;
}

export function SiteSidebarModules() {
  const form = useOptionForm({
    id: 'site/sidebar-modules',
    keys: ['SidebarModulesAdmin'],
    defaults: { SidebarModulesAdmin: '' },
    validate: (x) => collect([['SidebarModulesAdmin', v.json(x.SidebarModulesAdmin, 'object')]]),
    normalize: (x) => ({ ...x, SidebarModulesAdmin: JSON.stringify(parseSidebar(x.SidebarModulesAdmin)) }),
  });
  const [view, setView] = useState<'visual' | 'json'>('visual');
  const cfg = parseSidebar(form.get('SidebarModulesAdmin'));
  const write = (c: SidebarCfg) => form.set('SidebarModulesAdmin', JSON.stringify(c));
  const settingOff = !cfg.admin.enabled || !cfg.admin.setting;

  return (
    <div className="kbq-s-page">
      <PageHeader title="侧栏模块" desc="全站默认的控制台侧栏入口。用户可在个人设置中进一步隐藏，但不能打开这里关闭的项。">
        <ViewToggle value={view} onChange={setView} />
      </PageHeader>
      <Callout tone="info">隐藏入口不等于禁止访问：路由权限仍由角色与后端控制（操练场关闭时路由也会拦截）。</Callout>
      {settingOff ? (
        <Callout tone="warning" title="将隐藏「系统设置」入口">
          保存后侧栏不再显示系统设置，你仍可通过直接访问 /system-settings 回到这里。
        </Callout>
      ) : null}
      {view === 'visual' ? (
        <div className="kbq-s-cards2">
          {SIDEBAR_SCHEMA.map((sec) => {
            const s = cfg[sec.k];
            return (
              <Card
                key={sec.k}
                title={sec.title}
                aside={
                  <Switch
                    label={<span className="kbq-s-sr">启用{sec.title}分组</span>}
                    checked={s.enabled}
                    onChange={(b) => write({ ...cfg, [sec.k]: { ...s, enabled: b } })}
                  />
                }
              >
                {sec.items.map((it) => (
                  <Switch
                    key={it.k}
                    label={it.label}
                    disabled={!s.enabled}
                    checked={s.enabled && s[it.k]}
                    onChange={(b) => write({ ...cfg, [sec.k]: { ...s, [it.k]: b } })}
                  />
                ))}
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <JsonField form={form} k="SidebarModulesAdmin" label="SidebarModulesAdmin" rows={18} hint="缺失的键视为开启（fail-open）" />
        </Card>
      )}
      <FormActions form={form} />
    </div>
  );
}
