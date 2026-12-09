# API-STATUS — 前端 live 请求与 rc.52 契约核对

> 范围：`core-app/app/src` 中所有在 **api 模式**下会发出的网络请求。
> 对照基线：GitHub `QuantumNous/new-api` tag `v1.0.0-rc.52`。后端看 `router/{api-router,channel-router,relay-router,authz-router}.go` 与部分 `controller/*.go`；前端看 `web/src/features/*/api.ts`、`web/src/lib/api.ts`。源码经 raw.githubusercontent.com 只读下载。
> **联调状态：本文件所有端点均为「未与真实后端联调」。** “核对”只表示与原版源码做了静态比对，不代表接口已经跑通。
> 版本：第 3 版，2026-12-08 06:30 最终刷新（gap-final 之后）。第 1 版（04:30）、第 2 版（05:40）的结论已被本版取代，已修复项见 §4.1。

---

## 1. 模式边界（demo / api）

### 1.1 模式如何决定

| 项 | 实现 | 位置 |
|---|---|---|
| 构建期默认 | `scripts/build.mjs` 读 `--mode=`，缺省 `demo`，注入 `__KBQ_DEFAULT_MODE__` | `core-app/app/scripts/build.mjs:24`、`:47` |
| 运行期读取 | `getMode()` 先读 `localStorage['kbq.mode']`（只接受 `demo`/`api`），否则用构建常量；常量不是 `'api'` 一律回落 `demo` | `src/lib/mode.ts:11-17` |
| 运行期切换 | 界面已移除模式切换（用户要求）；构建时由 `__KBQ_DEFAULT_MODE__` 决定，或手动写 localStorage `kbq.mode` 后刷新 | `src/lib/mode.ts` |
| 切换清理 | 写入新模式 → 删 `localStorage['kbq.session']` → `sessionStorage.clear()`（演示身份 `kbq.demo.user`、2FA 暂存）→ `location.assign('/')` 整页重载；内存中的 access token、演示 proof、模块单例全部丢弃 | `src/lib/mode.ts:19-24` |

默认构建产物是 **demo**；api 模式产物须显式 `node scripts/build.mjs --mode=api`。

### 1.2 各层如何选择 demo / live

| 层 | demo | live | 位置 |
|---|---|---|---|
| Core 请求层 `api()` | `getMode()==='demo'` 时调 `demoHandle(method,path,payload,headers)`，不进入 `realFetch` | 同源 `fetch` | `src/lib/api.ts:142-151` |
| 会话启动 `bootstrap()` | 取 `sessionStorage['kbq.demo.user']` + `DEMO_STATUS`，不发请求 | `GET /api/status` + 刷新会话 | `src/lib/session.ts:23-34` |
| 安全验证 `requestProof` | 同一对话框；`/api/verify*` 由演示处理器应答，proof 一次性、按 scope 校验 | 真实 `/api/verify/methods` → `/api/verify` | `src/lib/secure-verification.ts`、`src/lib/demo/index.ts:435-478` |
| Playground | `runDemo()` 走 mock，本地生成回复并标注【演示回复，未调用模型】 | `runLive()` 直接 `fetch('/pg/chat/completions')` 读 SSE | `src/pages/console/Playground.tsx:113`、`:132`、`:258` |
| 日志导出 | 分页读 mock 列表 | 直接 `fetch` NDJSON 流 | `src/pages/console/UsageLogDialogs.tsx:202-215` |
| admin 模块 | `withDemoProof(getDemoApi())`：先走同样的验证对话框，再调演示仓库 | `createLiveApi(coreHttp, forwardProof)` | `src/modules/admin/context.tsx:59-81`、`:96-105` |
| settings 模块 | `SettingsProvider` 按 mode 创建 `createDemoAdapter()` / `createLiveAdapter()`，生命周期内固定 | live 经注入的 transport（Core `api()`） | `src/pages/settings/Settings.tsx:16-18`、`:30`；`src/modules/settings/context.tsx:92-97` |

### 1.3 demo 零网络如何保证

- Core：demo 分支在 `api()` 开头返回（`lib/api.ts:142-147`）；`fetch` 只出现在 `realFetch()`、`refreshOnce()`（`:90`、`:112`）。
- 其余直接 `fetch` 都有模式判断：Playground `runLive`（`Playground.tsx:258`）、日志导出（`UsageLogDialogs.tsx:202`）、settings 站点连通性测试（`modules/settings/pages/site.tsx:71-74`）、settings `checkUpdate` / admin `fetchExternal` 只存在于 live 适配器。
- 外部脚本：Turnstile 在 demo 下不加载（`lib/turnstile.tsx:59`、`:111`）；第三方登录按钮（含 Telegram 组件）在 demo 下被 `guard()` 拦截（`pages/auth/AuthParts.tsx:65-69`）；Passkey 登录 demo 下不调用认证器（`AuthParts.tsx:198`）。
- 未模拟的路径：`demoHandle()` 返回「演示后端未模拟该接口」，不会回落真实请求（`lib/demo/index.ts:481`）。

### 1.4 demo 下诚实拒绝的流程

Core mock（`src/lib/demo/index.ts`）固定返回 `success:false`：

| 流程 | 位置 |
|---|---|
| 再次初始化 `POST /api/setup` | `:69` |
| 注册真实账号 | `:102` |
| 邮件（验证码、找回、重置） | `:104` |
| 第三方 OAuth（state、回调） | `:105` |
| 注销账号 | `:112` |
| 邀请额度划转 | `:122` |
| 订阅扣费偏好 | `:133` |
| 全部支付网关（充值与订阅） | `:142` |
| 启用 / 关闭 2FA | `:162`、`:167` |
| Passkey 注册 / 移除 | `:169` |
| 邮箱 / 微信 / Telegram 绑定 | `:185` |
| 修改密码 | `:196` |
| 上游渠道测试、余额、拉模型 | `:269`、`:270`、`:278` |
| 官方模型库同步 | `:330` |
| 真实模型调用（Playground 回复带 `DEMO_REPLY_LABEL`） | `:384` 起 |

admin demo（`modules/admin/demo/*`，前缀 `SIMULATED_NOTE='演示模式不连接上游'`，`demo/store.ts:133`）：渠道测试 / 余额 `simulated:true`（`demo/channels.ts:202-210`）；拉上游模型、插件登录拒绝（`:240`、`:246`、`:249`、`:253`）；全部余额更新、余额任务、Codex 用量、Ollama、上游模型变化检测、推理服务状态拒绝（`:263-314`）；模型同步 `simulated:true`（`demo/models.ts:160`、`:326`、`:330`）；部署只写本地且永远“排队中”、无日志（`:387`、`:390`）；插件 URL 导入、市场安装不下载不执行（`demo/system.ts:150`、`:214`）；请求插件试运行 `simulated:true`（`:289`）。

settings demo（`modules/settings/demoData.ts`，`blocked()` 抛 `demo-blocked`，`:444`）：支付合规（`:507`）、OIDC 发现（`:538`）、测试发信（`:606`）、强制 GC（`:712`）、检查更新（`:716`）、Waffo Pancake 读店铺 / 创建 / 保存（`:780`、`:784`、`:788`）、io.net 连接测试（`:790-792`）。

---

## 2. 端点总表

### 2.0 图例与核对方法

| 结果 | 含义 |
|---|---|
| ✅ | rc.52 router 中存在相同方法+路径，调用参数与原版 `web/src` 一致（admin/settings 为路由全量 + 参数抽查） |
| ⚠️ | 路由存在，但参数、请求头或响应形状与原版不同或为推断 |
| 🔐 | 需要 `X-Security-Proof`，现已经 `requestProof` 取得后随请求发送（`singleUseAuthorization`） |

核对方法：用脚本从 rc.52 `router/*.go` 解析出 378 条路由，把本表 272 行逐条比对，**272/272 在 rc.52 中存在**。参数层面对照了原版 `features/{auth,profile,security,keys,wallet,subscriptions,usage-logs,dashboard,playground,performance-metrics,model-pricing,channels,users,system-settings}` 的 api.ts。

“联调”列统一为「未联调」= **未与真实后端联调**。

