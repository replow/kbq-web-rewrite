# 前后端契约笔记（只读审计，供重写实现与验收）

对象：`new-api v1.0.0-rc.52`，后端源码只读，本文件只记录**前端如何调用**的事实与证据，不含任何密钥/令牌/凭据值。

---

## 1. 请求入口与环境

### 1.1 单一 axios 实例

`src/lib/http-client.ts:49-58`

```ts
api = axios.create({
  baseURL: '',                 // 同源，路径直接写 /api/...
  withCredentials: true,       // 依赖 HttpOnly Refresh Cookie
  headers: { 'Cache-Control': 'no-cache, no-store' },
})
```

- **同源部署**：前端与后端同域，或由开发服务器代理。路径全部以 `/api`、`/v1`、`/mj`、`/pg` 开头。
- **开发代理**（`rsbuild.config.ts:15-27`）：`/api`、`/v1`、`/mj`、`/pg` → `VITE_REACT_APP_SERVER_URL`（默认 `http://localhost:3000`）。
- **GET 去重**：同 session + 同 URL + 同 params 的并发 GET 合并（`http-client.ts:60-77`）；`disableDuplicate:true` 可关闭。重写时若用 React Query 可自然替代，但要注意"同键共享"语义。
- **响应包络**：几乎所有接口返回 `{ success: boolean, message: string, data: T }`。列表 `data` 为 `{ items, total, page, page_size }`（`users/types.ts:102-105`、`keys/types.ts:73-76`、`usage-logs/types.ts:535-538`）。
- **业务错误**：HTTP 200 但 `success:false` 也是失败；代码用 `requireServerSuccess()` / `skipBusinessError` 区分（`lib/server-error-message.ts`）。重写适配层必须检查 `success`，不能只看 HTTP 状态。
- **错误信息**：`error.message` 被统一改写为服务端可读信息（`http-client.ts:141`），并有安全标记避免把原始错误弹给用户。

### 1.2 请求头与特殊模式（axios 配置扩展）

`http-client.ts:29-37` 定义了这些自定义开关，重写时建议保留同名语义：

| 配置 | 作用 |
|---|---|
| `skipBusinessError` | 不弹业务错误 toast（自行处理） |
| `skipErrorHandler` | 完全不弹全局错误提示 |
| `disableDuplicate` | 关闭 GET 去重 |
| `skipAuthRefresh` | 401 时不尝试刷新 |
| `authRetry` | 内部标记，防重试环 |
| `acceptAuthRotation` | 成功响应里可能带新的 token bundle，需落库 |
| `singleUseAuthorization` | 一次性授权：请求前先取新鲜 token，避免"消耗掉凭证后请求失败" |

### 1.3 环境变量

- `VITE_REACT_APP_SERVER_URL`：仅开发代理目标（`rsbuild.config.ts:14-18`），不进入前端运行时逻辑。
- 运行时配置全部来自 `GET /api/status`（系统名、Logo、开关、货币、聊天预设…），**没有** `.env` 里的业务密钥。
- 构建：`bun@1.4.4` + rsbuild 2 + React 19 + TanStack Router/Query/Table + Tailwind 4（`package.json`）。重写可换工具链，但要能复现 install/build/preview。

---

## 2. 登录、会话与刷新

### 2.1 双令牌模型（关键）

| 项 | 存放 | 说明 | 证据 |
|---|---|---|---|
| Access Token | **内存**（zustand `auth.accessToken` + `accessExpiresAt`） | 放 `Authorization: Bearer`，短时效，不写 localStorage | `stores/auth-store.ts:86-95`、`http-client.ts:147-165` |
| Refresh Cookie | 浏览器 HttpOnly Cookie，`Path=/api/user/auth` | 页面 JS 读不到；刷新接口 `POST /api/user/auth/refresh` | `lib/session-hint.ts:23-40`、`auth-session.ts:281` |
| 会话提示 Cookie | `new_api_has_session=1`，`Path=/`，非 HttpOnly | **仅用于跳过必然失败的刷新**，不是登录凭证 | `session-hint.ts:24-45` |

