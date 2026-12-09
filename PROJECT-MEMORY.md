# 空悲切（KBQ API）/ new-api 前端重写 — 项目记忆（仅限本项目）

> 汇总时间：2026-12-08 02:17 (Asia/Shanghai)
> 仅包含本项目（new-api 部署、KBQ 品牌前端 demo 与 Opus 5.5 全量重写）的上下文与决策，已剔除其他无关项目记忆。

---

## 1. 线上基线：New API 部署到 Azure（2026-12-07 22:40）
- 线上地址：`https://demo.4z.ink`（根路径跳 `/setup`），版本 `v1.0.0-rc.52`（与本地只读源码 `/var/minis/workspace/new-api-v1.0.0-rc.52` 一致），Linux amd64 官方二进制。
- 服务器：Azure（Debian 11 / glibc 2.31，909MB RAM + 4G swap，宝塔面板，无 Docker）。
- **关键坑**：
  - 官方二进制要求 GLIBC 2.32/2.34，Debian 11 通过解包 bookworm `libc6 2.36` 到 `/opt/glibc236` 并由 `ld-linux-x86-64.so.2 --library-path ...` 启动。
  - `SESSION_COOKIE_SECURE=true` 必须同时配置 `SESSION_COOKIE_TRUSTED_URL=https://demo.4z.ink`，否则进程 exit 1 循环重启。
- 运行：systemd `new-api.service`（`User=newapi`，监听 `127.0.0.1:3000`，SQLite `/www/wwwroot/new-api/data/new-api.db`），外网走 nginx（`/www/server/panel/vhost/nginx/demo.4z.ink.conf`）+ Let's Encrypt ECC 证书。

---

## 2. 品牌、审美与前期 Demo 决策（2026-12-07 ~ 2026-12-08 00:47）
- 品牌：**空悲切 / KBQ API**（口号可用「莫等闲」但不强加），Logo 沿用原项目 `web/public/logo.png` 与 `favicon.ico`，不得出现原品牌字样。
- 用户审美反馈：
  - 认可早期 01 Opus 墨韵、03 Carbon 极简的克制感；否决 02 极光、05 终端（设计过头）。
  - 核心原则：**简约风，允许创新，但必须以人的使用体验为本**（可读性、层级、触控、手机零横向滚动），禁止堆砌光晕、玻璃拟态、装饰渐变。
- 早期静态 demo 线上参考（当前未改动）：
  - 01 Opus 墨韵：`https://demo.4z.ink/kbq/`（静态目录 `/www/wwwroot/kbq-demo/`）
  - 03 Carbon 极简：`https://demo.4z.ink/kbq-carbon/`（静态目录 `/www/wwwroot/kbq-carbon/`）
  - 线上坑：宝塔 BT WAF 的 `header.lua` 会将该 vhost 的 3xx 改写成 444，故公网访问无尾斜杠路径（如 `/kbq`）会返回 444，带斜杠 `/kbq/` 正常 200。

---

## 3. 全量前端重写指令与统筹分工（2026-12-08 01:15）
- **分工**：主助手只负责统筹、发布任务、验收，不代写业务页面；设计与代码全部由 **Sharkielab / Claude Opus 5.5** 完成。
- **范围与要求**：
  - 从零新建完整 React 19 + TypeScript 工程，覆盖 new-api **全部前端页面**，不在原版 UI 上修改。
  - 配色：**白色浅色模式 + 黑色深色模式**，主要参考 `platform.deepseek.com` 的配色与克制感；另参考 HuggingFace、OpenRouter、DeepSeek、TokenRhythm、OpenAI、Stepfun、Z.ai 的信息架构与阅读体验。
  - 演示模式与生产 API 模式严格隔离，禁止将演示态的登录/保存/支付/充值/邮件/OAuth 伪装为真实后端成功；密钥字段只写不回显。
  - 严禁五页静态样稿或统一 GenericPage 占位敷衍。
  - 原源码 `new-api-v1.0.0-rc.52` 只读，旧 demo 与线上服务不动。

---

## 4. 独立路由审计基线（2026-12-08 01:33）
- 审计产物（已一并打包在 `audit/` 与 `spec/`）：
  - **87 个可达页面** = 38 独立页 + 49 有限枚举展开页（含 dashboard 4、models 3、usage-logs 3、system-settings 39）。
  - 另含 **13 条重定向与 legacy `/console/*` 兼容规则**（不计入 87，但必须兼容）。
- 角色与守卫纠错：
  - 公开 21 页、登录用户 15 页、管理员 12 页（注意其中 `/system-info`、`/task-plugins`、`/request-processing` 在源码中要求 **role=100 超管**，验收须逐路由核查）、超管系统设置 39 页（全部 role=100）。