### 2.1 Core（`lib/*`、`pages/**`，共 119 行）

#### 会话、验证与基础

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 1 | GET | `/api/status` | `lib/session.ts:29`、`lib/secure-verification.ts:156`、`pages/console/Dashboard.tsx:50` | 全站配置（含 announcements/faq/api_info） | ✅ | 未联调 |
| 2 | POST | `/api/user/auth/refresh` | `lib/api.ts:108-139` | 刷新 access token（单飞 + `navigator.locks`，带 `X-Auth-Session`，处理 409 RACE/MISMATCH） | ✅ | 未联调 |
| 3 | POST | `/api/user/auth/logout` | `lib/session.ts:53-78`（`requestLogout`/`logout`），调用方 `pages/auth/AuthParts.tsx:15`、`layouts/Layouts.tsx:149`、`pages/console/Security.tsx:38` | 退出：带 `X-Auth-Session`、不做 401 刷新；409 `AUTH_SESSION_MISMATCH` 刷新后重试一次；服务端确认后才清本地会话 | ✅ 对齐原版 `executeLogout` | 未联调 |
| 4 | GET | `/api/user/self` | `lib/session.ts:37`、`pages/console/Security.tsx:26`、`pages/console/userSettings.ts:13` | 当前用户 | ✅ | 未联调 |
| 5 | GET | `/api/user/login/encryption-key` | `lib/password-encryption.ts:23` | 密码加密公钥 | ✅ | 未联调 |
| 6 | GET | `/api/verify/methods` | `lib/secure-verification.ts:97` | 可用验证方式 | ✅ | 未联调 |
| 7 | POST | `/api/verify` | `lib/secure-verification.ts:184-192` | session / 2fa / password 换 proof | ✅ | 未联调 |
| 8 | POST | `/api/user/passkey/verify/begin` | `lib/secure-verification.ts:121` | Passkey 验证开始 | ✅ | 未联调 |
| 9 | POST | `/api/user/passkey/verify/finish` | `lib/secure-verification.ts:138` | Passkey 验证完成（singleUse） | ✅ | 未联调 |
| 10 | POST | `/api/oauth/state` | `lib/oauth.ts:34`（`AuthParts.tsx:75`、`:85`；`SecurityBindings.tsx:43`；验证流程） | OAuth state：login / bind 🔐 / verify | ✅ | 未联调 |
| 11 | GET | `/api/oauth/:provider` | `pages/auth/OAuthCallback.tsx:64`、`lib/secure-verification.ts:163`、`pages/console/SecurityBindings.tsx:55` | 回调换会话 / 绑定 / proof | ✅ | 未联调 |
| 12 | GET | `/api/setup` | `main.tsx:26`、`pages/public/Setup.tsx:19` | 初始化状态 | ✅ | 未联调 |

#### 登录、注册、找回（`pages/auth/*`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 13 | POST | `/api/user/login` | `SignIn.tsx:47` | 密码登录（`?turnstile=`、可加密密码） | ✅ | 未联调 |
| 14 | POST | `/api/user/login/verify` | `Otp.tsx:70` | 登录二步（`flow_token` + 2fa） | ✅ | 未联调 |
| 15 | POST | `/api/user/login/passkey/begin` | `Otp.tsx:80` | 登录二步 Passkey 开始 | ✅ | 未联调 |
| 16 | POST | `/api/user/login/passkey/finish` | `Otp.tsx:83` | 登录二步 Passkey 完成 | ✅ | 未联调 |
| 17 | POST | `/api/user/passkey/login/begin` | `AuthParts.tsx:204` | 免用户名 Passkey 登录开始 | ✅ | 未联调 |
| 18 | POST | `/api/user/passkey/login/finish` | `AuthParts.tsx:208` | 免用户名 Passkey 登录完成 | ✅ | 未联调 |
| 19 | GET | `/api/oauth/wechat` | `AuthParts.tsx:127`、`OAuthCallback.tsx:90` | 微信登录 | ✅ | 未联调 |
| 20 | GET | `/api/oauth/telegram/login` | `AuthParts.tsx:164` | Telegram 组件登录 | ✅ | 未联调 |
| 21 | GET | `/api/reset_password` | `ForgotPassword.tsx:26` | 发送重置邮件（`turnstile`） | ✅ | 未联调 |
| 22 | POST | `/api/user/reset` | `ResetConfirm.tsx:24` | 用邮件 token 重置 | ✅（body 未逐项比对） | 未联调 |
| 23 | GET | `/api/verification` | `SignUp.tsx:40` | 注册验证码（`turnstile`） | ✅ | 未联调 |
| 24 | POST | `/api/user/register` | `SignUp.tsx:57` | 注册（`?turnstile=`） | ✅ | 未联调 |
| 25 | POST | `/api/setup` | `pages/public/Setup.tsx:38-39` | 提交初始化；root 已初始化时只发 `{SelfUseModeEnabled, DemoSiteEnabled}` | ✅ 对齐原版 `buildSetupPayload` | 未联调 |

#### 公共页（`pages/public/*`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 26 | GET | `/api/home_page_content` | `Home.tsx:41` | 首页内容 | ✅ | 未联调 |
| 27 | GET | `/api/pricing` | `Home.tsx:11`、`Pricing.tsx:30`、`PricingDetail.tsx:183` | 模型定价 | ✅ | 未联调 |
| 28 | GET | `/api/about` | `Legal.tsx:7` | 关于 | ✅ | 未联调 |
| 29 | GET | `/api/privacy-policy` | `Legal.tsx:8` | 隐私政策 | ✅ | 未联调 |
| 30 | GET | `/api/user-agreement` | `Legal.tsx:9` | 用户协议 | ✅ | 未联调 |
| 31 | GET | `/api/rankings` | `Rankings.tsx:40` | 排行 | ✅ | 未联调 |
| 32 | GET | `/api/perf-metrics/summary` | `Pricing.tsx:59` | 定价页性能摘要（`hours`、重复 `recent_model`） | ⚠️ 路径与参数一致；**响应结构为推断** | 未联调 |
| 33 | GET | `/api/perf-metrics` | `PricingDetail.tsx:97` | 单模型性能（`model`、`hours`） | ⚠️ 同上，响应结构为推断 | 未联调 |

#### 仪表盘与日志（`pages/console/*`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 34 | GET | `/api/uptime/status` | `Dashboard.tsx:52` | Uptime Kuma | ✅ | 未联调 |
| 35 | GET | `/api/data/` | `DashboardModels.tsx:27` | 全站用量（管理员，时间戳参数） | ✅ | 未联调 |
| 36 | GET | `/api/data/self` | `DashboardModels.tsx:27` | 个人用量 | ✅ | 未联调 |
| 37 | GET | `/api/data/flow` | `DashboardFlow.tsx:53` | 全站流量 | ✅ | 未联调 |
| 38 | GET | `/api/data/flow/self` | `DashboardFlow.tsx:53` | 个人流量 | ✅ | 未联调 |
| 39 | GET | `/api/data/perf-metrics/summary` | `DashboardShared.tsx:125` | 仪表盘性能摘要 | ⚠️ 路径参数一致；**响应结构为推断** | 未联调 |
| 40 | GET | `/api/data/users` | `DashboardUsers.tsx:23` | 用户用量排行（时间戳） | ✅ | 未联调 |
| 41 | GET | `/api/log/` | `UsageLogs.tsx:48` | 全站日志 | ✅ | 未联调 |
| 42 | GET | `/api/log/self` | `UsageLogs.tsx:48` | 个人日志 | ✅ | 未联调 |
| 43 | GET | `/api/log/stat` | `UsageLogs.tsx:50` | 全站统计 | ✅ | 未联调 |
| 44 | GET | `/api/log/self/stat` | `UsageLogs.tsx:50` | 个人统计 | ✅ | 未联调 |
| 45 | GET | `/api/log/export` | `UsageLogDialogs.tsx:214` | 全站导出（NDJSON 流，直接 fetch） | ✅（无 401 刷新重放，见 §4.2） | 未联调 |
| 46 | GET | `/api/log/self/export` | `UsageLogDialogs.tsx:214` | 个人导出 | ✅（同上） | 未联调 |
| 47 | GET | `/api/log/channel_affinity_usage_cache` | `UsageLogDialogs.tsx:106` | 渠道亲和命中详情 | ✅ | 未联调 |
| 48 | GET | `/api/user/:id` | `UsageLogDialogs.tsx:86` | 日志中的用户详情 | ✅ | 未联调 |
| 49 | GET | `/api/mj` | `UsageTaskLogs.tsx:35` | 绘图任务（管理员） | ✅（与原版同为无尾斜杠写法） | 未联调 |
| 50 | GET | `/api/mj/self` | `UsageTaskLogs.tsx:35` | 个人绘图任务 | ✅ | 未联调 |
| 51 | GET | `/api/task` | `UsageTaskLogs.tsx:35` | 异步任务（管理员） | ✅ | 未联调 |
| 52 | GET | `/api/task/self` | `UsageTaskLogs.tsx:35` | 个人任务 | ✅ | 未联调 |
| 53 | GET | `/api/task/:task_id/artifacts` | `UsageTaskLogs.tsx:51` | 任务产物 | ✅ | 未联调 |
| 54 | GET | `/api/audit` | `AuditLogs.tsx:24` | 审计日志（管理员） | ✅ | 未联调 |
| 55 | GET | `/api/audit/self` | `AuditLogs.tsx:24` | 个人审计 | ✅ | 未联调 |

