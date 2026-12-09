# CORE-API — Opus-Core 契约摘要（供 User / Admin / Settings 并行模块对齐）

源码：`core-app/app/src/`（镜像自 Core 私有 workspace，每批更新）。构建：esbuild（`app/scripts/build.mjs`），TypeScript strict，React 19，react-router 7（`import … from 'react-router'`）。**无路径别名**，模块内请用相对导入；集成时 Core 会把 `modules/<x>/` 复制到 `app/src/modules/<x>/`，因此从模块到核心的相对路径为：

```ts
import { api, call } from '../../lib/api'          // 从 app/src/modules/<x>/index.ts
import { DataTable, Dialog } from '../../components/ui'
```

## 1. CSS 变量（styles/tokens.css）
浅色 `:root,[data-theme=light]`，深色 `[data-theme=dark]`（`<html data-theme>`，index.html 内联脚本防闪）。

| 变量 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--bg` | #ffffff | #0b0c0e | 页面/卡片底 |
| `--bg-subtle` | #f7f8fa | #121316 | 侧栏、表头 |
| `--bg-muted` | #f0f2f5 | #17191c | 分段控件、骨架 |
| `--bg-hover` / `--bg-active` | #f2f3f5 / #e9ecf1 | #1b1d21 / #23262b | 悬停/选中 |
| `--border` / `--border-strong` | #e5e7eb / #d1d5db | #25282d / #353941 | 1px 边界 |
| `--text` / `--text-2` / `--text-3` | #111418 / #4b5563 / #6b7280 | #ececee / #b4b8bf / #8d929b | 正文/次要/弱化 |
| `--accent` `--accent-hover` `--accent-soft` `--accent-text` | #2659d9 … | #6f9bff … | 主操作、焦点、链接 |
| `--ok` `--warn` `--danger` `--info` (+`-soft`) | | | 状态 |
| `--code-bg` `--shadow-pop` `--scrim` | | | |
| 尺寸 | `--fs-xs 12` `--fs-sm 13` `--fs-md 14` `--fs-lg 16` `--fs-xl 20` `--fs-2xl 28`；`--sp-1..12`(4px 基)；`--r-sm 6` `--r-md 8` `--r-lg 12`；`--font-sans` `--font-mono` |

**契约别名（已提供）**：`--bg-page` `--bg-surface`→`--bg`，`--text-primary`→`--text`，`--text-secondary`→`--text-2`，`--text-muted`→`--text-3`，`--success`→`--ok`，`--warning`→`--warn`。

## 2. 关键类名（styles/base.css + layout.css）
- 按钮：`.btn` + `.btn-primary`（近黑实心）`.btn-accent` `.btn-danger` `.btn-ghost`；尺寸 `.btn-sm` `.btn-lg` `.btn-icon` `.btn-block`
- 表单：`.field`（含 `label` `.hint` `.err`）`.input` `.select` `.textarea` `.input-group` `.check` `.switch`(input+.track) `.form-grid` `.form-actions`；无效态 `aria-invalid="true"`
- 容器：`.card` `.card-head` `.card-body` `.card-foot` `.card-pad`；`.stat`(.k .v .d) `.grid-stats` `.grid-2`；`.stack` `.stack-sm` `.row` `.row-wrap` `.spacer`
- 状态：`.badge`(+`-ok -warn -danger -info -outline`) `.dot` `.alert`(+`-warn -danger -info`) `.state` `.skeleton` `.progress>span`
- 表格：`.table-wrap`（溢出时自动 `.scrollable` 提示）`table.tbl` `.toolbar` `.bulkbar` `.pager` `.mlist`（≤720px 卡片列表）
- 导航：`.tabs` + `a.tab.active` / `button.tab[aria-selected]`；`.seg`；`.chip[aria-pressed]`
- 页面：`.page-head`(h1 .desc .actions) `.subnav` `.settings-layout` `.settings-nav` `.kv-list`(dl) `.prose` `details.faq` `.bar-chart` `.hbar`
- 文本：`.muted` `.text-2` `.small` `.xs` `.mono` `.num` `.ellipsis` `.danger-text` `.ok-text` `.sr-only`

## 3. lib/
```ts
// lib/api.ts
type ApiResp<T> = { success: boolean; message?: string; data?: T }
type Method = 'GET'|'POST'|'PUT'|'DELETE'|'PATCH'
api<T>(method, path, payload?): Promise<ApiResp<T>>   // GET/DELETE: payload→query；其余→JSON body。demo 模式走 lib/demo，不发网络
call<T>(method, path, payload?): Promise<T>            // success:false → throw ApiError(message)
class ApiError extends Error { status: number }
setAccessToken(t|null); refreshSession(): Promise<data|null>   // 内存 Bearer；401 自动单次 refresh 重试

