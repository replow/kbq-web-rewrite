# 路由覆盖矩阵（ROUTE-MATRIX）

> 生成时间：2026/12/8 06:23:25（Asia/Shanghai）。基线：[audit/routes.json](../audit/routes.json)（new-api v1.0.0-rc.52）。机器可读版：[route-manifest.json](route-manifest.json)。
> 子流程状态由文档工程师逐文件阅读实现代码核对得出（补齐阶段后重评），不是运行结果。最新 run-all（2026-12-08 06:17）：typecheck / build / static PASS；`core-app/tests/e2e.mjs` **206/206 通过**（2026-12-08 06:16；87 页 × 390/320 = 174、守卫 10、重定向 13、legacy 7、主题 2），结果文件 [TEST-RESULTS.json](TEST-RESULTS.json)；`core-app/tests/interactions.mjs` **14/14 通过**（2026-12-08 06:17；登录/2FA/退出、主题持久化、390px 抽屉焦点还原、令牌增删、嵌套弹窗 Esc、设置未保存守卫、用户封禁安全验证、支付诚实性、操练场演示回复、表单 aria-invalid、键盘焦点可见），结果文件 [TEST-RESULTS-INTERACTIONS.json](TEST-RESULTS-INTERACTIONS.json)，覆盖 10 个页面（见各行测试证据）。

## 计数口径

- **87 个可达页面 = 38 个独立页面 + 49 个有限枚举展开页**。展开页：`/dashboard/$section` 4、`/models/$section` 3、`/usage-logs/$section` 3、`/system-settings/<group>/$section` 39。开放参数页（`/pricing/$modelId`、`/oauth/$provider`、`/chat/$chatId`、`/errors/$error`、`/oauth/plugin/$key/callback`）各记 1 页。
- **13 条重定向** 与 **19 条 legacy 映射 + 1 条兜底**（原版 `lib/legacy-route.ts`）不计入 87，单列于文末。
- 4 个壳层（根、认证组、登录后、系统设置嵌套布局）不计入。
- 角色以源码 evidence 为准：`/system-info`、`/task-plugins`、`/request-processing` 的 beforeLoad 要求 `role === SUPER_ADMIN`，本表记为 **超管（100）**（标 ※）；routes.json 的 `access: admin` 字段有误。它们在审计分组中仍属「管理员 12 页」。
- `/oauth/plugin/$key/callback` 按审计记为管理员（10，标 ※），但路由守卫与原版一致只要求登录；`PluginCallbackGate` 对 role<10 显示无权限提示且不提交授权码。
- 注意：`core-app/app/src/routes/manifest.ts` 把 `/errors/$error` 展开为 5 条，与审计口径（记 1 页）不同；本表按审计口径。
- **状态判定：** 已实现 = routes.json 所列子流程全部实现（「不适用」除外）；部分 = 页面可用但至少一项子流程为部分或未实现；未实现 = 实现文件或导出不存在。**不适用** 仅用于理由为「原版不存在 / BRIEF 禁止 / 归属其他页」的项，理由逐项写明；标「推断」的项依据模块 MANIFEST 键表，未逐行对照原版源码。

## 汇总

总计 **87** 页：已实现 **87**，部分 **0**，未实现 **0**。子流程 378 项：已实现 364，部分 0，未实现 0，不适用 14。

按审计分组：

| 分组 | 总数 | 已实现 | 部分 | 未实现 |
|---|---|---|---|---|
| 公开 | 21 | 21 | 0 | 0 |
| 登录用户 | 15 | 15 | 0 | 0 |
| 管理员 | 12 | 12 | 0 | 0 |
| 超管·系统设置 | 39 | 39 | 0 | 0 |

按实际守卫角色（roleMin）：

| roleMin | 总数 | 已实现 | 部分 | 未实现 |
|---|---|---|---|---|
| 0（公开） | 21 | 21 | 0 | 0 |
| 1（用户） | 15 | 15 | 0 | 0 |
| 10（管理员） | 9 | 9 | 0 | 0 |
| 100（超管） | 42 | 42 | 0 | 0 |

测试证据：[core-app/tests/e2e.mjs](../core-app/tests/e2e.mjs) §1 对 87 页逐页以对应角色在 390 与 320 宽度打开，检查落地 URL、`<h1>`、正文长度、未渲染 404、无整页横向溢出、无 pageerror；§2 守卫；§3 重定向与 legacy；§4 主题；§5 截图（`--shots`）。[core-app/tests/static.mjs](../core-app/tests/static.mjs) 检查 router.tsx 声明覆盖全部 87 页与 13 条重定向。e2e 只验证可达、守卫与布局，不验证子流程；子流程状态来自代码核对；interactions.mjs 只覆盖上述 14 个交互场景。

