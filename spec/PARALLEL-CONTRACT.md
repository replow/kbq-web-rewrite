# 多 Opus 5.5 并行分治契约（KBQ 全量前端重写）

本文件位于 `/var/minis/shared/kbq-opus-rewrite/spec/PARALLEL-CONTRACT.md`，供主工程师与 3 个并行模块 Opus 工程师共享。

## 1. 目录与文件所有权（严格互不覆盖）
- 跨会话共享根：`/var/minis/shared/kbq-opus-rewrite/`
- **核心架构与集成（Opus-Core，原会话 `14A1AA43`）**：
  - 负责：`styles/`、`lib/`（api、auth、theme、mode、demo/seed、format、roles）、`components/`（AppShell、UI 原语、DataTable、Modal、Drawer、FormField）、公开页 + 认证页（21 页）、`router` 与最终集成构建测试。
  - **必须尽快把已定稿的 `styles/tokens.css`、`styles/base.css`、`lib/api.ts`、`components/` 接口摘要复制一份到 `/var/minis/shared/kbq-opus-rewrite/spec/CORE-API.md`**，方便其他 3 个并行 Opus 对齐导入路径与类名。
- **Opus-User（并行工程 2 — 用户侧业务 15 页）**：
  - 唯一写入目录：`/var/minis/shared/kbq-opus-rewrite/modules/user/`
  - 负责路由（15 页）：
    `/dashboard/overview`、`/dashboard/models`、`/dashboard/flow`、`/keys`、`/usage-logs/common`、`/usage-logs/drawing`、`/usage-logs/task`、`/usage-logs/audit`、`/wallet`、`/profile`、`/security`、`/playground`、`/chat/$chatId`、`/chat2link`、`/errors/$error`
- **Opus-Admin（并行工程 3 — 管理员运营 12 页）**：
  - 唯一写入目录：`/var/minis/shared/kbq-opus-rewrite/modules/admin/`
  - 负责路由（12 页）：
    `/dashboard/users`（role≥10）、`/channels`（role≥10）、`/models/metadata`（role≥10）、`/models/vendors`（role≥10）、`/models/deployments`（role≥10）、`/users`（role≥10）、`/redemption-codes`（role≥10）、`/subscriptions`（role≥10）、`/oauth/plugin/$key/callback`（role≥10）、`/system-info`（**role=100 超管**）、`/task-plugins`（**role=100 超管**）、`/request-processing`（**role=100 超管**）
- **Opus-Settings（并行工程 4 — 超管系统设置 39 页）**：
  - 唯一写入目录：`/var/minis/shared/kbq-opus-rewrite/modules/settings/`
  - 负责路由（39 页，全部 **role=100 超管**）：
    - site(4): `system-info`, `notice`, `header-navigation`, `sidebar-modules`
    - auth(5): `basic-auth`, `oauth`, `passkey`, `bot-protection`, `custom-oauth`
    - billing(6): `quota`, `currency`, `model-pricing`, `group-pricing`, `payment`, `checkin`
    - models(5): `global`, `gemini`, `claude`, `grok`, `model-deployment`
    - request-policies(2): `routing`, `health`
    - security(3): `rate-limit`, `ssrf`, `token-limits`
    - content(7): `dashboard`, `announcements`, `api-info`, `faq`, `uptime-kuma`, `chat`, `drawing`
    - operations(7): `behavior`, `alerts`, `email`, `worker`, `logs`, `performance`, `update-checker`

## 2. 统一视觉与代码契约（零冲突集成）
- 配色与风格：浅色纯白底（`#ffffff` / 次级 `#f7f8fa` / 边框 `#e5e7eb` / 正文 `#0f172a`），深色纯黑/近黑底（`#0b0c0e` / 次级 `#141619` / 边框 `#262930` / 正文 `#f3f4f6`），强调色克制蓝 `#4d6bfe`（参考 `platform.deepseek.com`），无光晕、无玻璃拟态、无装饰渐变。
- 所有模块组件使用纯 React 19 + TypeScript + 语义化 HTML + 标准 CSS 变量（`var(--bg-page)`, `var(--bg-surface)`, `var(--bg-subtle)`, `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`, `var(--text-muted)`, `var(--accent)`, `var(--danger)`, `var(--success)`, `var(--warning)`），并自带局部 `*.module.css` 或带前缀的专属 CSS（`kbq-u-*` / `kbq-a-*` / `kbq-s-*`），避免样式互相污染。
- 每个模块目录必须提供：
  1. `index.ts`：统一导出每个路由对应的页面组件及路由映射表（`Record<string, React.ComponentType>`）；
  2. `demoData.ts`：模块自包含的演示数据与本地状态操作（不依赖外部未定型文件，且明确标注演示态边界，不伪造真实支付/邮件/OAuth 成功）；
  3. `MANIFEST.md`：逐页列出已实现路由、权限要求、字段、弹窗/筛选/批量/危险确认/空载错态，以及待与主工程 API adapter 联调的接口。
- 严格禁止：用同一个 GenericPage 换标题敷衍多个页面；任何密钥字段在 UI 回显真实值（设置页密钥只写不回显）。
- 每个并行 Opus 必须通过 `tsc --noEmit`（或独立语法/类型检查）验证自己目录下的 `.ts/.tsx` 无语法错误后再回报完成。