#### 令牌（`Keys.tsx`、`KeysCCSwitch.tsx`、`ChatPreset.tsx`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 56 | GET | `/api/token/` | `Keys.tsx:21`、`ChatPreset.tsx:82` | 列表（`p,size`） | ✅ | 未联调 |
| 57 | GET | `/api/token/search` | `Keys.tsx:21` | 搜索（`keyword,token`） | ✅ | 未联调 |
| 58 | PUT | `/api/token/?status_only=true` | `Keys.tsx:32`、`:35` | 启停 | ✅ | 未联调 |
| 59 | DELETE | `/api/token/:id/` | `Keys.tsx:33` | 删除 | ✅ | 未联调 |
| 60 | POST | `/api/token/batch` | `Keys.tsx:34` | 批量删除 | ✅ | 未联调 |
| 61 | POST | `/api/token/:id/key` | `Keys.tsx:37`、`KeysCCSwitch.tsx:47`、`ChatPreset.tsx:86` | 取完整密钥 | ✅ | 未联调 |
| 62 | POST | `/api/token/` | `Keys.tsx:132` | 新建 | ✅ | 未联调 |
| 63 | PUT | `/api/token/` | `Keys.tsx:132` | 编辑 | ✅ | 未联调 |
| 64 | GET | `/api/token/auto-groups` | `Keys.tsx:98` | 自动分组配置 | ✅ | 未联调 |
| 65 | GET | `/api/user/self/groups` | `Keys.tsx:22`、`:95`、`Playground.tsx:210` | 可用分组 | ✅ | 未联调 |
| 66 | GET | `/api/user/models` | `Keys.tsx:96`、`KeysCCSwitch.tsx:33`、`Playground.tsx:211` | 可用模型 | ✅ | 未联调 |

#### 钱包与订阅（`Wallet.tsx`、`WalletPay.tsx`、`WalletSubs.tsx`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 67 | GET | `/api/user/topup/info` | `Wallet.tsx:15` | 充值配置 | ✅ | 未联调 |
| 68 | GET | `/api/user/aff` | `Wallet.tsx:16` | 邀请码 | ✅ | 未联调 |
| 69 | POST | `/api/user/topup` | `Wallet.tsx:42` | 兑换码 `{key}` | ✅ | 未联调 |
| 70 | POST | `/api/user/aff_transfer` | `Wallet.tsx:122` | 邀请额度划转 `{quota}` | ✅ | 未联调 |
| 71 | GET | `/api/user/topup/self` | `Wallet.tsx:142` | 充值记录 | ✅ | 未联调 |
| 72 | POST | `/api/user/amount` | `WalletPay.tsx:73` | 易支付应付金额 | ✅ | 未联调 |
| 73 | POST | `/api/user/stripe/amount` | `WalletPay.tsx:73` | Stripe 应付金额 | ✅ | 未联调 |
| 74 | POST | `/api/user/waffo/amount` | `WalletPay.tsx:73` | Waffo 应付金额 | ✅ | 未联调 |
| 75 | POST | `/api/user/waffo-pancake/amount` | `WalletPay.tsx:73` | Pancake 应付金额 | ✅ | 未联调 |
| 76 | POST | `/api/user/pay` | `WalletPay.tsx:105` | 易支付下单 | ✅ | 未联调 |
| 77 | POST | `/api/user/stripe/pay` | `WalletPay.tsx:83` | Stripe 下单 | ✅ | 未联调 |
| 78 | POST | `/api/user/waffo/pay` | `WalletPay.tsx:90` | Waffo 下单（`pay_method_index`） | ✅ | 未联调 |
| 79 | POST | `/api/user/waffo-pancake/pay` | `WalletPay.tsx:96` | Pancake 下单 | ✅ | 未联调 |
| 80 | POST | `/api/user/creem/pay` | `WalletPay.tsx:115` | Creem 下单（`product_id`） | ✅ | 未联调 |
| 81 | GET | `/api/subscription/plans` | `WalletSubs.tsx:33` | 公开套餐 | ✅ | 未联调 |
| 82 | GET | `/api/subscription/self` | `WalletSubs.tsx:34` | 我的订阅 | ✅ | 未联调 |
| 83 | PUT | `/api/subscription/self/preference` | `WalletSubs.tsx:46` | 扣费偏好 | ✅ | 未联调 |
| 84 | POST | `/api/subscription/balance/pay` | `WalletSubs.tsx:123-124` | 余额购买 | ✅ | 未联调 |
| 85 | POST | `/api/subscription/epay/pay` | 同上 | 易支付购买（含 `payment_method`） | ✅ | 未联调 |
| 86 | POST | `/api/subscription/stripe/pay` | 同上 | Stripe 购买 | ✅ | 未联调 |
| 87 | POST | `/api/subscription/creem/pay` | 同上 | Creem 购买 | ✅ | 未联调 |
| 88 | POST | `/api/subscription/waffo-pancake/pay` | 同上 | Pancake 购买 | ✅ | 未联调 |

