# 阶段进度（PROGRESS）

按 [spec/BRIEF.md](../spec/BRIEF.md)「工作方法与交付」要求的顺序记录：路由清点 → 设计与壳层 → 全模块 → 自测。历史阶段摘自 [PROJECT-MEMORY.md](../PROJECT-MEMORY.md)；时间均为 Asia/Shanghai。

## 0. 背景（2026-12-07 22:40 – 2026-12-08 01:15）

- 线上基线：new-api v1.0.0-rc.52 部署于 `https://demo.4z.ink`（Azure，systemd + nginx）。本项目不触碰线上服务、DNS、数据库。
- 品牌定为「空悲切 / KBQ API」，沿用原 logo/favicon。审美取向：简约克制，以使用体验为本；否决光晕、玻璃拟态、装饰渐变与假终端。
- 01:15 下达全量重写指令：React 19 + TypeScript 从零新建，覆盖全部前端页面；白色浅色 + 黑色深色；演示模式与生产 API 严格隔离，密钥只写不回显；禁止 GenericPage 占位。

## 1. 路由清点（2026-12-08 01:33）

- 独立审计产出 [audit/routes.json](../audit/routes.json)、[audit/ROUTE-AUDIT.md](../audit/ROUTE-AUDIT.md)、[audit/route-coverage.csv](../audit/route-coverage.csv)、[audit/CONTRACT-NOTES.md](../audit/CONTRACT-NOTES.md)。
- 口径：**87 个可达页面 = 38 独立页 + 49 有限枚举展开页**（dashboard 4、models 3、usage-logs 3、system-settings 39）；另有 13 条重定向与 19 条 legacy `/console/*` 映射，不计入 87 但必须兼容。
- 角色：公开 21、登录用户 15、管理员 12、超管系统设置 39。纠错：`/system-info`、`/task-plugins`、`/request-processing` 源码要求 role=100（routes.json 的 access 字段有误）。
- 易漏点：`/reset` 与 `/user/reset` 双路径；`/oauth` 微信落地与 `/oauth/$provider` 三种模式；`/oauth/plugin/$key/callback`、`/chat2link`、`/errors/$error` 无菜单入口；`/usage-logs/audit` 非管理员强制 self；`/models/deployments` 与 `/system-settings/models/model-deployment` 同名不同物；HTTP 200 + `success:false` 视为失败。

## 2. 设计与壳层（2026-12-08 01:33 – 02:17）

- 四路并行分工：Opus-Core（壳层、主题、UI 原语、API/Auth/Demo 引擎、公开与认证 21 页、合入与文档）、Opus-User（用户 15 页）、Opus-Admin（管理 12 页）、Opus-Settings（系统设置 39 页）。跨会话协作目录 `/var/minis/shared/kbq-opus-rewrite/`。
- 02:17 快照：`core-app/` 已能渲染首页、模型定价、登录与控制台核心页，明暗主题正常；发布 [spec/CORE-API.md](../spec/CORE-API.md)。设计 token 见 [DESIGN-TOKENS.md](DESIGN-TOKENS.md)，参考站观察见 [REFERENCE-NOTES.md](REFERENCE-NOTES.md)。
- 当时未完成：三路业务页、模块合流、ROUTE-MATRIX、全量 `tsc --noEmit` 与 87 页验收。

## 3. 全模块（2026-12-08 Windows 本地收尾阶段）

环境与集成：

- 仓库以 tarball 拉取到 `C:\Users\Administrator\Desktop\kbq-web-rewrite`；本机无 git，也无全局 node，使用 DSH 自带 node 运行 TypeScript 与构建脚本。
- `modules/admin` 与 `modules/settings` 已并入 `core-app/app/src/modules/`；路由与守卫在 [router.tsx](../core-app/app/src/routes/router.tsx) 统一接好。
- 仓库根的 `modules/user/` **未接入**：Core 自带的用户页已完成，按 CORE-API §7 选用 Core 版。
- 新增 [core-app/tests/](../core-app/tests/)：[static.mjs](../core-app/tests/static.mjs)（路由声明覆盖、相对导入、原品牌字样、疑似密钥字面量）、[e2e.mjs](../core-app/tests/e2e.mjs)（playwright-core 驱动本机 Chrome，演示模式下 87 页 × 390/320、守卫、重定向/legacy、主题、可选截图）、[run-all.mjs](../core-app/tests/run-all.mjs)（typecheck → build → static → e2e）。
- 新增文档产物：[ROUTE-MATRIX.md](ROUTE-MATRIX.md)、[route-manifest.json](route-manifest.json)、本文件。

队员分工（共享同一文件系统，按写入范围拆分）：

| 队员 | 范围 |
|---|---|
| settings-a / settings-b | `modules/settings/pages/*` 系统设置 39 页（含 billingPricing、billingPayment、operations、operationsMore） |
| settings-css | 系统设置样式 |
| admin-data / admin-ops / admin-people / admin-sys | `modules/admin` 管理页与 admin api 对齐（渠道/模型、兑换码/订阅、用户、系统信息/插件/请求处理） |
| console-chat | 操练场与聊天预设页 |
| docs-ref | 参考与说明文档 |
| docs-matrix | 本覆盖矩阵、route-manifest.json、PROGRESS.md |

首轮覆盖核对（04:31，代码核对）：87 页均有实现文件，45 页已实现、42 页部分。

### 3.1 补齐阶段（2026-12-08 04:30 – 05:20）

按首轮矩阵中「部分 / 未实现」的子流程分派补齐，各队员在回报中列出已补与不做的项及理由：

