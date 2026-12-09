# 设计 Token（DESIGN-TOKENS）

来源文件（本文只整理，不改动源码）：
- `core-app/app/src/styles/tokens.css`：变量定义
- `core-app/app/src/styles/base.css`：基础元素与通用组件类
- `core-app/app/src/styles/layout.css`：页面外壳与页面级布局

主题切换：`:root` 即浅色；`[data-theme="light"]` / `[data-theme="dark"]` 显式切换，并设置 `color-scheme`。页面代码只允许使用变量，不写字面色值。

## 1. 颜色

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--bg` | `#ffffff` | `#0b0c0e` | 页面底、卡片、输入框、弹窗 |
| `--bg-subtle` | `#f7f8fa` | `#121316` | 侧栏、表头、行 hover、`.alert` 默认底 |
| `--bg-muted` | `#f0f2f5` | `#17191c` | 禁用输入、徽标默认底、进度轨道、`.seg` 底 |
| `--bg-hover` | `#f2f3f5` | `#1b1d21` | 按钮/导航/菜单 hover |
| `--bg-active` | `#e9ecf1` | `#23262b` | 导航激活项、用户消息气泡、头像底 |
| `--border` | `#e5e7eb` | `#25282d` | 默认 1px 分隔线 |
| `--border-strong` | `#d1d5db` | `#353941` | 按钮、输入框、chip 描边，开关关闭态轨道 |
| `--text` | `#111418` | `#ececee` | 正文、标题；`.btn-primary` 底色 |
| `--text-2` | `#4b5563` | `#b4b8bf` | 次级文字、导航默认色 |
| `--text-3` | `#6b7280` | `#8d929b` | 说明、表头、占位类弱化文字 |
| `--accent` | `#2659d9` | `#6f9bff` | 链接、焦点环、开关开启、进度、`.btn-accent` |
| `--accent-hover` | `#1e4bbd` | `#8cb0ff` | `.btn-accent:hover` |
| `--accent-soft` | `#eef3fe` | `#16213a` | 选中行、批量操作条、焦点光圈、文字选区 |
| `--accent-text` | `#ffffff` | `#0b0c0e` | 位于 `--accent` 上的文字 |
| `--ok` / `--ok-soft` | `#157347` / `#e9f6ef` | `#4cc38a` / `#10241a` | 成功 |
| `--warn` / `--warn-soft` | `#9a5b00` / `#fdf4e3` | `#e2a33d` / `#2a1f0d` | 警告、演示模式标记 |
| `--danger` / `--danger-soft` | `#c4302b` / `#fdecec` | `#ff6b63` / `#2e1414` | 错误、危险操作 |
| `--info` / `--info-soft` | `#2659d9` / `#eef3fe` | `#6f9bff` / `#16213a` | 信息提示（与 accent 同值） |
| `--code-bg` | `#f6f7f9` | `#131417` | 代码块底 |
| `--shadow-pop` | `0 8px 28px rgba(17,20,24,.12), 0 1px 3px rgba(17,20,24,.06)` | `0 10px 32px rgba(0,0,0,.55), 0 0 0 1px var(--border)` | 只用于浮层（弹窗、抽屉、菜单、toast） |
| `--scrim` | `rgba(17,20,24,.36)` | `rgba(0,0,0,.6)` | 弹窗遮罩 |

**兼容别名**（`spec/PARALLEL-CONTRACT.md` §2 的命名，在 `:root, [data-theme]` 上映射）：

| 别名 | 指向 |
| --- | --- |
| `--bg-page` / `--bg-surface` | `--bg` |
| `--text-primary` / `--text-secondary` / `--text-muted` | `--text` / `--text-2` / `--text-3` |
| `--success` / `--warning` | `--ok` / `--warn` |

## 2. 字体与字号

| Token | 值 |
| --- | --- |
| `--font-sans` | `-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", Roboto, sans-serif` |
| `--font-mono` | `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` |
| `--lh` | `1.6`（body）；`.prose` 1.75；标题 1.3；代码 1.6 |

| Token | 值 | 主要用途 |
| --- | --- | --- |
| `--fs-xs` | 12px | 表头、徽标、提示、错误文字 |
| `--fs-sm` | 13px | 表格正文、表单 label、面包屑、toast |
| `--fs-md` | 14px | 正文默认（body）、按钮、导航 |
| `--fs-lg` | 16px | 卡片/弹窗标题、`.btn-lg`、hero 副标题；触控设备上输入框（防 iOS 缩放） |
| `--fs-xl` | 20px | 页面 h1（`.page-head h1`）、统计数值 |
| `--fs-2xl` | 28px | 登录卡标题、`.prose h1` |
| `--fs-3xl` | 40px | 预留 |
| （字面量） | `clamp(28px, 6vw, 44px)` | 首页 hero h1 |
| （字面量） | 64px | 错误页状态码 |