#### 个人资料与安全（`Profile.tsx`、`Security*.tsx`、`userSettings.ts`）

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 89 | PUT | `/api/user/self` | `Profile.tsx:39`（昵称）、`Security.tsx:113`（密码 🔐） | 更新资料 / 改密码 | ✅ | 未联调 |
| 90 | GET | `/api/user/checkin` | `Profile.tsx:94` | 签到状态 | ✅ | 未联调 |
| 91 | POST | `/api/user/checkin` | `Profile.tsx:108` | 签到（`?turnstile=`） | ✅ | 未联调 |
| 92 | PUT | `/api/user/setting` | `userSettings.ts:15` | 用户设置（先读后合并） | ✅ | 未联调 |
| 93 | GET | `/api/user/sessions` | `Security.tsx:27` | 会话列表 | ✅ | 未联调 |
| 94 | POST | `/api/user/sessions/revoke-others` | `Security.tsx:59` | 退出其他设备 | ✅ | 未联调 |
| 95 | DELETE | `/api/user/sessions/:sid` | `Security.tsx:62` | 退出指定会话 | ✅ | 未联调 |
| 96 | DELETE | `/api/user/self` | `Security.tsx:36` | 注销 🔐 | ✅ | 未联调 |
| 97 | GET | `/api/user/oauth/bindings` | `SecurityBindings.tsx:32` | 自定义 OAuth 绑定（`CustomOAuthBinding[]`） | ✅ | 未联调 |
| 98 | DELETE | `/api/user/oauth/bindings/:provider_id` | `SecurityBindings.tsx:65` | 解绑 🔐 | ✅ | 未联调 |
| 99 | POST | `/api/oauth/email/bind/start` | `SecurityBindings.tsx:125` | 邮箱绑定开始 `{email}` 🔐 | ✅ | 未联调 |
| 100 | POST | `/api/oauth/email/bind` | `SecurityBindings.tsx:135` | 邮箱绑定确认（singleUse） | ✅ | 未联调 |
| 101 | POST | `/api/oauth/email/bind/resend` | `SecurityBindings.tsx:142` | 重发验证码（singleUse） | ✅ | 未联调 |
| 102 | POST | `/api/oauth/wechat/bind` | `SecurityBindings.tsx:179` | 微信绑定 🔐 | ✅ | 未联调 |
| 103 | POST | `/api/oauth/telegram/bind/start` | `SecurityBindings.tsx:208` | Telegram 绑定开始 | ✅ | 未联调 |
| 104 | GET | `/api/user/passkey` | `SecurityPasskey.tsx:26` | Passkey 状态 | ✅ | 未联调 |
| 105 | POST | `/api/user/passkey/register/begin` | `SecurityPasskey.tsx:39` | 注册开始 🔐 | ✅ | 未联调 |
| 106 | POST | `/api/user/passkey/register/finish` | `SecurityPasskey.tsx:42` | 注册完成（singleUse） | ✅ | 未联调 |
| 107 | DELETE | `/api/user/passkey` | `SecurityPasskey.tsx:54` | 移除 🔐 | ✅ | 未联调 |
| 108 | GET | `/api/user/access_tokens` | `SecurityTokens.tsx:36` | 访问令牌（`{items,legacy}`） | ✅ | 未联调 |
| 109 | GET | `/api/user/access_tokens/catalog` | `SecurityTokens.tsx:37` | 权限目录 | ✅ | 未联调 |
| 110 | POST | `/api/user/access_tokens` | `SecurityTokens.tsx:127` | 创建 `{name,scopes,expires_at}` 🔐 | ✅ | 未联调 |
| 111 | PATCH | `/api/user/access_tokens/:id` | `SecurityTokens.tsx:167-168` | 改名 / 改权限（改权限时 🔐） | ✅ | 未联调 |
| 112 | DELETE | `/api/user/access_tokens/:id` | `SecurityTokens.tsx:52` | 吊销 🔐 | ✅ | 未联调 |
| 113 | DELETE | `/api/user/access_tokens/legacy` | `SecurityTokens.tsx:52` | 吊销旧令牌 🔐 | ✅ | 未联调 |
| 114 | GET | `/api/user/2fa/status` | `SecurityTwoFA.tsx:59` | 2FA 状态 | ✅ | 未联调 |
| 115 | POST | `/api/user/2fa/setup` | `SecurityTwoFA.tsx:70` | 开始启用 🔐 | ✅ | 未联调 |
| 116 | POST | `/api/user/2fa/enable` | `SecurityTwoFA.tsx:108` | 确认启用（singleUse） | ✅ | 未联调 |
| 117 | POST | `/api/user/2fa/backup_codes` | `SecurityTwoFA.tsx:159` | 重新生成备用码 🔐 | ✅ | 未联调 |
| 118 | POST | `/api/user/2fa/disable` | `SecurityTwoFA.tsx:191` | 关闭 🔐 | ✅ | 未联调 |

#### 操练场

| # | 方法 | 路径 | 调用方 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| 119 | POST | `/pg/chat/completions` | `Playground.tsx:132-180` | 聊天补全；`stream:true` 读 SSE，`[DONE]` 结束，401 单次刷新重放 | ✅ `relay-router.go` playgroundRouter（UserAuth + Distribute） | 未联调 |

Core 小计：✅ 116，⚠️ 3（#32、#33、#39，均为 perf-metrics 响应结构推断）。

### 2.2 admin 模块（`modules/admin/api.ts` + `ops-live.ts`，共 123 行）

请求链：页面 → `useAdmin().api`（`context.tsx:89-112`）→ `createLiveApi(coreHttp, forwardProof)` → `coreHttp`（`context.tsx:46-53`，透传 headers / `singleUseAuthorization`，带 body 的 DELETE 走 `deleteBody`）→ Core `api()`。`unwrap()` 对 `success:false` 抛错（`api.ts:294-301`）；`withProof()` 先调 `requestProof` 再带 `X-Security-Proof` 发送（`api.ts:363-367`）。`ops-live.ts` 的 `top()` 用于结果在包络顶层的接口，`success!==true` 抛错（`ops-live.ts:131-135`）。行号：无前缀为 `api.ts`，`o:` 为 `ops-live.ts`。