| 队员 | 范围与主要产出 |
|---|---|
| gap-public | 首页「工作方式」与统计区；关于/协议页经 `lib/markdown.tsx`（marked + DOMPurify）渲染；定价页充值价、性能徽章、缓存价格；模型详情页签（概览/性能/API/应用）与阶梯计费表；排行榜份额图；`main.tsx` 未初始化全局跳 `/setup` |
| gap-user-a / gap-user-b | 登录注册的 Turnstile、密码加密、Telegram/微信/Passkey、协议勾选；OTP 锁定/过期；看板筛选/粒度/图表偏好/导出/性能面板、SVG 流向图、用户分析；令牌 auto_groups 与 CC Switch；日志各对话框与导出；审计字段级 diff；钱包各支付网关、Creem、订阅多支付方式；个人头像与签到 Turnstile；安全页 2FA 二维码、WebAuthn、各绑定、访问令牌编辑、隐私；操练场 KaTeX 与历史会话 |
| gap-channels | 渠道卡片视图与 `channels-form.tsx` / `channels-ops.tsx` 全部对话框（批量映射、高级自定义、多 Key、Codex、Ollama、上游更新、推理状态、状态码风险、透传警告、缺失模型） |
| gap-admin-b | 模型元数据同步向导/价格同步/广场排序/预填分组；供应商双页签与管理对话框；部署详情与日志；用户权限矩阵与批量操作；插件源码 diff、README/CHANGELOG、审阅安装、批量更新、沙箱；`/oauth/plugin/$key/callback` 改为仅登录（`PluginCallbackGate`） |
| gap-settings | 模型定价未定价模型页签、表达式/阶梯编辑器、请求模拟、问题提示（`pricing-*.ts(x)`）；Waffo Pancake 绑定（`payment-pancake.tsx`）；决策记录预览（`policy-decision.tsx`）；聊天预设链接预览；更新检查版本通道 |
| core-proof | 安全验证：`lib/secure-verification.ts` + `components/SecureVerification.tsx` 提供 `requestProof(scope)`，敏感操作先取一次性 `X-Security-Proof` 再请求；用户安全页与 admin 模块统一接入 |

依赖新增（`core-app/app/package.json`）：`marked`、`dompurify`、`katex`、`qrcode-generator`；开发依赖 `playwright-core`（e2e 驱动本机 Chrome）。构建为 esbuild 单包：`dist/assets/app.js` 约 2.0 MB（2,139,321 字节）、`app.css` 约 111 KB，另含 KaTeX 字体文件。

补齐后重评（代码核对，明细见 [ROUTE-MATRIX.md](ROUTE-MATRIX.md)）：87 页中 84 页已实现、3 页部分（`/usage-logs/common`、`/models/metadata`、`/system-settings/models/model-deployment`）。

### 3.2 收尾（gap-final，2026-12-08 05:40 – 06:17）

- `/usage-logs/common`：提示词/图片/音频对话框原版不在 common 分区（`common-logs-columns.tsx:76`；仅 `drawing-logs-columns.tsx:51-52`、`task-artifacts.tsx:73` 使用，本工程已在 drawing/task 实现）→ 标「不适用」。
- `/models/metadata`：详情/日志对话框原版只在部署页（`deployments-table.tsx:49-50`，本工程在 `models-deploy.tsx` 实现）→ 标「不适用」。
- `/system-settings/models/model-deployment`：io.net 连接测试已实现（`POST /api/deployments/settings/test-connection`，`adapter.testIoNetConnection`）→ 已实现。

最终覆盖（代码核对）：**87/87 页已实现，0 部分，0 未实现**。子流程 378 项：已实现 364，不适用 14（理由逐项写在矩阵中；其中 4 项标「推断」，依据模块 MANIFEST 键表）。

## 4. 自测

最新 run-all（2026-12-08 06:17，`core-app/tests/run-all.mjs`）：typecheck **PASS**、build **PASS**、static **PASS**、e2e **206/206**、interactions **14/14**。

- `core-app/tests/e2e.mjs`：**206/206 通过**（2026-12-08 06:16）。87 页 × 390/320 逐页 174 项、守卫 10、重定向 13、legacy 7、主题 2。结果文件 [TEST-RESULTS.json](TEST-RESULTS.json)。
- `core-app/tests/interactions.mjs`：**14/14 通过**（2026-12-08 06:17）。场景：普通用户登录、未勾选协议阻止提交、root 两步验证登录与退出、主题深色刷新后保持、390px 控制台抽屉 Esc 关闭与焦点还原、390px 系统设置菜单抽屉、令牌新建与删除（取消/确认）、Drawer 内安全验证弹窗的 Esc 层级、设置页未保存守卫、用户封禁经安全验证、钱包充值显示「演示模式不发起支付」、操练场演示回复标注、注册空提交 aria-invalid、首页 Tab 焦点可见。覆盖 10 个页面（`/sign-in`、`/otp`、`/`、`/dashboard/overview`、`/system-settings/site/system-info`、`/keys`、`/users`、`/wallet`、`/playground`、`/sign-up`）。结果文件 [TEST-RESULTS-INTERACTIONS.json](TEST-RESULTS-INTERACTIONS.json)。
- 测试边界：e2e 验证可达、守卫、重定向与布局；interactions 只覆盖上述 14 个场景；其余子流程的状态来自代码核对，未逐项自动化验证。所有 live 端点均未与真实后端联调。

运行方式（在 `core-app\app` 下）：`& $node ..\tests\run-all.mjs [--shots]`；e2e 结果写入 `docs/TEST-RESULTS.json`，截图写入 `docs/screenshots/`。