数字列统一 `font-variant-numeric: tabular-nums`（`.num`、`.stat .v`、`.model-card .prices b`）。

## 3. 间距、圆角、尺寸、时长

| 间距 | 值 | | 圆角 | 值 |
| --- | --- | --- | --- | --- |
| `--sp-1` | 4px | | `--r-sm` | 6px（小按钮、导航项、菜单项） |
| `--sp-2` | 8px | | `--r-md` | 8px（按钮、输入、alert、代码块、菜单） |
| `--sp-3` | 12px | | `--r-lg` | 12px（卡片、统计、弹窗、模型卡） |
| `--sp-4` | 16px | | 胶囊 999px | `.badge`、`.chip`、`.mode-pill`、开关、进度 |
| `--sp-5` | 20px | | 50% | 头像、步骤序号 |
| `--sp-6` | 24px | | | |
| `--sp-8` | 32px | | | |
| `--sp-10` | 40px | | | |
| `--sp-12` | 48px | | | |

| 尺寸 Token | 值 |
| --- | --- |
| `--sidebar-w` | 232px |
| `--header-h` | 56px |
| `--content-max` | 1200px（公共站）；控制台 `.page` 最大 1320px |
| `--dur` | 140ms（仅颜色/边框/开关位移过渡；`prefers-reduced-motion` 下全部关闭） |

控件高度：`.btn` 34px，`.btn-sm` 28px，`.btn-lg` 42px，`.input/.select` 36px，工具栏输入 32px；`(pointer: coarse)` 下 `.btn` ≥ 40px、`.btn-sm` ≥ 36px、输入 40px。

## 4. 断点

| 条件 | 文件 | 变化 |
| --- | --- | --- |
| `max-width: 1024px` | layout.css | 控制台侧栏隐藏（改抽屉 `.drawer.left`），`.page` 内边距收窄，设置页左导航隐藏改 `.settings-select` |
| `min-width: 1025px` | layout.css | 隐藏 `.settings-select` |
| `max-width: 900px` | layout.css | 定价页筛选栏改单列且取消 sticky；Playground 侧栏移到下方 |
| `max-width: 768px` | layout.css | 公共站顶部导航隐藏（`.only-mobile` 显示菜单按钮），品牌副标题隐藏 |
| `max-width: 720px` | base.css | `.has-mlist` 内表格隐藏，显示 `.mlist` 卡片列表 |
| `max-width: 640px` | base.css | 卡片内边距 16px；弹窗改为底部抽屉（全宽、上圆角、最高 92dvh）；工具栏输入占满一行；代码块显示横向滚动提示 |
| `max-width: 480px` | base.css | `.kv-list` 改单列 |
| `max-width: 360px` | layout.css | OTP 输入格缩小到 38×46 |
| `pointer: coarse` | base.css | 加大按钮、输入触控高度，输入字号 16px |
| `prefers-reduced-motion: reduce` | base.css | 关闭所有 transition / animation |

验收宽度 320 / 390 / 768 / 1440：`body { overflow-x: hidden }`，网格使用 `minmax(min(100%, Npx), 1fr)` 防止单列溢出，表格只在 `.table-wrap` 内横向滚动。

## 5. 组件类名