// lib/mode.ts
type Mode = 'demo'|'api'; getMode(); setMode(m)（清会话并回首页）; isDemo(); BUILD_TIME
// lib/session.ts（原 auth）
useSession(): { ready, user: User|null, status: Record<string,any> }; getSession(); bootstrap(); reloadUser()
applyLogin(data); logout(); safeRedirect(target, fallback='/dashboard/overview')  // 拒绝外站
interface User { id; username; display_name?; role; status; group?; email?; quota; used_quota; request_count?; aff_code?; setting? }
// lib/theme.ts
type ThemePref='light'|'dark'|'system'; useTheme(): { pref, resolved, setTheme }; setTheme(p)   // localStorage 'kbq.theme'
// lib/roles.ts
ROLE = { GUEST:0, USER:1, ADMIN:10, ROOT:100 }; roleLabel(r); isAdmin(r) (>=10); isRoot(r) (===100)
// lib/format.ts
QUOTA_PER_UNIT=500000; quotaToUSD(q); money(v,cur='$'); fmtQuota(q); compact(n); dt(ts秒|毫秒); relTime(ts); maskKey(k); now(); copyText(s): Promise<boolean>
```

## 4. hooks/index.ts
```ts
useApi<T>(path|null, params?, method='GET'): { data, loading, error, reload, setData }   // success:false 视为 error
useTitle(title)                    // document.title = `${title} · 空悲切 KBQ API`
useQueryState(): { get(k, def=''), set(patch, resetPage=true), sp }   // URL 同步筛选/分页（p, size）
useUnsavedGuard(dirty)             // beforeunload 提示
```

## 5. components/ui.tsx（全部具名导出）
```tsx
<Providers>                       // 已在 main.tsx 包裹；提供 toast + confirm
useToast(): (text, kind?: 'ok'|'err'|'warn') => void
useConfirm(): (o: { title; body?; confirmText?; danger?; typeToConfirm? }) => Promise<boolean>
<Dialog open onClose title footer? wide?>   // = Modal；焦点陷阱、Esc、焦点还原、移动端底部抽屉
<Drawer open onClose title? footer? side?: 'right'|'left'>
<DataTable label rows cols loading? error? onRetry? empty? selectable? selected?:Set onSelect? sort? onSort? rowKey? actions?:(row)=>ReactNode />
  interface Col<T> { key; title; render:(row)=>ReactNode; sortable?; className?; mobile?: boolean|'title' }
<Pager page size total onPage onSize? />
<Field label htmlFor? hint? error? required?>{input}</Field>      // = FormField
<Switch checked onChange label? disabled? id? />
<Seg value options:[{value,label}] onChange label />
<RowMenu items:[{label,onClick,danger?,disabled?}|'sep'] label? />
<CopyButton text label? small? iconOnly? />  <CodeBlock code lang? />
<Loading rows? />  <Empty title?>{children}</Empty>  <ErrorState message onRetry? />
<StatusBadge on onText? offText? />  <PageHead title desc? actions? />  <DemoNote>{…}</DemoNote>
// components/Icon.tsx
<Icon name="key|chart|list|…" size? />
```

## 6. 布局 / 路由（layouts/Layouts.tsx, routes/router.tsx）
- `ConsoleLayout`（= AppShell：侧栏 232px、≤1024px 抽屉、顶栏含 ThemeToggle/AccountMenu，与公开页共用同一头像菜单）、`PublicLayout`、`Brand`、`ThemeToggle`（ModePill 已按用户要求移除）。
- 守卫在 router 层完成：未登录 → `/sign-in?redirect=`；`/channels /users /redemption-codes /subscriptions /models/* /dashboard/users /oauth/plugin/:key/callback` 需 role≥10；`/system-info /task-plugins /request-processing /system-settings/**` 需 role===100；失败 → `/403`。**模块页面无需再做路由守卫**，可做页内展示级判断。
- 页面组件约定：默认导出或具名导出均可，无 props（用 `useParams()` 取 section）。模块 `index.ts` 导出 `routes: Record<string, React.ComponentType>`，键为原路由（如 `'/keys'`, `'/system-settings/billing/payment'`）。

## 7. 现状
Core 已自带全部用户侧页面的实现（Dashboard 4 区、Keys、UsageLogs 3 区、Audit、Wallet、Profile、Security；Playground/Chat 进行中），以及 admin/settings 的自有实现（进行中）。集成时将逐页比较，优先选用完成度高、契约一致、通过类型检查的版本；未选用的不会删除。