- **启动流程**：`__root.tsx` `beforeLoad` 先 `bootstrapAuthentication()`（无提示 Cookie 时跳过网络）→ 受保护路由再由 `_authenticated/route.tsx` `await resolveAuthentication()` 强制回源确认 → 失败跳 `/sign-in?redirect=<href>`。
- **单飞刷新**：`refreshAuthentication()` 全局单飞 + `BroadcastChannel('new-api:auth-refresh')` 跨标签页协调 + 重试（`auth-session.ts:211-342`）。
- **401 自动重试**：拦截器刷新成功后用新 token 重放原请求一次（`http-client.ts:99-125`）；刷新失败跳登录。重写必须保持"一次重放"，否则会打死循环。
- **令牌轮换**：带 `acceptAuthRotation` 的响应可能返回新 bundle，需 `applyAuthRotation` 更新内存（`http-client.ts:86-96`）。
- **退出**：`POST /api/user/auth/logout`（`features/auth/api.ts`），并清空内存态与客户端缓存（`clearAuthenticatedClientState`）。

### 2.2 登录方式与二步验证

端点（`features/auth/api.ts`、`secure-verification/api.ts`、`passkey/api.ts`）：

```
POST /api/user/login?turnstile=...        密码登录（可加密密码）
POST /api/user/login/2fa                  2FA 第二步
POST /api/user/login/verify               登录态下的额外验证
POST /api/user/register                   注册
POST /api/reset_password                  重置密码
GET  /api/verification?email=...          发送邮箱验证码
POST /api/verify                          校验验证码
GET  /api/verify/methods?scope=...        当前操作可用的验证方式
POST /api/oauth/state                     OAuth state
GET  /api/oauth/:provider                 OAuth 登录回调换 token
POST /api/oauth/email/bind                邮箱绑定
POST /api/oauth/telegram/login            Telegram 登录
POST /api/oauth/wechat                    微信登录
POST /api/user/passkey                    注册 Passkey
POST /api/user/passkey/{login,register,verify}/{begin,finish}
POST /api/user/passkey/login/*            用户名无关的 Passkey 登录
```

- 登录响应是 `AuthBundle`：`{ user, session, access_token, access_expires_at }`（`stores/auth-store.ts:71-78`），并同时 `Set-Cookie` 刷新凭证。
- **敏感操作二次验证**：`X-Security-Proof: <proofToken>` + `singleUseAuthorization`，见 §3.3。

---

## 3. 权限机制（四层，缺一不可）

### 3.1 角色数值

`src/lib/roles.ts:21-26`：`GUEST=0, USER=1, ADMIN=10, SUPER_ADMIN=100`。判断全部用数值比较（`role >= ADMIN`）或严格等于（`role === SUPER_ADMIN`）。

### 3.2 四层控制

| 层 | 位置 | 行为 |
|---|---|---|
| 1. 路由守卫 | `_authenticated/route.tsx`、各 `*.tsx` 的 `beforeLoad` | 未登录 → `/sign-in?redirect=`；`/channels` `/users` `/models/*` `/redemption-codes` `/subscriptions` → role<ADMIN 跳 `/403`；`/system-settings/**` `/system-info` `/task-plugins` `/request-processing` → 非 SUPER_ADMIN 跳 `/403` |
| 2. 菜单过滤 | `use-sidebar-view.ts:60-80`、`use-sidebar-data.ts` 的 `requiredRole` | admin 组整体对 role<ADMIN 隐藏；超管项逐条 `requiredRole` |
| 3. 模块开关 | `HeaderNavModules`（pricing/rankings）、`SidebarModulesAdmin`（chat/console/personal/admin） | 可由后台与用户级配置关闭；关闭后菜单消失，**路由不一定拦截**（playground 例外） |
| 4. 服务端授权 | 后端中间件 | 真正的权限边界；前端任何跳过都只会拿到 403 |

### 3.3 操作级验证（Security Proof）

`features/auth/secure-verification/types.ts:27-95` 定义了 scope，例如：

```
channel.key.read / account.binding.bind / account.binding.unbind
admin.user.create / admin.user.manage / admin.user.binding.clear
access_token.generate / access_token.update / access_token.revoke
```

流程：`GET /api/verify/methods?scope=...` → 用户选择 `2fa | password | passkey | oauth | session` → `POST /api/verify` 换 `proofToken` → 业务请求带 `X-Security-Proof`（一次性）。重写时：一旦在 UI 上"看似确认"却没真正拿 proof，就会得到假成功，必须避免。

### 3.4 权限目录