| # | 方法 | 路径 | 位置 | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| A1 | GET | `/api/data/users` | `:372` | 用户用量分析（`start_timestamp/end_timestamp`） | ✅ | 未联调 |
| A2 | GET | `/api/group/` | `:378` | 分组 | ✅ | 未联调 |
| A3 | GET | `/api/channel/` | `:387` | 渠道列表（`sort_by/sort_order`） | ✅ | 未联调 |
| A4 | GET | `/api/channel/search` | `:387` | 渠道搜索 | ✅ | 未联调 |
| A5 | PUT | `/api/channel/` | `:414`、`:444`、`o:143` | 编辑 / 优先级 / 模型列表（密钥留空不提交） | ✅ | 未联调 |
| A6 | POST | `/api/channel/` | `:420` | 新建 `{mode,multi_key_mode,channel}` | ✅ | 未联调 |
| A7 | POST | `/api/channel/copy/:id` | `:424` | 复制 | ✅ | 未联调 |
| A8 | GET | `/api/channel/:id` | `:425` | 详情 | ✅ | 未联调 |
| A9 | POST | `/api/channel/batch` | `:427` | 批量删除 | ✅ | 未联调 |
| A10 | POST | `/api/channel/status/batch` | `:428` | 批量启停 | ✅ 抽查 | 未联调 |
| A11 | POST | `/api/channel/batch/tag` | `:429` | 批量标签 | ✅ 抽查 | 未联调 |
| A12 | GET | `/api/channel/test/:id` | `:432` | 上游测试 | ✅ 抽查 | 未联调 |
| A13 | GET | `/api/channel/update_balance/:id` | `:440` | 单个余额 | ✅ 抽查 | 未联调 |
| A14 | GET | `/api/channel/priority/order` | `:445` | 优先级顺序 | ✅ | 未联调 |
| A15 | POST | `/api/channel/priority/reorder` | `:446` | 调整优先级 | ✅ | 未联调 |
| A16 | GET | `/api/channel/fetch_models/:id` | `:450` | 按渠道拉模型 | ✅ | 未联调 |
| A17 | POST | `/api/channel/fetch_models` | `:451` | 按表单拉模型 | ✅ | 未联调 |
| A18 | POST | `/api/channel/:id/plugin_login` | `:455` | 插件登录开始 | ✅ | 未联调 |
| A19 | POST | `/api/channel/:id/plugin_login/continue` | `:457` | 插件登录继续 | ✅ | 未联调 |
| A20 | POST | `/api/channel/plugin_login/callback` | `:459`（`pages/PluginCallbackGate.tsx`） | 插件 OAuth 回调 `{plugin,params}` | ✅ 抽查 | 未联调 |
| A21 | GET | `/api/models/` | `:466` | 模型列表 | ✅ | 未联调 |
| A22 | GET | `/api/models/search` | `:466` | 模型搜索 | ✅ | 未联调 |
| A23 | POST | `/api/models/` | `:480` | 新建模型 | ✅ | 未联调 |
| A24 | PUT | `/api/models/` | `:480`、`:483`（`?status_only=true`） | 编辑 / 启停 | ✅ | 未联调 |
| A25 | POST | `/api/models/delete` | `:485` | 批量删除 | ✅ | 未联调 |
| A26 | GET | `/api/models/sync_upstream/preview` | `:490`、`o:204` | 同步预览 | ✅ | 未联调 |
| A27 | POST | `/api/models/sync_upstream` | `:496`、`o:213` | 执行同步 | ✅ | 未联调 |
| A28 | GET | `/api/models/missing` | `:502` | 未登记模型 | ✅ | 未联调 |
| A29 | GET | `/api/vendors/` | `:506` | 供应商列表 | ✅ | 未联调 |
| A30 | GET | `/api/vendors/search` | `:506` | 供应商搜索 | ✅ | 未联调 |
| A31 | POST | `/api/vendors/` | `:513` | 新建供应商 | ✅ | 未联调 |
| A32 | PUT | `/api/vendors/` | `:513` | 编辑供应商 | ✅ | 未联调 |
| A33 | DELETE | `/api/vendors/:id` | `:516` | 删除供应商 | ✅ | 未联调 |
| A34 | GET | `/api/deployments/settings` | `:519` | 部署开关 | ✅ | 未联调 |
| A35 | GET | `/api/deployments/hardware-types` | `:525` | 硬件类型 | ✅ | 未联调 |
| A36 | GET | `/api/deployments/available-replicas` | `:531` | 可用位置 | ✅ | 未联调 |
| A37 | GET | `/api/deployments/` | `:543` | 部署列表 | ✅ | 未联调 |
| A38 | GET | `/api/deployments/search` | `:543` | 部署搜索 | ✅ | 未联调 |
| A39 | POST | `/api/deployments/` | `:548` | 新建部署 | ✅ | 未联调 |
| A40 | PUT | `/api/deployments/:id/name` | `:555` | 改名 | ✅ | 未联调 |
| A41 | POST | `/api/deployments/:id/extend` | `:556` | 续期 | ✅ | 未联调 |
| A42 | PUT | `/api/deployments/:id` | `:559` | 改配置 | ✅ | 未联调 |
| A43 | DELETE | `/api/deployments/:id` | `:565` | 删除部署 | ✅ | 未联调 |
| A44 | GET | `/api/user/` | `:572` | 用户列表 | ✅ | 未联调 |
| A45 | GET | `/api/user/search` | `:572` | 用户搜索 | ✅ | 未联调 |
| A46 | PUT | `/api/user/` | `:584`、`:586` | 编辑用户（改密码时 🔐 `admin.user.update`） | ✅ | 未联调 |
| A47 | POST | `/api/user/` | `:591-592` | 新建用户（role≥10 时 🔐 `admin.user.create`） | ✅ | 未联调 |
| A48 | DELETE | `/api/user/:id/` | `:595` | 删除用户 🔐 `admin.user.delete` | ✅ | 未联调 |
| A49 | DELETE | `/api/user/:id/2fa` | `:596` | 重置 2FA 🔐 | ✅ | 未联调 |
| A50 | DELETE | `/api/user/:id/reset_passkey` | `:597` | 重置 Passkey 🔐 | ✅ | 未联调 |
| A51 | POST | `/api/user/manage` | `:598`、`:602` | 启停/升降级 🔐 `admin.user.manage`；调额度 `add_quota` 不需 proof | ✅ | 未联调 |
| A52 | DELETE | `/api/user/:id/bindings/:binding_type` | `:600-601` | 清除内置绑定 🔐 | ✅ | 未联调 |
| A53 | GET | `/api/user/:id` | `:604` | 用户详情（含 `admin_permissions`） | ✅ | 未联调 |
| A54 | GET | `/api/authz/catalog` | `:609` | 管理权限矩阵 | ✅ | 未联调 |
| A55 | GET | `/api/user/:id/oauth/bindings` | `:612` | 用户自定义 OAuth 绑定 | ✅ | 未联调 |
| A56 | DELETE | `/api/user/:id/oauth/bindings/:provider_id` | `:613-614` | 解绑 🔐 `admin.user.binding.clear` | ✅ | 未联调 |
| A57 | GET | `/api/redemption/` | `:618` | 兑换码列表（立即掩码） | ✅ | 未联调 |
| A58 | GET | `/api/redemption/search` | `:618` | 兑换码搜索 | ✅ | 未联调 |
| A59 | POST | `/api/redemption/` | `:621` | 批量生成 | ✅ | 未联调 |
| A60 | PUT | `/api/redemption/` | `:622`、`:624` | 编辑 / 启停 | ✅ | 未联调 |
| A61 | DELETE | `/api/redemption/:id/` | `:627` | 删除单个 | ✅ | 未联调 |
| A62 | POST | `/api/redemption/batch` | `:628` | 批量删除 | ✅ | 未联调 |
| A63 | DELETE | `/api/redemption/invalid` | `:631` | 清理失效 | ✅ | 未联调 |
| A64 | GET | `/api/subscription/admin/plans` | `:633` | 套餐列表 | ✅ | 未联调 |
| A65 | POST | `/api/subscription/admin/plans` | `:639` | 新建套餐 | ✅ | 未联调 |
| A66 | PUT | `/api/subscription/admin/plans/:id` | `:638` | 编辑套餐 | ✅ | 未联调 |
| A67 | PATCH | `/api/subscription/admin/plans/:id` | `:641` | 启停套餐 | ✅ | 未联调 |
| A68 | POST | `/api/subscription/admin/plans/:id/subscriptions/reset` | `:643` | 按套餐重置周期 | ✅ | 未联调 |
| A69 | GET | `/api/subscription/admin/users/:id/subscriptions` | `:646` | 用户订阅 | ✅ | 未联调 |
| A70 | POST | `/api/subscription/admin/user_subscriptions/:id/invalidate` | `:649` | 作废订阅 | ✅ | 未联调 |
| A71 | POST | `/api/subscription/admin/users/:id/subscriptions` | `:650` | 发放订阅 | ✅ | 未联调 |
| A72 | DELETE | `/api/subscription/admin/user_subscriptions/:id` | `:651` | 删除用户订阅 | ✅ | 未联调 |
| A73 | POST | `/api/subscription/admin/users/:id/subscriptions/reset` | `:653` | 按用户重置周期 | ✅ | 未联调 |
| A74 | GET | `/api/system-info/instances` | `:695` | 实例列表 | ✅ | 未联调 |
| A75 | GET | `/api/system-info/sync` | `:697` | 节点同步 | ✅ | 未联调 |
| A76 | DELETE | `/api/system-info/stale-instances` | `:700` | 清理离线实例 | ✅ | 未联调 |
| A77 | DELETE | `/api/system-info/instances/:node_name` | `:701` | 删除单个实例 | ✅ | 未联调 |
| A78 | GET | `/api/system-task/list` | `:705` | 任务历史（顶层 `total`） | ✅ | 未联调 |
| A79 | DELETE | `/api/system-task/history` | `:712` | 清理任务历史 | ✅ | 未联调 |
| A80 | GET | `/api/option/` | `:715`、`o:220` | 读 `TaskPluginEnabled` / 模型广场排序 | ✅ | 未联调 |
| A81 | PUT | `/api/option/` | `:718`、`o:226` | 写上述选项 | ✅ | 未联调 |
| A82 | GET | `/api/plugin/task` | `:719` | 任务插件列表 | ✅ | 未联调 |
| A83 | GET | `/api/plugin/task/:key` | `:720` | 插件详情 | ✅ | 未联调 |
| A84 | GET | `/api/plugin/task/:key/versions` | `:721` | 版本列表 | ✅ | 未联调 |
| A85 | POST | `/api/plugin/task` | `:722`、`:744` | 上传 / 市场安装（先校验 sha256） | ✅ | 未联调 |
| A86 | POST | `/api/plugin/task/:key/status` | `:724` | 启停插件 | ✅ | 未联调 |
| A87 | POST | `/api/plugin/task/:key/activate` | `:725` | 切换版本 | ✅ | 未联调 |
| A88 | DELETE | `/api/plugin/task/:key/versions/:version` | `:726` | 删除版本 | ✅ | 未联调 |
| A89 | GET | `/api/plugin/task/marketplace/sources` | `:727` | 市场源 | ✅ | 未联调 |
| A90 | PUT | `/api/plugin/task/marketplace/sources` | `:728` | 保存市场源 | ✅ | 未联调 |
| A91 | POST | `/api/plugin/task/:key/dryrun` | `:768` | 插件钩子试运行 | ✅ | 未联调 |
| A92 | GET | `/api/task_plugin_options` | `:749` | 请求插件选项 | ✅ | 未联调 |
| A93 | GET | `/api/channel/models_enabled` | `:750` | 已启用模型 | ✅ | 未联调 |
| A94 | GET | `/api/request_plugin/instances` | `:751` | 请求处理实例 | ✅ | 未联调 |
| A95 | PUT | `/api/request_plugin/instances` | `:752` | 保存实例 | ✅ | 未联调 |
| A96 | POST | `/api/request_plugin/dry_run` | `:753` | 请求处理试运行 | ✅ | 未联调 |
| A97 | POST | `/api/channel/multi_key/manage` | `o:140` | 多 Key 状态 / 启停 / 删除 | ✅ | 未联调 |
| A98 | GET | `/api/channel/update_balance` | `o:145` | 全部余额更新（后台任务） | ✅ | 未联调 |
| A99 | GET | `/api/channel/update_balance/task/:task_id` | `o:150` | 余额任务进度 | ✅ | 未联调 |
| A100 | GET | `/api/channel/:id/codex/usage` | `o:171` | Codex 用量 | ✅ | 未联调 |
| A101 | GET | `/api/channel/:id/codex/usage/reset-credits` | `o:172` | Codex 重置额度 | ✅ | 未联调 |
| A102 | POST | `/api/channel/:id/codex/usage/reset` | `o:173` | 重置 Codex 用量 | ✅ | 未联调 |
| A103 | POST | `/api/channel/:id/codex/refresh` | `o:174` | 刷新 Codex 凭据 | ✅ | 未联调 |
| A104 | GET | `/api/channel/ollama/version/:id` | `o:175` | Ollama 版本 | ✅ | 未联调 |
| A105 | POST | `/api/channel/ollama/pull` | `o:176` | Ollama 拉取模型 | ✅ | 未联调 |
| A106 | DELETE | `/api/channel/ollama/delete` | `o:178` | Ollama 删除模型，JSON body `{channel_id,model_name}`（`deleteBody`） | ✅ 已修复，live 已启用 | 未联调 |
| A107 | POST | `/api/channel/upstream_updates/detect` | `o:180` | 检测上游模型变化 | ✅ | 未联调 |
| A108 | POST | `/api/channel/upstream_updates/apply` | `o:184` | 应用变化 | ✅ | 未联调 |
| A109 | POST | `/api/channel/upstream_updates/detect_all` | `o:187` | 全部检测 | ✅ | 未联调 |
| A110 | POST | `/api/channel/upstream_updates/apply_all` | `o:189` | 全部应用 | ✅ | 未联调 |
| A111 | GET | `/api/channel/:id/vllm/status` | `o:193` | vLLM 推理状态 | ✅ | 未联调 |
| A112 | GET | `/api/channel/:id/sglang/status` | `o:193` | SGLang 推理状态 | ✅ | 未联调 |
| A113 | POST | `/api/channel/:id/key` | `o:201` | 查看渠道密钥 🔐 `channel.key.read`（RootAuth + SecureVerificationRequired） | ✅ | 未联调 |
| A114 | GET | `/api/models/square_usage` | `o:217` | 模型广场用量 | ✅ | 未联调 |
| A115 | GET | `/api/prefill_group/` | `o:229` | 预填分组 | ✅ | 未联调 |
| A116 | POST | `/api/prefill_group/` | `o:234` | 新建预填分组 | ✅ | 未联调 |
| A117 | PUT | `/api/prefill_group/` | `o:234` | 编辑预填分组 | ✅ | 未联调 |
| A118 | DELETE | `/api/prefill_group/:id` | `o:236` | 删除预填分组 | ✅ | 未联调 |
| A119 | POST | `/api/vendors/operations/preview` | `o:238` | 供应商合并/迁移预览 | ✅ | 未联调 |
| A120 | POST | `/api/vendors/operations` | `o:247` | 执行供应商操作 | ✅ | 未联调 |
| A121 | GET | `/api/deployments/:id` | `o:250` | 部署详情 | ✅ | 未联调 |
| A122 | GET | `/api/deployments/:id/containers` | `o:252` | 容器列表 | ✅ | 未联调 |
| A123 | GET | `/api/deployments/:id/logs` | `o:256` | 容器日志 | ✅ | 未联调 |

