# GAP-BRIEF — 子流程补齐阶段（2026-12-08 04:40 起）

在 TEAM-BRIEF.md 全部约束之上，补充：

## 当前基线
- 87 页均已有实现，`tsc` 整体 **0 错误**，`build` 通过，`tests/e2e.mjs` 206/206 通过。**你的改动结束时必须保持整体 tsc 0 错误**（不是只看自己文件）。
- 待补的子流程清单：`docs/ROUTE-MATRIX.md` 「仍为『部分 / 未实现』的页面」一节（第 150–193 行）。按你负责的路由逐条补齐；确实不应做的（例如 BRIEF 禁止的假终端演示、原版后端不存在的能力）写明理由即可。
- 原版对照：GitHub `QuantumNous/new-api` tag `v1.0.0-rc.52`（raw: `https://raw.githubusercontent.com/QuantumNous/new-api/v1.0.0-rc.52/<path>`）。GitHub API 可能限流，优先 raw。

## 新增可用依赖（lead 已安装，不要再 install；需要其他依赖请 send_message 给 lead）
- `marked`（Markdown）+ `dompurify`（HTML 清洗，**任何来自后端/管理员的 HTML/Markdown 渲染前必须经 DOMPurify**）
- `katex`（含 CSS，构建已支持字体文件）
- `qrcode-generator`（2FA 二维码，纯本地生成，不得调用外部二维码服务）

## 共享文件规则
- 以下文件多人共用，**只能用 edit 工具小范围定点替换，每次编辑前重新 read**，绝不整体 write：`src/lib/demo/index.ts`、`src/lib/demo/seed.ts`、`src/modules/admin/api.ts`、`src/modules/admin/types.ts`、`src/routes/router.tsx`、`src/components/ui.tsx`、`src/styles/base.css`、`src/styles/layout.css`、`src/modules/settings/{api,types,schema,demoData}.ts`、`src/modules/settings/settings.css`。
- 不要用 pwsh `Get-Content`/`Set-Content` 修改中文文件（会写坏编码）。
- **不要运行 `scripts/build.mjs` 或 e2e**（会清空 dist/，与他人冲突）。只跑 tsc。lead 统一构建与回归。
- 新组件若通用（如 Markdown 渲染器、Turnstile、WebAuthn 工具），放 `src/lib/` 或 `src/components/`，并在回复中说明，避免重复造轮子：
  - `src/lib/markdown.tsx` 由 gap-public 创建（`<Markdown source html? />`，marked + DOMPurify），其他人需要时 import 它；创建前其他人不要自建。
  - `src/lib/turnstile.tsx` 由 gap-public 创建；`src/lib/webauthn.ts` 由 gap-user-b 创建。

## 回复格式
1. 修改/新建文件；2. 逐条列出 ROUTE-MATRIX 中你负责的缺口 → 已补 / 不做（理由）；3. 新增或变化的 live 端点（是否核对原版）；4. 整体 tsc 结果。