- 易漏关键点：
  - `/reset` 与 `/user/reset` 双重密码重置路径；
  - `/oauth` 微信落地页与 `/oauth/$provider`（login/bind/verify + Telegram/postMessage）；
  - `/oauth/plugin/$key/callback` 插件回调、`/chat2link`、`/errors/$error` 三个隐藏路由；
  - `/usage-logs/audit` 非管理员强制 `self` 视角；
  - `/models/deployments`（运行时实例）与 `/system-settings/models/model-deployment`（配置）同名不同物；`/subscriptions`（管理端）与 `/wallet` 订阅购买（用户端）不同；
  - API 契约中 HTTP 200 但 `success: false` 仍为失败；敏感操作需 `X-Security-Proof`；设置密钥只写不可回显。

---

## 5. 四路 Opus 5.5 并行架构与当前快照状态（2026-12-08 02:17）
- 基础设施发现：`/var/minis/workspace` 在不同会话间私有隔离，跨会话协作统一使用 `/var/minis/shared/kbq-opus-rewrite/`。
- 四路独立 Claude Opus 5.5 工具会话分工（87 页全覆盖）：
  1. **Opus-Core**（`14A1AA43-AB9A-42A0-B48D-CE0FBBE85D95`）：核心壳层、黑白主题样式、UI 原语、API/Auth/Demo 引擎、公开与认证 21 页、最终合入构建与文档。当前已镜像 49 个文件至 `core-app/` 并发布 `spec/CORE-API.md`。
  2. **Opus-User**（`7B03BFA6-D6FF-4734-B4C5-31E557BB38D4`）：`modules/user/`，用户侧 15 页。当前已产出基础层 7 个文件（types/format/demoData/api/context/ui/charts）。
  3. **Opus-Admin**（`5EAB1DFD-C536-4F93-9F93-35A977C1EE4F`）：`modules/admin/`，管理员 12 页（含 3 个 role=100 超管页）。当前已产出基础层 3 个文件（types/context/api）。
  4. **Opus-Settings**（`2C79D287-CA96-4C2A-BDE1-C22B801DDC4A`）：`modules/settings/`，超管系统设置 39 页。当前已产出 11 个文件（shell/registry/schema/types/api/context/demoData/ui/markdown/useOptionForm 及站点分组 4 页 `pages/site.tsx`）。
- 本打包为 **阶段快照（开发中）**：
  - `core-app/` 已可渲染首页、模型定价、登录及控制台核心页（黑白模式正常）；
  - 并行三路业务页面、`index.ts` 合流、`docs/ROUTE-MATRIX.md`、全量 `tsc --noEmit` 与 87 页逐项验收仍在进行中，4 路会话均已续推至 `Running`。

---

## 6. Windows 本地收尾：全量完成（2026-12-08 03:10 – 06:20）
- 环境：仓库以 tarball 拉取到 `C:\Users\Administrator\Desktop\kbq-web-rewrite`（本机无 git，**无提交历史**）；使用 DSH 自带 node 24 + pnpm 11，本机 Chrome 158 做浏览器测试。
- 集成：`modules/admin`、`modules/settings` 移入 `core-app/app/src/modules/`，各有 `index.ts` + `MANIFEST.md`；仓库根 `modules/user/` 未接入（Core 用户页完成度更高）。
- 结果：**87/87 页已实现**（子流程逐条对照 rc.52；原版不存在或 BRIEF 禁止的项标「不适用」并附证据），13 重定向 + legacy `/console/*` 全兼容。`tsc` 0 错误；`build` 通过（单包 app.js 约 2.0MB + KaTeX 字体）；`tests/run-all.mjs`：static 通过、e2e 206/206、interactions 14/14。
- 关键决策：
  - live 契约全部按 rc.52 源码重新核对并大量返工（admin/settings 的 api.ts、types.ts）；端点约 270 个，**全部未与真实后端联调**（见 `docs/API-STATUS.md`）。
  - Core 请求层：`api()` 第 4 参 `{headers, singleUseAuthorization, signal, deleteBody, skipAuthRefresh}`；401 全局单飞刷新 + 跨标签页锁；X-Security-Proof 全流程（`lib/secure-verification.ts`、`components/SecureVerification.tsx`，2fa/password/passkey/oauth/session）；密码加密、Turnstile、WebAuthn、OAuth popup 均已实现。
  - 新依赖：marked + dompurify（所有后台 HTML/Markdown 必经清洗）、katex、qrcode-generator（2FA 本地生成）、playwright-core（dev，测试用）。
  - 修复：Dialog/Drawer 焦点陷阱按 overlay 栈处理（嵌套 Esc 只关最上层、输入不再被抢焦点）；深色模式危险/警告色文字对比度。
- 已知风险：Waffo Pancake catalog 按原版把私钥放 query；perf-metrics 响应结构为推断；请求策略逐键 PUT 非原版 PATCH；单包体积未做代码分割；截图已生成（`docs/screenshots/`）但未经人工目检。
- 下一步：用 `node scripts/build.mjs --mode=api` 构建，对接**非生产**的 rc.52 实例逐条联调（重点 24 个带 proof 的请求、支付返回格式、perf-metrics），再考虑路由级代码分割；部署到线上前需用户另行授权。