## 页面矩阵

### 公开（21）

| # | 原路由 | 角色（roleMin） | 原版源文件 | 新实现文件（core-app/app/src） | 关键子流程（对照 routes.json flows） | 状态 | 测试证据 |
|---|---|---|---|---|---|---|---|
| 1 | `/` | 公开（0） | `web/src/routes/index.tsx` | [pages/public/Home.tsx](../core-app/app/src/pages/public/Home.tsx) `Home` | 5/5 已实现<br>**不适用：** hero (terminal demo)（BRIEF 禁止假终端；保留 hero 与 CTA） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：2 主题深色刷新保持、11 Tab 焦点可见：通过 |
| 2 | `/about` | 公开（0） | `web/src/routes/about/index.tsx` | [pages/public/Legal.tsx](../core-app/app/src/pages/public/Legal.tsx) `Legal` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 3 | `/pricing` | 公开（0） | `web/src/routes/pricing/index.tsx` | [pages/public/Pricing.tsx](../core-app/app/src/pages/public/Pricing.tsx) `Pricing` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：未覆盖 |
| 4 | `/pricing/$modelId` | 公开（0） | `web/src/routes/pricing/$modelId/index.tsx` | [pages/public/PricingDetail.tsx](../core-app/app/src/pages/public/PricingDetail.tsx) `PricingDetail` | 4/4 已实现<br>**不适用：** apps/integrations (model-details-apps)（原版该区块为前端模拟数据、后端无接口；live 如实说明，演示模式显示标注的示例） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 5 | `/rankings` | 公开（0） | `web/src/routes/rankings/index.tsx` | [pages/public/Rankings.tsx](../core-app/app/src/pages/public/Rankings.tsx) `Rankings` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 6 | `/setup` | 公开（0） | `web/src/routes/setup/index.tsx` | [pages/public/Setup.tsx](../core-app/app/src/pages/public/Setup.tsx) `Setup` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 7 | `/privacy-policy` | 公开（0） | `web/src/routes/privacy-policy.tsx` | [pages/public/Legal.tsx](../core-app/app/src/pages/public/Legal.tsx) `Legal` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 8 | `/user-agreement` | 公开（0） | `web/src/routes/user-agreement.tsx` | [pages/public/Legal.tsx](../core-app/app/src/pages/public/Legal.tsx) `Legal` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 9 | `/oauth/$provider` | 公开（0） | `web/src/routes/oauth/$provider.tsx` | [pages/auth/OAuthCallback.tsx](../core-app/app/src/pages/auth/OAuthCallback.tsx) `OAuthProviderCallback` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 10 | `/sign-in` | 公开（0） | `web/src/routes/(auth)/sign-in.tsx` | [pages/auth/SignIn.tsx](../core-app/app/src/pages/auth/SignIn.tsx) `SignIn` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 已登录 → /dashboard/overview：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：1a 普通用户登录、1b 未勾选协议阻止提交、1c root 2FA 登录与退出：通过 |
| 11 | `/sign-up` | 公开（0） | `web/src/routes/(auth)/sign-up.tsx` | [pages/auth/SignUp.tsx](../core-app/app/src/pages/auth/SignUp.tsx) `SignUp` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：10 空提交 aria-invalid：通过 |
| 12 | `/forgot-password` | 公开（0） | `web/src/routes/(auth)/forgot-password.tsx` | [pages/auth/ForgotPassword.tsx](../core-app/app/src/pages/auth/ForgotPassword.tsx) `ForgotPassword` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 13 | `/reset` | 公开（0） | `web/src/routes/(auth)/reset.tsx` | [pages/auth/ResetConfirm.tsx](../core-app/app/src/pages/auth/ResetConfirm.tsx) `ResetConfirm` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 14 | `/user/reset` | 公开（0） | `web/src/routes/(auth)/user/reset.tsx` | [pages/auth/ResetConfirm.tsx](../core-app/app/src/pages/auth/ResetConfirm.tsx) `ResetConfirm` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 15 | `/otp` | 公开（0） | `web/src/routes/(auth)/otp.tsx` | [pages/auth/Otp.tsx](../core-app/app/src/pages/auth/Otp.tsx) `Otp` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：1c 错误码被拒、000000 通过：通过 |
| 16 | `/oauth` | 公开（0） | `web/src/routes/(auth)/oauth.tsx` | [pages/auth/OAuthCallback.tsx](../core-app/app/src/pages/auth/OAuthCallback.tsx) `WechatOAuth` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 17 | `/401` | 公开（0） | `web/src/routes/(errors)/401.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ErrorPage` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 18 | `/403` | 公开（0） | `web/src/routes/(errors)/403.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ErrorPage` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 19 | `/404` | 公开（0） | `web/src/routes/(errors)/404.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ErrorPage` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 20 | `/500` | 公开（0） | `web/src/routes/(errors)/500.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ErrorPage` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 21 | `/503` | 公开（0） | `web/src/routes/(errors)/503.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ErrorPage` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |

### 登录用户（15）

| # | 原路由 | 角色（roleMin） | 原版源文件 | 新实现文件（core-app/app/src） | 关键子流程（对照 routes.json flows） | 状态 | 测试证据 |
|---|---|---|---|---|---|---|---|
| 22 | `/dashboard/overview` | 用户（1） | `web/src/routes/_authenticated/dashboard/$section.tsx` | [pages/console/Dashboard.tsx](../core-app/app/src/pages/console/Dashboard.tsx) `Dashboard` | 7/7 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 /dashboard/nope → overview：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：1a 登录落地、3a 390px 抽屉 Esc 关闭与焦点还原：通过 |
| 23 | `/dashboard/models` | 用户（1） | `web/src/routes/_authenticated/dashboard/$section.tsx` | [pages/console/DashboardModels.tsx](../core-app/app/src/pages/console/DashboardModels.tsx) `DashboardModels` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 24 | `/dashboard/flow` | 用户（1） | `web/src/routes/_authenticated/dashboard/$section.tsx` | [pages/console/DashboardFlow.tsx](../core-app/app/src/pages/console/DashboardFlow.tsx) `DashboardFlow` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 26 | `/keys` | 用户（1） | `web/src/routes/_authenticated/keys/index.tsx` | [pages/console/Keys.tsx](../core-app/app/src/pages/console/Keys.tsx) `Keys` | 9/9 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 未登录 → /sign-in?redirect=%2Fkeys：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：4 新建/取消删除/确认删除：通过 |
| 27 | `/usage-logs/common` | 用户（1） | `web/src/routes/_authenticated/usage-logs/$section.tsx` | [pages/console/UsageLogs.tsx](../core-app/app/src/pages/console/UsageLogs.tsx) `UsageLogs` | 8/8 已实现<br>**不适用：** prompt dialog（原版不在 common 分区（common-logs-columns.tsx:76）；仅 drawing-logs-columns.tsx:51-52 使用，已在 drawing/task 实现）；image dialog（原版不在 common 分区；仅 drawing/task 使用（drawing-logs-columns.tsx:51-52），已实现）；audio preview dialog（原版不在 common 分区；仅 task-artifacts.tsx:73 使用，已在 task 实现） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 28 | `/usage-logs/drawing` | 用户（1） | `web/src/routes/_authenticated/usage-logs/$section.tsx` | [pages/console/UsageTaskLogs.tsx](../core-app/app/src/pages/console/UsageTaskLogs.tsx) `TaskLogs` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 29 | `/usage-logs/task` | 用户（1） | `web/src/routes/_authenticated/usage-logs/$section.tsx` | [pages/console/UsageTaskLogs.tsx](../core-app/app/src/pages/console/UsageTaskLogs.tsx) `TaskLogs` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 30 | `/usage-logs/audit` | 用户（1） | `web/src/routes/_authenticated/usage-logs/audit.tsx` | [pages/console/AuditLogs.tsx](../core-app/app/src/pages/console/AuditLogs.tsx) `AuditLogs` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 31 | `/wallet` | 用户（1） | `web/src/routes/_authenticated/wallet/index.tsx` | [pages/console/Wallet.tsx](../core-app/app/src/pages/console/Wallet.tsx) `Wallet` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：8 充值显示演示不发起支付：通过 |
| 32 | `/profile` | 用户（1） | `web/src/routes/_authenticated/profile/index.tsx` | [pages/console/Profile.tsx](../core-app/app/src/pages/console/Profile.tsx) `Profile` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 33 | `/security` | 用户（1） | `web/src/routes/_authenticated/security/index.tsx` | [pages/console/Security.tsx](../core-app/app/src/pages/console/Security.tsx) `Security` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 34 | `/playground` | 用户（1） | `web/src/routes/_authenticated/playground/index.tsx` | [pages/console/Playground.tsx](../core-app/app/src/pages/console/Playground.tsx) `Playground` | 11/11 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：9 演示回复已标注：通过 |
| 35 | `/chat/$chatId` | 用户（1） | `web/src/routes/_authenticated/chat/$chatId.tsx` | [pages/console/ChatPreset.tsx](../core-app/app/src/pages/console/ChatPreset.tsx) `ChatPreset` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 36 | `/chat2link` | 用户（1） | `web/src/routes/_authenticated/chat2link.tsx` | [pages/console/ChatPreset.tsx](../core-app/app/src/pages/console/ChatPreset.tsx) `Chat2Link` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 47 | `/errors/$error` | 用户（1） | `web/src/routes/_authenticated/errors/$error.tsx` | [pages/errors/ErrorPage.tsx](../core-app/app/src/pages/errors/ErrorPage.tsx) `ConsoleErrorPage` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |

### 管理员（12，其中 3 页 roleMin=100）

| # | 原路由 | 角色（roleMin） | 原版源文件 | 新实现文件（core-app/app/src） | 关键子流程（对照 routes.json flows） | 状态 | 测试证据 |
|---|---|---|---|---|---|---|---|
| 25 | `/dashboard/users` | 管理员（10） | `web/src/routes/_authenticated/dashboard/$section.tsx` | [pages/console/DashboardUsers.tsx](../core-app/app/src/pages/console/DashboardUsers.tsx) `DashboardUsers` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 demo 用户 → /403：通过<br>interactions.mjs：未覆盖 |
| 37 | `/channels` | 管理员（10） | `web/src/routes/_authenticated/channels/index.tsx` | [modules/admin/pages/Channels.tsx](../core-app/app/src/modules/admin/pages/Channels.tsx) `Channels` | 7/7 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 demo 用户 → /403：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：未覆盖 |
| 38 | `/models/metadata` | 管理员（10） | `web/src/routes/_authenticated/models/$section.tsx` | [modules/admin/pages/Models.tsx](../core-app/app/src/modules/admin/pages/Models.tsx) `Models` | 10/10 已实现<br>**不适用：** view details / view logs dialogs（原版详情/日志对话框只在部署页（deployments-table.tsx:49-50），已在 models-deploy.tsx 实现；本页提供「查看渠道」） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 39 | `/models/vendors` | 管理员（10） | `web/src/routes/_authenticated/models/$section.tsx` | [modules/admin/pages/Models.tsx](../core-app/app/src/modules/admin/pages/Models.tsx) `Models` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 40 | `/models/deployments` | 管理员（10） | `web/src/routes/_authenticated/models/$section.tsx` | [modules/admin/pages/Models.tsx](../core-app/app/src/modules/admin/pages/Models.tsx) `Models` | 5/5 已实现<br>**不适用：** upstream conflict dialog（原版 upstream-conflict-dialog 属于元数据同步向导，已在 /models/metadata 实现） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 41 | `/users` | 管理员（10） | `web/src/routes/_authenticated/users/index.tsx` | [modules/admin/pages/Users.tsx](../core-app/app/src/modules/admin/pages/Users.tsx) `Users` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：5 Drawer 内安全验证 Dialog 的 Esc 层级、7 封禁经安全验证：通过 |
| 42 | `/redemption-codes` | 管理员（10） | `web/src/routes/_authenticated/redemption-codes/index.tsx` | [modules/admin/pages/Redemptions.tsx](../core-app/app/src/modules/admin/pages/Redemptions.tsx) `Redemptions` | 7/7 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 43 | `/subscriptions` | 管理员（10） | `web/src/routes/_authenticated/subscriptions/index.tsx` | [modules/admin/pages/Subscriptions.tsx](../core-app/app/src/modules/admin/pages/Subscriptions.tsx) `Subscriptions` | 6/6 已实现<br>**不适用：** purchase dialog (used from wallet for end users)（用户购买在 /wallet（WalletSubs）；本页为管理员手动发放） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 44 | `/system-info` | 超管（100） ※ | `web/src/routes/_authenticated/system-info/index.tsx` | [modules/admin/pages/SystemInfo.tsx](../core-app/app/src/modules/admin/pages/SystemInfo.tsx) `SystemInfo` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 admin(10) → /403：通过<br>interactions.mjs：未覆盖 |
| 45 | `/task-plugins` | 超管（100） ※ | `web/src/routes/_authenticated/task-plugins/index.tsx` | [modules/admin/pages/TaskPlugins.tsx](../core-app/app/src/modules/admin/pages/TaskPlugins.tsx) `TaskPlugins` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 admin(10) → /403：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：未覆盖 |
| 46 | `/request-processing` | 超管（100） ※ | `web/src/routes/_authenticated/request-processing/index.tsx` | [modules/admin/pages/RequestProcessing.tsx](../core-app/app/src/modules/admin/pages/RequestProcessing.tsx) `RequestProcessing` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 admin(10) → /403：通过<br>interactions.mjs：未覆盖 |
| 48 | `/oauth/plugin/$key/callback` | 管理员（10） ※ | `web/src/routes/_authenticated/oauth/plugin/$key/callback.tsx` | [modules/admin/pages/PluginCallbackGate.tsx](../core-app/app/src/modules/admin/pages/PluginCallbackGate.tsx) `PluginCallbackGate` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |

### 超管 · 系统设置（39）

| # | 原路由 | 角色（roleMin） | 原版源文件 | 新实现文件（core-app/app/src） | 关键子流程（对照 routes.json flows） | 状态 | 测试证据 |
|---|---|---|---|---|---|---|---|
| 49 | `/system-settings/site/system-info` | 超管（100） | `web/src/routes/_authenticated/system-settings/site/$section.tsx` | [modules/settings/pages/site.tsx](../core-app/app/src/modules/settings/pages/site.tsx) `SiteSystemInfo` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：3b 390px 设置菜单抽屉、6 未保存守卫与演示保存提示：通过 |
| 50 | `/system-settings/site/notice` | 超管（100） | `web/src/routes/_authenticated/system-settings/site/$section.tsx` | [modules/settings/pages/site.tsx](../core-app/app/src/modules/settings/pages/site.tsx) `SiteNotice` | 3/3 已实现<br>**不适用：** JSON toggle (json-toggle-section)（Notice 为单个文本键，无 JSON 结构可切换（据 modules/settings/MANIFEST.md 键表推断，未逐行对照原版源码）） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 51 | `/system-settings/site/header-navigation` | 超管（100） | `web/src/routes/_authenticated/system-settings/site/$section.tsx` | [modules/settings/pages/site.tsx](../core-app/app/src/modules/settings/pages/site.tsx) `SiteHeaderNavigation` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 52 | `/system-settings/site/sidebar-modules` | 超管（100） | `web/src/routes/_authenticated/system-settings/site/$section.tsx` | [modules/settings/pages/site.tsx](../core-app/app/src/modules/settings/pages/site.tsx) `SiteSidebarModules` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 53 | `/system-settings/auth/basic-auth` | 超管（100） | `web/src/routes/_authenticated/system-settings/auth/$section.tsx` | [modules/settings/pages/auth.tsx](../core-app/app/src/modules/settings/pages/auth.tsx) `AuthBasic` | 4/4 已实现<br>**不适用：** user agreement / privacy toggles（rc.52 无 legal.*_enabled 键，协议正文非空即启用；本页显示启用状态） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 54 | `/system-settings/auth/oauth` | 超管（100） | `web/src/routes/_authenticated/system-settings/auth/$section.tsx` | [modules/settings/pages/auth.tsx](../core-app/app/src/modules/settings/pages/auth.tsx) `AuthOAuth` | 7/7 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 55 | `/system-settings/auth/passkey` | 超管（100） | `web/src/routes/_authenticated/system-settings/auth/$section.tsx` | [modules/settings/pages/auth.tsx](../core-app/app/src/modules/settings/pages/auth.tsx) `AuthPasskey` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 56 | `/system-settings/auth/bot-protection` | 超管（100） | `web/src/routes/_authenticated/system-settings/auth/$section.tsx` | [modules/settings/pages/auth.tsx](../core-app/app/src/modules/settings/pages/auth.tsx) `AuthBotProtection` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 57 | `/system-settings/auth/custom-oauth` | 超管（100） | `web/src/routes/_authenticated/system-settings/auth/$section.tsx` | [modules/settings/pages/authCustomOAuth.tsx](../core-app/app/src/modules/settings/pages/authCustomOAuth.tsx) `AuthCustomOAuth` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 58 | `/system-settings/billing/quota` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billing.tsx](../core-app/app/src/modules/settings/pages/billing.tsx) `BillingQuota` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 /system-settings/billing/nope → quota：通过<br>interactions.mjs：未覆盖 |
| 59 | `/system-settings/billing/currency` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billing.tsx](../core-app/app/src/modules/settings/pages/billing.tsx) `BillingCurrency` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 60 | `/system-settings/billing/model-pricing` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billingPricing.tsx](../core-app/app/src/modules/settings/pages/billingPricing.tsx) `BillingModelPricing` | 7/7 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 61 | `/system-settings/billing/group-pricing` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billingPricing.tsx](../core-app/app/src/modules/settings/pages/billingPricing.tsx) `BillingGroupPricing` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 62 | `/system-settings/billing/payment` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billingPayment.tsx](../core-app/app/src/modules/settings/pages/billingPayment.tsx) `BillingPayment` | 8/8 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>e2e §2 守卫 admin(10) → /403：通过<br>e2e §5 截图（--shots）<br>interactions.mjs：未覆盖 |
| 63 | `/system-settings/billing/checkin` | 超管（100） | `web/src/routes/_authenticated/system-settings/billing/$section.tsx` | [modules/settings/pages/billing.tsx](../core-app/app/src/modules/settings/pages/billing.tsx) `BillingCheckin` | 2/2 已实现<br>**不适用：** Turnstile requirement（无独立开关，沿用全局 Turnstile；页内显示状态（据 modules/settings/MANIFEST.md 键表推断，未逐行对照原版源码））；reset/limits（rc.52 checkin_setting 仅 enabled/min_quota/max_quota（据 modules/settings/MANIFEST.md 键表推断，未逐行对照原版源码）） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 64 | `/system-settings/models/global` | 超管（100） | `web/src/routes/_authenticated/system-settings/models/$section.tsx` | [modules/settings/pages/models.tsx](../core-app/app/src/modules/settings/pages/models.tsx) `ModelsGlobal` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 65 | `/system-settings/models/gemini` | 超管（100） | `web/src/routes/_authenticated/system-settings/models/$section.tsx` | [modules/settings/pages/models.tsx](../core-app/app/src/modules/settings/pages/models.tsx) `ModelsGemini` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 66 | `/system-settings/models/claude` | 超管（100） | `web/src/routes/_authenticated/system-settings/models/$section.tsx` | [modules/settings/pages/models.tsx](../core-app/app/src/modules/settings/pages/models.tsx) `ModelsClaude` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 67 | `/system-settings/models/grok` | 超管（100） | `web/src/routes/_authenticated/system-settings/models/$section.tsx` | [modules/settings/pages/models.tsx](../core-app/app/src/modules/settings/pages/models.tsx) `ModelsGrok` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 68 | `/system-settings/models/model-deployment` | 超管（100） | `web/src/routes/_authenticated/system-settings/models/$section.tsx` | [modules/settings/pages/models.tsx](../core-app/app/src/modules/settings/pages/models.tsx) `ModelsDeployment` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 69 | `/system-settings/request-policies/routing` | 超管（100） | `web/src/routes/_authenticated/system-settings/request-policies/$section.tsx` | [modules/settings/pages/policies.tsx](../core-app/app/src/modules/settings/pages/policies.tsx) `PolicyRouting` | 6/6 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 70 | `/system-settings/request-policies/health` | 超管（100） | `web/src/routes/_authenticated/system-settings/request-policies/$section.tsx` | [modules/settings/pages/policies.tsx](../core-app/app/src/modules/settings/pages/policies.tsx) `PolicyHealth` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 71 | `/system-settings/security/rate-limit` | 超管（100） | `web/src/routes/_authenticated/system-settings/security/$section.tsx` | [modules/settings/pages/security.tsx](../core-app/app/src/modules/settings/pages/security.tsx) `SecurityRateLimit` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 72 | `/system-settings/security/ssrf` | 超管（100） | `web/src/routes/_authenticated/system-settings/security/$section.tsx` | [modules/settings/pages/security.tsx](../core-app/app/src/modules/settings/pages/security.tsx) `SecuritySsrf` | 5/5 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 73 | `/system-settings/security/token-limits` | 超管（100） | `web/src/routes/_authenticated/system-settings/security/$section.tsx` | [modules/settings/pages/security.tsx](../core-app/app/src/modules/settings/pages/security.tsx) `SecurityTokenLimits` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 74 | `/system-settings/content/dashboard` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/content.tsx](../core-app/app/src/modules/settings/pages/content.tsx) `ContentDashboard` | 1/1 已实现<br>**不适用：** panel ordering/visibility defaults（原版无面板排序配置键，仅 console_setting.*_enabled（据 modules/settings/MANIFEST.md 键表推断，未逐行对照原版源码）） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 75 | `/system-settings/content/announcements` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/content.tsx](../core-app/app/src/modules/settings/pages/content.tsx) `ContentAnnouncements` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 76 | `/system-settings/content/api-info` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/content.tsx](../core-app/app/src/modules/settings/pages/content.tsx) `ContentApiInfo` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 77 | `/system-settings/content/faq` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/content.tsx](../core-app/app/src/modules/settings/pages/content.tsx) `ContentFaq` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 78 | `/system-settings/content/uptime-kuma` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/contentMore.tsx](../core-app/app/src/modules/settings/pages/contentMore.tsx) `ContentUptimeKuma` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 79 | `/system-settings/content/chat` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/contentMore.tsx](../core-app/app/src/modules/settings/pages/contentMore.tsx) `ContentChat` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 80 | `/system-settings/content/drawing` | 超管（100） | `web/src/routes/_authenticated/system-settings/content/$section.tsx` | [modules/settings/pages/contentMore.tsx](../core-app/app/src/modules/settings/pages/contentMore.tsx) `ContentDrawing` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 81 | `/system-settings/operations/behavior` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operations.tsx](../core-app/app/src/modules/settings/pages/operations.tsx) `OpsBehavior` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 82 | `/system-settings/operations/alerts` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operations.tsx](../core-app/app/src/modules/settings/pages/operations.tsx) `OpsAlerts` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 83 | `/system-settings/operations/email` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operations.tsx](../core-app/app/src/modules/settings/pages/operations.tsx) `OpsEmail` | 4/4 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 84 | `/system-settings/operations/worker` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operations.tsx](../core-app/app/src/modules/settings/pages/operations.tsx) `OpsWorker` | 1/1 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 85 | `/system-settings/operations/logs` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operationsMore.tsx](../core-app/app/src/modules/settings/pages/operationsMore.tsx) `OpsLogs` | 3/3 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 86 | `/system-settings/operations/performance` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operationsMore.tsx](../core-app/app/src/modules/settings/pages/operationsMore.tsx) `OpsPerformance` | 2/2 已实现 | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |
| 87 | `/system-settings/operations/update-checker` | 超管（100） | `web/src/routes/_authenticated/system-settings/operations/$section.tsx` | [modules/settings/pages/operationsMore.tsx](../core-app/app/src/modules/settings/pages/operationsMore.tsx) `OpsUpdateChecker` | 2/2 已实现<br>**不适用：** SystemUpdateAction (check/apply)（后端无在线升级接口，原版也只打开发行页；页内说明手动升级） | 已实现 | e2e §1 可达/h1/无横向溢出（390、320）：通过<br>interactions.mjs：未覆盖 |