admin 小计：✅ 123。

live 下**不发请求、直接拒绝**的 admin 方法（rc.52 无对应接口）：`reorderVendors`（`api.ts:517`）、`stopDeployment`（`:564`）、`deletePlan`（`:642`）、`listUserSubscriptions`（`:644`）、`runHistory` / `clearRunHistory`（`:746-747`）。

外部请求（非 KBQ 后端，仅 live）：`fetchExternal()` 只允许 `https://`、`credentials:'omit'`，用于插件 URL 导入与市场索引/源码（`api.ts:671-680`、`:723`、`:731`、`:738`）；`fetchMarketplaceDocument()` 不跟随重定向、无 referrer、256 KB 上限（`:754-767`）。

### 2.3 settings 模块（`modules/settings/api.ts` + `schema.ts`，共 30 行）

请求链：`createLiveAdapter()` → `call()` / `rawCall()` / `paymentCall()` → 注入的 transport（Core `api()`，`pages/settings/Settings.tsx:16-18`）。`call()` 要求 `success===true`（`api.ts:142`）；`paymentCall()` 处理支付类接口 `{message:'success'|'error', data}` 无 `success` 字段的包络（`:176-192`）。

| # | 方法 | 路径 | 位置 `api.ts` | 用途 | 核对 | 联调 |
|---|---|---|---|---|---|---|
| S1 | GET | `/api/option/` | `:219` | 读全部选项（密钥键只记状态） | ✅ | 未联调 |
| S2 | PUT | `/api/option/` | `:223` | 单键写入 | ✅（请求策略仍逐键写，见 §4.2） | 未联调 |
| S3 | PUT | `/api/option/passkey/domains` | `:226` | Passkey 域名两段式 | ✅ | 未联调 |
| S4 | POST | `/api/option/payment_compliance` | `:233` | 支付合规确认 | ✅ | 未联调 |
| S5 | GET | `/api/custom-oauth-provider/` | `:236` | 自定义 OAuth 列表 | ✅ | 未联调 |
| S6 | POST | `/api/custom-oauth-provider/` | `:250` | 新建 | ✅ | 未联调 |
| S7 | PUT | `/api/custom-oauth-provider/:id` | `:247` | 更新（secret 留空不提交） | ✅ | 未联调 |
| S8 | DELETE | `/api/custom-oauth-provider/:id` | `:255` | 删除 | ✅ | 未联调 |
| S9 | POST | `/api/custom-oauth-provider/discovery` | `:258` | 后端代取 well-known | ✅ | 未联调 |
| S10 | GET | `/api/ratio_sync/channels` | `:264` | 可同步渠道 | ✅ | 未联调 |
| S11 | POST | `/api/ratio_sync/fetch` | `:268` | 拉取上游倍率 | ✅ | 未联调 |
| S12 | GET | `/api/option/channel_affinity_cache` | `:272` | 亲和缓存统计 | ✅ | 未联调 |
| S13 | DELETE | `/api/option/channel_affinity_cache` | `:284` | `?all=true` / `?rule_name=` | ✅ 抽查 | 未联调 |
| S14 | POST | `/api/system-task/log-cleanup` | `:291` | `?target_timestamp=` | ✅ 抽查 | 未联调 |
| S15 | GET | `/api/system-task/:task_id` | `:294` | 任务进度 | ✅ | 未联调 |
| S16 | GET | `/api/system-task/current` | `:297` | `?type=log_cleanup` | ✅ | 未联调 |
| S17 | GET | `/api/performance/logs` | `:301` | 日志文件信息 | ✅（路由；原版前端参数未逐项比对） | 未联调 |
| S18 | DELETE | `/api/performance/logs` | `:304` | `?mode=&value=` | ✅（同上） | 未联调 |
| S19 | GET | `/api/performance/stats` | `:308` | 性能统计 | ✅ | 未联调 |
| S20 | DELETE | `/api/performance/disk_cache` | `:311` | 清磁盘缓存 | ✅ | 未联调 |
| S21 | POST | `/api/performance/reset_stats` | `:314` | 重置统计 | ✅ | 未联调 |
| S22 | POST | `/api/performance/gc` | `:317` | 强制 GC | ✅ | 未联调 |
| S23 | GET | `/api/option/model_pricing` | `:364` | 定价快照（`entries/options/empty_version`） | ✅ | 未联调 |
| S24 | PATCH | `/api/option/model_pricing` | `:372` | 版本化保存 `{changes}`，409 冲突提示重新加载 | ✅ 抽查 | 未联调 |
| S25 | GET | `/api/option/model_pricing/issues` | `:380` | 定价问题 | ✅ | 未联调 |
| S26 | GET | `/api/channel/models_enabled` | `:384` | 未定价模型来源 | ✅ | 未联调 |
| S27 | GET | `/api/option/waffo-pancake/catalog` | `:387-395` | 读商户店铺/商品；凭据在 **query**（与原版一致，见 §4.2） | ✅ | 未联调 |
| S28 | POST | `/api/option/waffo-pancake/pair` | `:397` | 创建店铺与商品 | ✅ | 未联调 |
| S29 | POST | `/api/option/waffo-pancake/save` | `:404` | 保存 Pancake 配置 | ✅ | 未联调 |
| S30 | POST | `/api/deployments/settings/test-connection` | `:412-416` | io.net 连接测试 `{api_key?}`（留空用已保存 Key）→ `{hardware_count,total_available}` | ✅（rc.52 router：deploymentsRoute，AdminAuth；原版 `features/models/api.ts` 同端点） | 未联调 |