| 分类 | 类名 | 说明 |
| --- | --- | --- |
| 布局原语 | `.row` `.row-wrap` `.stack` `.stack-sm` `.spacer` `.grid` `.grid-2` `.grid-stats` | flex/grid 快捷类 |
| 文字工具 | `.muted` `.text-2` `.small` `.xs` `.mono` `.num` `.ellipsis` `.nowrap` `.danger-text` `.ok-text` `.sr-only` | |
| 无障碍 | `.skip-link`、全局 `:focus-visible`（2px `--accent` 外框，偏移 2px） | |
| 按钮 | `.btn` + `.btn-primary` `.btn-accent` `.btn-danger` `.btn-ghost`；尺寸 `.btn-sm` `.btn-lg` `.btn-icon` `.btn-block` | 禁用：`:disabled` 或 `aria-disabled="true"`，透明度 .5 |
| 表单 | `.field`（含 `label` `.hint` `.err`）`.label` `.input` `.select` `.textarea` `.input-group` `.check` `.switch`（`.track`）`.form-grid` `.form-actions` | 错误态 `aria-invalid="true"`；焦点为 accent 边框 + 3px `--accent-soft` 光圈 |
| 容器 | `.card` `.card-pad` `.card-head` `.card-body` `.card-foot` `.stat`（`.k` `.v` `.d`） | |
| 状态标记 | `.badge` + `-ok` `-warn` `-danger` `-info` `-outline`；`.dot`；`.alert` + `-warn` `-danger` `-info`；`.mode-pill`（`.demo`） | 演示模式用 `.mode-pill.demo`（warn-soft 底） |
| 代码 | `.code`（`pre` `.code-bar` `.scroll-hint`）`.inline-code` | |
| 表格 | `.table-wrap`（`.scrollable` 显示滑动提示）`table.tbl`（`th button.sort`、`td.actions`、`.col-check`、`tr[aria-selected]`） | 表头 sticky |
| 手机列表 | `.has-mlist` > `.mlist` > `.mlist-item` > `.kv` | ≤720px 替代表格 |
| 列表操作 | `.toolbar` `.bulkbar` `.pager` | |
| 状态页 | `.state`（空/错误/无权限）`.skeleton`（加载） | |
| 页签 | `.tabs` + `.tab`（`aria-selected` 或 `.active`）；`.seg`（按钮 `aria-pressed`） | |
| 浮层 | `.scrim` `.dialog`（`.wide` `.dialog-head` `.dialog-body` `.dialog-foot`）`.drawer`（`.left`）`.toasts` > `.toast`（`.err` `.warn`）`.menu`（`.sep` `.danger`） | z-index：菜单 50、遮罩 60、弹窗/抽屉 61、toast 80 |
| 杂项 | `.kv-list`（dl）`.progress` `.prose` `details.faq` `.bar-chart` `.hbar` `.calendar` `.steps` | |
| 公共外壳 | `.pub-header`（`.inner`）`.brand`（`.sub`）`.pub-nav` `.pub-main` `.pub-footer` `.only-mobile` `.hide-mobile` | |
| 控制台外壳 | `.shell` `.sidebar` `.sidebar-head` `.sidebar-nav` `.nav-group` `.nav-group-title` `.nav-item`（`.active` `.tag`）`.sidebar-foot` `.main-col` `.topbar`（`.crumbs`）`.page` `.page-head`（`.desc` `.actions`）`.subnav` `.avatar` | |
| 设置页 | `.settings-layout` `.settings-nav` `.settings-select` | |
| 认证页 | `.auth-wrap` `.auth-main` `.auth-card`（`.lead`）`.or` `.otp-boxes` | |
| 首页 | `.hero`（`.cta`）`.feature-grid` `.section-title` | |
| 定价页 | `.price-layout` `.filters` `.chip-list` `.chip`（`aria-pressed`）`.model-grid` `.model-card`（`.name` `.prices`） | |
| Playground | `.pg` `.pg-chat` `.pg-msgs` `.msg`（`.user` `.assistant` `.who`）`.pg-input` | |
| 错误页 | `.error-page` `.code-num` | |

## 6. 对比度

计算方法：WCAG 2.x 相对亮度 `L = 0.2126R + 0.7152G + 0.0722B`（各通道先做 sRGB 线性化：`c ≤ 0.03928 ? c/12.92 : ((c+0.055)/1.055)^2.4`），对比度 `(L1 + 0.05) / (L2 + 0.05)`。数值由 PowerShell 脚本计算，保留两位小数。门槛：正文 AA 4.5:1，大字（≥18.66px 粗体或 ≥24px）与 UI 组件边界 3:1，AAA 7:1。

tokens.css 中已有的注释："`--text-3 #6b7280` 4.8:1 on white"、"`--accent #2659d9` 6.0:1 on white"、"深色 `--text-3 #8d929b` 6.0:1 on #0b0c0e"。计算结果分别为 4.83、5.98、6.26，与注释一致（深色注释偏保守）。

### 浅色