系统设置页统一经 [pages/settings/Settings.tsx](../core-app/app/src/pages/settings/Settings.tsx) 挂载 [SettingsShell.tsx](../core-app/app/src/modules/settings/SettingsShell.tsx)，页面清单真源为 [registry.ts](../core-app/app/src/modules/settings/registry.ts)；router.tsx 以 `role === 100` 守卫。

## 仍为「部分 / 未实现」的页面（0）

无。全部 87 页的子流程均为「已实现」或「不适用」（理由见各行）。

## 重定向（13）

| 原路径 | 目标（原版） | 最终落点 | 原版源文件 | router.tsx 实现位置 | 状态 | 测试 |
|---|---|---|---|---|---|---|
| `/register` | `/sign-up` | `/sign-up` | `web/src/routes/(auth)/register.tsx` | router.tsx:132 → RegisterRedirect()（:185，保留 query） | 已实现 | e2e §3 redirect（通过） |
| `/dashboard` | `/dashboard/overview` | `/dashboard/overview` | `web/src/routes/_authenticated/dashboard/index.tsx` | router.tsx:142 | 已实现 | e2e §3 redirect（通过） |
| `/models` | `/models/metadata` | `/models/metadata` | `web/src/routes/_authenticated/models/index.tsx` | router.tsx:159（admin 守卫后跳转） | 已实现 | e2e §3 redirect（通过） |
| `/usage-logs` | `/usage-logs/common` | `/usage-logs/common` | `web/src/routes/_authenticated/usage-logs/index.tsx` | router.tsx:146 | 已实现 | e2e §3 redirect（通过） |
| `/system-settings` | `/system-settings/site` | `/system-settings/site/system-info` | `web/src/routes/_authenticated/system-settings/index.tsx` | router.tsx:167（直达 /system-settings/site/system-info） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/site` | `/system-settings/site/system-info` | `/system-settings/site/system-info` | `web/src/routes/_authenticated/system-settings/site/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/auth` | `/system-settings/auth/basic-auth` | `/system-settings/auth/basic-auth` | `web/src/routes/_authenticated/system-settings/auth/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/billing` | `/system-settings/billing/quota` | `/system-settings/billing/quota` | `web/src/routes/_authenticated/system-settings/billing/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/models` | `/system-settings/models/global` | `/system-settings/models/global` | `web/src/routes/_authenticated/system-settings/models/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/request-policies` | `/system-settings/request-policies/routing` | `/system-settings/request-policies/routing` | `web/src/routes/_authenticated/system-settings/request-policies/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/security` | `/system-settings/security/rate-limit` | `/system-settings/security/rate-limit` | `web/src/routes/_authenticated/system-settings/security/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/content` | `/system-settings/content/dashboard` | `/system-settings/content/dashboard` | `web/src/routes/_authenticated/system-settings/content/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |
| `/system-settings/operations` | `/system-settings/operations/behavior` | `/system-settings/operations/behavior` | `web/src/routes/_authenticated/system-settings/operations/index.tsx` | router.tsx:168 → SettingsRoute()（:77，缺 section 时跳分组首项） | 已实现 | e2e §3 redirect（通过） |