`GET /api/authz/catalog` 返回管理员可分配权限矩阵（`features/users/api.ts:217`），用户编辑抽屉里的 `admin_permissions` 来自它。

---

## 4. 公共（无需登录）接口

| 端点 | 用途 | 证据 |
|---|---|---|
| `GET /api/status` | 全站配置：system_name/logo/version/oauth 开关/register 开关/货币/HeaderNavModules/SidebarModulesAdmin/Chats/docs_link/checkin_enabled/demo_site_enabled… | `lib/status-query.ts:19-140`（注释明确：全局、无用户上下文、无鉴权中间件） |
| `GET /api/notice` | 公告（允许缓存 revalidate，特意去掉 `no-store`） | `lib/api.ts:62-76` |
| `GET /api/about` | 关于页内容 | `features/about/api.ts` |
| `GET /api/home_page_content` | 首页内容 | `features/home/api.ts` |
| `GET /api/privacy-policy` `/api/user-agreement` | 法律文本 | `features/legal/api.ts` |
| `GET /api/pricing` | 模型广场/定价（可带 group/currency 等参数） | `features/pricing/api.ts` |
| `GET /api/rankings` | 榜单（period） | `features/rankings/api.ts` |
| `GET /api/setup` / `POST /api/setup` | 安装状态 / 提交安装 | `features/setup/api.ts` |

> `/api/status` 是所有开关的单一真源，且有 `localStorage['status']` 冷启动缓存（`status-query.ts:104-120`）。重写要做"缓存优先 + 后台刷新"，否则首屏会白。

---

## 5. 模块 → 接口覆盖（rg 统计，测试文件已排除）

按 feature 的 `api.ts` 去重后共约 **250 个端点模式**（`{id}` 归一化为 `:p`）。分布：

| 模块 | 端点数 | 代表端点 |
|---|---|---|
| channels | 43 | `/api/channel/`、`/api/channel/:id/test`、`/api/channel/batch`、`/api/channel/:id/key`、`/api/channel/:id/multi_key/manage`、`/api/channel/fetch_models`、`/api/channel/priority/reorder`、`/api/channel/:id/plugin_login` |
| models | 30 | `/api/models/`、`/api/models/search`、`/api/vendors`、`/api/deployments`、`/api/models/square_usage`、`/api/prefill_group` |
| subscriptions | 18 | 套餐 CRUD、`/api/user/subscription`、支付（stripe/creem/waffo） |
| profile / wallet | 16 / 16 | `/api/user/self`、`/api/user/setting`、`/api/user/topup*`、`/api/user/pay`、`/api/user/aff*`、`/api/user/checkin` |
| task-plugins | 12 | 插件 CRUD、市场源、request plugin 实例/试运行 |
| users | 12 | `/api/user/`、`/api/user/search`、`/api/user/manage`、`/api/user/:id/reset_passkey`、`/api/group/` |
| auth / passkey / verification | 10 + 7 + 7 | 见 §2.2 |
| keys | 10 | `/api/token/?p=&size=`、`/api/token/search`、`/api/token/batch`、`/api/token/:id/key` |
| system-settings | 10 (+custom-oauth 3, channel-affinity 2, policies 1) | `GET/PUT /api/option/`、`/api/option/passkey/domains`、`/api/option/payment_compliance`、日志清理任务 |
| redemption-codes | 8 | `/api/redemption/`、`/search`、批量 |
| security | 8 | 2FA、会话、绑定、访问令牌 |
| dashboard | 6 | `/api/data`、`/api/data/self`、`/api/data/users`、`/api/data/flow(/self)`、`/api/uptime/status` |
| system-info | 5 | `/api/system-info/instances`、`/stale-instances`、`/sync`、`/api/system-task/history` |
| usage-logs | 5 (+audit 2) | `/api/log`、`/api/mj`、`/api/task`、`/api/task/:id/artifacts` |
| model-pricing / performance-metrics | 3 / 3 | 定价快照、性能指标 |
| 其它 | 各 1 | about / home / pricing / rankings / setup / legal |

**分页参数不统一**（重写适配层必须逐接口对照）：
- 多数列表：`?p=1&page_size=10`（users、redemption、usage-logs、channels、models…）
- 令牌列表：`?p=1&size=10`（返回体仍是 `page_size`）
- 搜索类接口用独立路径（`/api/user/search`、`/api/token/search`、`/api/models/search`）并拼 query string