| 前景 / 背景 | 比值 | 结论 |
| --- | --- | --- |
| `--text #111418` / `--bg #fff` | 18.47 | AAA |
| `--text` / `--bg-subtle #f7f8fa` | 17.38 | AAA |
| `--text` / `--bg-active #e9ecf1` | 15.60 | AAA |
| `--text-2 #4b5563` / `--bg` | 7.56 | AAA |
| `--text-2` / `--bg-subtle` | 7.11 | AAA |
| `--text-2` / `--bg-muted`（`.badge` 默认） | 6.74 | AA |
| `--text-3 #6b7280` / `--bg` | 4.83 | AA |
| `--text-3` / `--bg-subtle`（表头、侧栏分组标题） | 4.55 | AA（余量小） |
| `--text-3` / `--bg-muted #f0f2f5` | **4.31** | 低于 4.5；目前用于 `.input:disabled`（禁用控件不受 WCAG 要求约束），不要在 `--bg-muted` 上放 `--text-3` 正文 |
| `--accent #2659d9` / `--bg`（链接） | 5.98 | AA |
| `--accent` / `--accent-soft`（`.badge-info`） | 5.38 | AA |
| `#fff` / `--accent`（`.btn-accent`） | 5.98 | AA |
| `#fff` / `--text`（`.btn-primary`） | 18.47 | AAA |
| `#fff` / `--text-2`（`.btn-primary:hover`） | 7.56 | AAA |
| `--ok` / `--ok-soft` | 5.28 | AA |
| `--warn` / `--warn-soft`（`.badge-warn`、`.mode-pill.demo`） | 4.97 | AA |
| `--danger` / `--danger-soft` | 4.83 | AA |
| `#fff` / `--danger`（`.btn-danger`、`.toast.err`） | 5.52 | AA |
| `#fff` / `--warn`（`.toast.warn`） | 5.43 | AA |
| `--border #e5e7eb` / `--bg` | 1.24 | 仅作装饰分隔线，不承担识别功能 |
| `--border-strong #d1d5db` / `--bg`（输入框、开关关闭态轨道） | **1.47** | 低于 UI 组件 3:1（WCAG 1.4.11） |

### 深色

| 前景 / 背景 | 比值 | 结论 |
| --- | --- | --- |
| `--text #ececee` / `--bg #0b0c0e` | 16.59 | AAA |
| `--text` / `--bg-subtle #121316` | 15.75 | AAA |
| `--text` / `--bg-active #23262b` | 12.86 | AAA |
| `--text-2 #b4b8bf` / `--bg` | 9.83 | AAA |
| `--text-2` / `--bg-muted`（`.badge` 默认） | 8.85 | AAA |
| `--text-3 #8d929b` / `--bg` | 6.26 | AA |
| `--text-3` / `--bg-subtle` | 5.94 | AA |
| `--text-3` / `--bg-muted` | 5.63 | AA |
| `--text-3` / `--bg-active` | 4.86 | AA |
| `--accent #6f9bff` / `--bg` | 7.28 | AAA |
| `--accent` / `--accent-soft` | 5.95 | AA |
| `--accent-text #0b0c0e` / `--accent` | 7.28 | AAA |
| `--bg` / `--text`（`.btn-primary`、默认 `.toast`） | 16.59 | AAA |
| `--ok` / `--ok-soft` | 7.35 | AAA |
| `--warn` / `--warn-soft` | 7.34 | AAA |
| `--danger` / `--danger-soft` | 6.14 | AA |
| `#fff` / `--danger #ff6b63`（`.btn-danger`、`.toast.err`） | **2.79** | **不合格** |
| `#fff` / `--warn #e2a33d`（`.toast.warn`） | **2.20** | **不合格** |
| `--border-strong #353941` / `--bg` | **1.69** | 低于 UI 组件 3:1 |

### 待处理问题（本文不改源码，交样式负责人决定）

1. **深色模式危险按钮与 toast 文字不合格。** `base.css` 中 `.btn-danger`、`.toast.err`、`.toast.warn` 写死 `color: #fff`。深色下 `--danger`、`--warn` 是浅色调，白字只有 2.79:1 和 2.20:1。可选方案：新增 `--danger-text` / `--warn-text`（浅色 `#fff`，深色 `#0b0c0e`）。按计算，`#0b0c0e` 在 `#ff6b63` 上为 7.02:1，在 `#e2a33d` 上为 8.89:1。这也与现有 `--accent-text` 的做法一致。
2. **输入框边界对比不足 3:1。** `--border-strong` 浅色 1.47:1、深色 1.69:1。输入框有可见 label 且焦点态有 accent 边框加光圈，实际可用性尚可，但严格按 WCAG 1.4.11 不达标。若要达标，浅色需约 `#8d939c` 级别的灰，会让界面明显变"重"，与克制方向冲突。建议保持现状并在验收说明中记录这一取舍，或只对开关关闭态轨道单独加深。
3. `--text-3` 不要用在 `--bg-muted` 底上的正文（4.31:1）。

## 7. 使用规则（摘自 BRIEF / TEAM-BRIEF）

- 只用变量，不写字面色值；新颜色先加 token 再用。
- 强调色只服务于操作和状态；大面积底色只用中性灰。
- 层级靠 1px 边框和小步灰阶，阴影只给浮层。
- 禁止光晕、装饰渐变（`.skeleton` 的加载扫光是唯一渐变，属状态反馈）、玻璃拟态、假终端、过度动效。
- 状态不能只靠颜色：徽标/提示需带文字。
- 触控目标 ≥ 36px；手机无整页横向滚动。