另：`/dashboard/$section`、`/models/$section`、`/usage-logs/$section` 的非法值回落由 router.tsx 的 `Section()`（:71）与 `UsageSection()`（:84，非 common 时删除 `?type`）实现。

## Legacy 映射（19 条 + 兜底 1 条）

来源：原版 `lib/legacy-route.ts:22-90`（[ROUTE-AUDIT.md](../audit/ROUTE-AUDIT.md) 第四节）。新实现：router.tsx `LEGACY` 表（:95）、`Legacy()`（:103）、路由声明（:172-175）；设置深链表 [manifest.ts](../core-app/app/src/routes/manifest.ts) `LEGACY_SETTING_TABS`（:120）。legacy 路由位于登录守卫之外，跳转后由目标页自身守卫。

| 旧路径 | 原版目标 | 新实现目标 | 状态 | 说明 | 测试 |
|---|---|---|---|---|---|
| `/login` | /sign-in（保留 query） | /sign-in（保留 query） | 已实现 |  | e2e §3 legacy（通过） |
| `/forbidden` | /403 | /403 | 已实现 |  | —（未覆盖） |
| `/console` | /dashboard | /dashboard/overview | 已实现 | 直达最终页 | —（未覆盖） |
| `/console/topup` | /wallet | /wallet | 已实现 |  | e2e §3 legacy（通过） |
| `/console/models` | /models | /models/metadata | 已实现 | 直达最终页 | —（未覆盖） |
| `/console/deployment` | /models/deployments | /models/deployments | 已实现 |  | —（未覆盖） |
| `/console/subscription` | /subscriptions | /subscriptions | 已实现 |  | —（未覆盖） |
| `/console/channel` | /channels | /channels | 已实现 |  | e2e §3 legacy（通过） |
| `/console/token` | /keys | /keys | 已实现 |  | e2e §3 legacy（通过） |
| `/console/playground` | /playground | /playground | 已实现 |  | —（未覆盖） |
| `/console/redemption` | /redemption-codes | /redemption-codes | 已实现 |  | —（未覆盖） |
| `/console/user` | /users | /users | 已实现 |  | —（未覆盖） |
| `/console/personal` | /profile | /profile | 已实现 |  | —（未覆盖） |
| `/console/log` | /usage-logs | /usage-logs/common | 已实现 | 直达最终页 | e2e §3 legacy（通过） |
| `/console/midjourney` | /usage-logs/drawing | /usage-logs/drawing | 已实现 |  | —（未覆盖） |
| `/console/task` | /usage-logs/task | /usage-logs/task | 已实现 |  | —（未覆盖） |
| `/console/chat` | /dashboard | /dashboard/overview | 已实现 | 直达最终页 | —（未覆盖） |
| `/console/chat/:id` | /chat/:id | /chat/:id | 已实现 | Legacy():109 | e2e §3 legacy（通过） |
| `/console/setting?tab=X` | 12 个设置页 | 按 LEGACY_SETTING_TABS 映射；未知 tab → /system-settings/site/system-info | 已实现 | manifest.ts:120；12 个 tab 键未逐条对照原版 legacy-route.ts 原文 | e2e §3 legacy（通过） |
| `其他 /console/*（兜底）` | /dashboard | /dashboard/overview | 已实现 | Legacy():110；query 与 hash 保留 | —（未覆盖） |