settings 小计：✅ 30。`schema.ts` 中另有未被 adapter 使用的条目：`requestPolicy` PATCH（`:87`）、`testEmail`（`:77`，rc.52 无此端点，live/demo 都诚实拒绝，`api.ts:286`）；`updateCheck`（`:88`）是外部 GitHub 地址。

---

## 3. 安全项

### 3.1 Bearer 只在内存

- access token、过期时间、会话 sid 是 `lib/api.ts` 的模块级变量（`:32-34`），只经 `setAccessToken()` / `acceptAuthBundle()` 写入（`:36-47`），`getAccessToken()` 只读（`:49`，供 Playground SSE 与日志导出使用）。登录写入见 `lib/session.ts:42-46`；退出在服务端确认后由 `clearSession()` 置空（`:67-78`）。
- 不写任何持久存储：本次 grep 的 `localStorage/sessionStorage.setItem` 中没有 token。持久化的只有模式、主题、语言、邀请码、仪表盘面板、Playground 记录、演示数据、Passkey RP ID 提示（`lib/secure-verification.ts:114-115`，仅作提示，不授权）。

### 3.2 401 单次刷新（已改为全局单飞）

- `refreshSession()` 在模块内共享同一个 Promise，并在支持时用 `navigator.locks.request('kbq:auth-refresh')` 跨标签页串行（`lib/api.ts:129-139`）。`refreshOnce()` 带 `X-Auth-Session`，遇 409 `AUTH_REFRESH_RACE` 按 150/400ms 重试，409 `AUTH_SESSION_MISMATCH` 去掉 sid 再试；401 和其他 4xx（429 除外）视为已退出，5xx/429/网络错误保留当前 token（`:108-127`）。
- 普通请求 401 后刷新一次并以 `retry=false` 重放（`:94-97`）；携带 proof 的请求不重放，改为发送前 `ensureFreshToken()`（token 缺失或 60 秒内过期就先刷新，`:77-82`、`:85-86`）；退出请求用 `skipAuthRefresh` 跳过刷新（`:28-29`、`:94`）。
- Playground 采用同一策略（`Playground.tsx:100-106`、`:132-141`）。日志导出（`UsageLogDialogs.tsx:147-170`）没有 401 刷新重放。

### 3.3 X-Security-Proof（已实现）

- Core `api(method, path, payload, opts)` 第 4 参支持 `headers`、`singleUseAuthorization`、`signal`、`deleteBody`、`skipAuthRefresh`，`Authorization` 不可覆盖（`lib/api.ts:20-30`、`:88`）。
- 取 proof：`components/SecureVerification.tsx` 提供 `useSecureVerification().requestProof(scope, context)`，挂在 `main.tsx` 的 `SecureVerificationProvider` 下；`lib/secure-verification.ts` 实现 `GET /api/verify/methods` → `POST /api/verify`（session / 2fa / password，密码可加密）、Passkey（`/api/user/passkey/verify/*`）、OAuth 弹窗验证。返回的 proof 必须与 scope、method 匹配且未过期，否则拒绝（`:204-206`）。业务请求用 `proofOptions(proof)` 发送（`:214`）。
- Core 页面 15 个 🔐 请求：改密码 #89、注销 #96、解绑 #98、邮箱绑定 #99、微信绑定 #102、OAuth 绑定 #10、Passkey 注册 #105 / 移除 #107、访问令牌创建 #110 / 改权限 #111 / 吊销 #112 / 旧令牌 #113、2FA 开启 #115 / 备用码 #117 / 关闭 #118。
- admin 9 个 🔐 请求：A46（改密码）、A47（role≥10）、A48、A49、A50、A51（调额度除外）、A52、A56、A113。admin 默认注入 `forwardProof` → Core `requestProof`（`modules/admin/context.tsx:84-105`）；demo 下同样先走验证对话框（`:59-81`）。
- 未核对项：前端 scope 字符串（`lib/secure-verification.ts:17-23`）与 rc.52 `service.VerificationScope*` 常量没有逐项比对。

### 3.4 密钥只写不回显

| 位置 | 实现 |
|---|---|
| settings 选项 | `isSecretKey()` + `SECRET_KEYS`（`modules/settings/schema.ts:8-46`）；`normalizeOptions()` 只记 `configured/empty`（`modules/settings/api.ts:198-212`）；表单只提交非空密钥草稿，保存后清空（`modules/settings/useOptionForm.ts:75`、`:126-137`） |
| 自定义 OAuth | 列表丢弃 `client_secret`，保存时留空不提交（`modules/settings/api.ts:238-252`） |
| Waffo Pancake / io.net | Pancake 私钥只在用户新输入时发送，catalog 按原版放在 query（§4.2）；io.net 连接测试只在填写时带 `api_key`，留空用已保存 Key（`modules/settings/api.ts:412-416`） |
| 渠道密钥 | 编辑时留空不提交（`modules/admin/api.ts:413`）；查看密钥必须经 🔐 `channel.key.read`（A113）；demo 仓库不存密钥，验证后诚实拒绝（`context.tsx:79`）；Core mock 新建/编辑时删除 key（`lib/demo/index.ts:265-266`） |
| 兑换码 | 列表在适配层掩码（`modules/admin/api.ts:343-350`） |
| 部署 | `secret_env_variables`、`registry_secret` 只在填写时提交（`modules/admin/api.ts:551-552`、`:560`） |
| 用户令牌 | 列表无完整 key，需显式 `POST /api/token/:id/key`（与原版一致） |

### 3.5 `success:false` 视为失败

- Core：`call()` 对 `!r.success` 抛 `ApiError`（`lib/api.ts:153-157`）；`useApi()` 把 `success:false` 写入 `error`（`hooks/index.ts:19-20`）；非 2xx 但带 `success` 的包络原样返回给调用方判断，非 JSON 抛错（`lib/api.ts:98-101`）；安全验证 `result()` 要求 `success && data`（`lib/secure-verification.ts:91-94`）。
- Playground：非流式检查 `j.error || j.success===false`（`Playground.tsx:146`），流式逐 chunk 检查 `j.error`（`:170`）。日志导出要求最后一行 `success===true`（`UsageLogDialogs.tsx:167`）。
- admin：`unwrap()`（`api.ts:294-301`）；`raw()` / `top()` 调用方检查 `success===true`（`ops-live.ts:131-135`）。
- settings：`call()`、`rawCall()`、`paymentCall()`（`api.ts:142`、`:160`、`:176-192`）。

---

## 4. 汇总、已修复项、已知风险与待办

### 4.0 汇总（按 方法+路径 计）

| 来源 | 行数 | ✅ | ⚠️ | 其中 🔐 |
|---|---|---|---|---|
| Core | 119 | 116 | 3 | 15 |
| admin | 123 | 123 | 0 | 9 |
| settings | 30 | 30 | 0 | 0 |
| **合计** | **272** | **269** | **3** | **24** |