**金额单位**：`quota` 是整数单位，`quotaPerUnit`（默认来自 `/api/status`）表示 1 USD 对应多少 unit；`parseQuotaFromDollars`/`formatQuota` 负责换算（`lib/format.ts:87-136`）。展示还要按 `quota_display_type`（USD/CNY/CUSTOM/TOKENS）与 `custom_currency_exchange_rate` 转换。**不要**在前端把 quota 当美元硬编码。

---

## 6. 关键数据形状（实现时对齐）

### 6.1 `/api/status`（节选，大小写混用是事实）

```
system_name, logo, version, footer_html, server_address
github_oauth, github_client_id, discord_oauth, oidc_enabled, oidc_authorization_endpoint,
linuxdo_oauth, telegram_oauth, telegram_bot_name, passkey_login, wechat_login, wechat_qrcode,
turnstile_check, turnstile_site_key, email_verification,
register_enabled, password_login_enabled, password_register_enabled, oauth_register_enabled,
self_use_mode_enabled, demo_site_enabled, display_in_currency, display_token_stat_enabled,
quota_per_unit, quota_display_type, usd_exchange_rate, custom_currency_symbol,
custom_currency_exchange_rate, user_agreement_enabled, privacy_policy_enabled,
checkin_enabled, quota_remind_enabled, quota_remind_threshold, price,
docs_link, Chats, HeaderNavModules, SidebarModulesAdmin, custom_oauth_providers
```

证据：`features/auth/types.ts:90-150`、`lib/status-query.ts:60-95`、`lib/nav-modules.ts`、`features/profile/index.tsx:39-47`。

### 6.2 系统设置读写

- `GET /api/option/` → `{ success, message, data: SystemOption[] }`，每项 `{ key, value }`（`system-settings/types.ts:26-30`）。
- `PUT /api/option/` body `{ key, value }`（`types.ts:32-35`）——**一次一个键**。39 个设置页都是在这之上做批量提交。
- 例外：`PUT /api/option/passkey/domains`（409 表示冲突需处理）、`POST /api/option/payment_compliance`。

### 6.3 初始化

`GET /api/setup` → `{ success, data: { status: boolean, ... } }`；`POST /api/setup` 携带 `SelfUseModeEnabled` / `DemoSiteEnabled` 及数据库/管理员字段（`features/setup/api.ts:21-52`）。根路由与 `/setup` 都依赖 `status` 布尔值。

### 6.4 日志/任务

`/api/log`（普通日志，`p`/`page_size`/type/filter）、`/api/mj`（绘图）、`/api/task`（任务）、`/api/task/:id/artifacts`（产物）。类型 0-7 对应充值/消费/管理/系统/错误等（`usage-logs/$section.tsx:27`）。

---

## 7. 安全与隐私边界（重写必须遵守）

1. **不落盘令牌**：access token 只在内存；refresh 走 HttpOnly Cookie。禁止把 token 写 localStorage/日志/URL。
2. **密钥字段只写**：`/api/option/` 读取时密钥类字段返回空或掩码；界面显示"已配置/未配置"，不提供"查看明文"。原站 `defaultValues` 即空串（`system-settings/auth/index.tsx:35-70`）。
3. **不在前端保存支付/邮件/OAuth 凭据**：所有第三方流程都由后端发起或校验。
4. **错误信息可读但不过度**：不要把后端原始堆栈/URL 参数直接渲染。
5. **导出/复制**：密钥、兑换码、日志导出属于敏感操作，需明确提示，且不进浏览器历史。
6. **演示模式**：必须与真实请求物理隔离（独立 adapter/独立开关），任何"演示成功"都要有 UI 标识，不能复用生产 mutation。

---

## 8. 重写适配建议（与审计结论一致）

- 先做 **请求层**：`{success,message,data}` 解包 + 401 单飞刷新 + `X-Security-Proof` 注入 + 统一错误映射；这一层不对就全盘假成功。
- 再做 **状态层**：`/api/status` 缓存优先、`HeaderNavModules`/`SidebarModulesAdmin` 解析（含"空值=全开"的 fail-open 语义）、货币换算。
- 路由按 `routes.json` 生成，动态 section 用同一份 registry 驱动侧栏与页面分发，但**页面内容必须各自实现**。
- 未对接的接口在 `docs/API-STATUS.md` 标 `unverified`；演示数据要显式标注来源。