- 路由层面 **272/272** 在 rc.52 中存在；第 1 版中的“路由不存在”与“缺 proof 后端拒 / 前端阻止”两类已清零，第 2 版剩余的参数类不一致（退出、初始化、admin 用户分析）已修复。剩下 3 行 ⚠️ 全部是 perf-metrics 响应结构推断。
- 去重后 **267** 个不同的 方法+路径（跨来源重复 5 个：`GET /api/user/:id`、`GET /api/data/users`、`GET /api/option/`、`PUT /api/option/`、`GET /api/channel/models_enabled`）。
- **联调状态：272 行全部为「未与真实后端联调」。**

### 4.1 已修复（相对第 1 版）

| 问题（版本） | 现状 | 文件 |
|---|---|---|
| 退出请求缺 `X-Auth-Session` 与 409 恢复（v2） | 已修复 → `requestLogout()` 带 sid、`skipAuthRefresh`，409 MISMATCH 刷新后重试一次，服务端确认后才清本地会话 | `lib/session.ts:53-78`、`pages/auth/AuthParts.tsx:15`、`layouts/Layouts.tsx:149` |
| 初始化 payload 总带用户名密码（v1/v2） | 已修复 → root 已初始化时只发 `{SelfUseModeEnabled, DemoSiteEnabled}` | `pages/public/Setup.tsx:38-39` |
| admin 用户分析发 `days/group`（v1/v2） | 已修复 → `start_timestamp/end_timestamp` | `modules/admin/api.ts:372-373` |
| io.net 连接测试未接入（v2，schema 有条目但 adapter 未用） | 已接入 `POST /api/deployments/settings/test-connection`（S30） | `modules/settings/api.ts:412-416`、`demoData.ts:790-792` |
| 审计日志路径 `/api/log/audit` | 已修复 → `/api/audit(/self)` | `pages/console/AuditLogs.tsx:24` |
| 公告 / FAQ / API 信息请求不存在的端点 | 已修复 → 读 `/api/status` 字段 | `pages/console/Dashboard.tsx:50` |
| `/api/data/self`、`/api/data/users` 参数与形状 | 已修复 → 时间戳参数、`QuotaDataItem[]`，管理员走 `/api/data/`，新增 flow 与 perf 摘要 | `pages/console/DashboardModels.tsx:27`、`DashboardUsers.tsx:23`、`DashboardFlow.tsx:53` |
| 第三方登录 GET `/api/oauth/state` | 已修复 → POST，按原版构造授权地址并跳转 | `lib/oauth.ts:26-42`、`pages/auth/AuthParts.tsx:64-84` |
| 登录二步 `/api/user/login/2fa` | 已修复 → `/api/user/login/verify`，并支持二步 Passkey | `pages/auth/Otp.tsx:70-83` |
| Turnstile、密码加密未接入 | 已修复 | `lib/turnstile.tsx`、`lib/password-encryption.ts`、`SignIn.tsx:47`、`SignUp.tsx:40`、`:57`、`ForgotPassword.tsx:26`、`Profile.tsx:108` |
| Core 无法携带 `X-Security-Proof`；11 项后端拒、admin 7 项前端阻止 | 已修复 → api() 第 4 参 + `requestProof` 全流程，admin 默认注入 | `lib/api.ts`、`lib/secure-verification.ts`、`components/SecureVerification.tsx`、`modules/admin/context.tsx` |
| 401 刷新非单飞 | 已修复 → 单飞 + `navigator.locks` + 409 处理 | `lib/api.ts:104-139` |
| 解绑传 provider 名称 | 已修复 → `provider_id` | `pages/console/SecurityBindings.tsx:65` |
| 访问令牌 / OAuth 绑定列表形状 | 已修复 → `{items,legacy}`、`CustomOAuthBinding[]` | `SecurityTokens.tsx:36`、`SecurityBindings.tsx:32` |
| 2FA 启用缺 `/enable`；Passkey 缺 `/finish`；邮箱绑定缺 body 与后续步骤 | 已修复 | `SecurityTwoFA.tsx:108`、`SecurityPasskey.tsx:42`、`SecurityBindings.tsx:125-142` |
| 插件登录回调 body 不一致 | 已修复 → Core 不再直接调用，统一走 admin `{plugin,params}` | `modules/admin/pages/PluginCallbackGate.tsx`、`modules/admin/api.ts:455` |
| `PUT /api/user/setting` 覆盖其他设置 | 已修复 → 先读后合并 | `pages/console/userSettings.ts:13-15` |
| 订阅购买缺 `payment_method`；邀请划转固定 0 | 已修复 | `WalletSubs.tsx:123-124`、`Wallet.tsx:122` |
| 令牌搜索参数 | 已修复 → `keyword/token` | `Keys.tsx:21` |
| `/api/task/` 尾斜杠 | 已修复 → `/api/task` | `UsageTaskLogs.tsx:33` |
| settings 模型定价绕开版本化端点 | 已修复 → `GET/PATCH /api/option/model_pricing` + 409 冲突提示 | `modules/settings/api.ts:363-378` |
| Ollama 删除（DELETE 带 JSON body）在 live 下禁用 | 已修复 → `api()` 新增 `deleteBody`，`coreHttp` 对带 body 的 DELETE 发 JSON；live 已启用 | `lib/api.ts:27`、`:92`、`:148`；`modules/admin/context.tsx:49-50`；`modules/admin/ops-live.ts:178` |

### 4.2 已知不一致与风险

1. **Waffo Pancake catalog 私钥在 query**：`GET /api/option/waffo-pancake/catalog?merchant_id=&private_key=`，与原版 `waffo-pancake-api.ts:67-69` 一致。私钥会出现在 URL 中，可能被反向代理或访问日志记录。前端只在用户新输入私钥时才带上，留空则后端使用已保存凭据（`modules/settings/api.ts:387-395`）。需要后端改为 POST body 才能根除。
2. **perf-metrics 响应结构为推断**：`/api/perf-metrics/summary`、`/api/perf-metrics`、`/api/data/perf-metrics/summary` 的路径与参数与原版 `features/performance-metrics/api.ts` 一致，响应字段由页面按推断解析（`Pricing.tsx:59`、`PricingDetail.tsx:97`、`DashboardShared.tsx:125`），联调时需核对。
3. **日志导出无 401 刷新**：`streamExport()` 直接 fetch（`UsageLogDialogs.tsx:147-170`），token 刚过期时导出失败，需要用户重试。
4. **请求策略仍逐键写**：`PATCH /api/option/request_policy` 未接入，改用 `PUT /api/option/` 逐键写（`modules/settings/schema.ts:87`），后端是否接受未核对。
5. **proof scope 字符串未与后端常量逐项比对**（`lib/secure-verification.ts:17-23`）。
6. **demo 验证**：演示 `/api/verify` 只提供密码方式，任意非空密码通过（`lib/demo/index.ts:435`）；仅影响 demo。
7. **原品牌字样在代码常量**：`modules/settings/schema.ts:88` 更新源 URL 含上游仓库名，需确认 UI 不展示。
8. **参数核对深度**：admin / settings 为路由全量比对 + 参数抽查，其余参数以模块注释为准。

### 4.3 待办

- [ ] 用 `--mode=api` 构建，对接**非生产** rc.52 实例逐条联调，按实际结果更新“联调”列（含响应形状）。在此之前不得把任何端点标为“已集成”。
- [ ] 联调重点：§3.3 的 24 个 🔐 请求（scope、context 与后端常量一致性），perf-metrics 三个接口的响应结构，支付类 `paymentCall` 包络。
- [ ] 日志导出加 401 刷新重试。
- [ ] 与后端确认 Waffo Pancake catalog 能否改为 POST body 传私钥。
- [ ] 模式切换目前不清理 demo 的 localStorage（`kbq.admin.demo.*`、`kbq-s-demo-v1`、`kbq.pg.demo.*`），这些只在 demo 下读取；如需“切换即重置演示数据”需另行处理。api 模式的操练场对话保存在 `localStorage['kbq.pg.api.*']`（`Playground.tsx:47-51`），页面已提示。
