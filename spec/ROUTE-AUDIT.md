# KBQ / new-api v1.0.0-rc.52 前端路由审计（只读基线）

- 审计对象：`/var/minis/workspace/new-api-v1.0.0-rc.52/web`（只读，未修改任何源码）
- 审计方式：`rg` 扫描 `src/routes/**`、生成树 `src/routeTree.gen.ts`、各模块 `section-registry`、侧边栏/顶栏配置与 `lib/legacy-route.ts`
- 机器可读清单：`routes.json`（87 个页面 + 4 个 layout + 11 个动态模板 + 13 个重定向）
- 本文件所有结论均带文件/行号证据；未依据菜单截图或常识补路由

---

## 一、总数与计数口径

### 1.1 原始事实

| 指标 | 数量 | 证据 |
|---|---|---|
| 路由文件数 | 66 | `rg --files src/routes \| wc -l` = 66 |
| 路由树节点（`*.update({`） | 65 | `routeTree.gen.ts`（root 不在 update 列表，故 66 文件 = 65 + root） |
| 含 `path` 的路由节点 | 63 | 另 2 个无 path 的是 `(auth)`、`_authenticated` 两个 pathless layout |
| 去除嵌套 layout 后的可寻址路由节点 | 62 | 63 − `system-settings/route.tsx`（有 path 但只渲染 `<Outlet/>`） |
| pathless / 纯 layout | 4 | `__root.tsx`、`(auth)/route.tsx`、`_authenticated/route.tsx`、`system-settings/route.tsx` |
| 重定向 / 兼容路由 | 13 | 见第四节，均无独立 UI |
| 动态路由模板 | 11 | 4 个 `$section` 族 + 8 个设置分组 `$section` |
| **可达页面（本审计口径）** | **87** | 38 个独立页面 + 49 个 section 展开页 |

### 1.2 87 是怎么算出来的

```
62 个可寻址路由节点
  = 38 个独立页面（一文件一页，含 /pricing/$modelId、/oauth/$provider、/chat/$chatId 等参数页各记 1）
  + 11 个动态模板（每个模板按 section registry 展开）
  + 13 个重定向节点（不计为页面）

展开：
  /dashboard/$section        4  (overview, models, flow, users)
  /models/$section           3  (metadata, vendors, deployments)
  /usage-logs/$section       3  (common, drawing, task)
  /system-settings/*/$section 39 (site 4 + auth 5 + billing 6 + models 5 + request-policies 2 + security 3 + content 7 + operations 7)
  = 49 个展开页

38 + 49 = 87
```

### 1.3 口径声明（避免重复计数 / 漏计）

**计入页面：** 每个可独立寻址、渲染独立屏幕的 URL。动态参数页若参数是有限枚举（`$section`）则逐个计入；若参数是开放集合（`$modelId`、`$chatId`、`$provider`、`$key`、`$error`）则整个模板记 1 页。

**不计入页面：**
- pathless layout 与嵌套 layout（4 个）：只提供壳/守卫，不渲染业务屏幕。
- 重定向节点（13 个）：`/register`、`/dashboard`、`/models`、`/usage-logs`、`/system-settings`、8 个 `/<group>` 索引。它们是兼容入口，重写时必须保留跳转行为，但不做 UI。
- 页内 tabs（如 `/dashboard` 的 models/flow/users、`/task-plugins` 的 installed/marketplace、抽屉内 tabs）：属于页面内状态，不是独立路由。
- 纯 query 状态（`?section=`、`?view=card|table`、`?period=`、`?type=`）：不是页面。
- 弹窗/抽屉/向导步骤：是页面子流程，计"页面内必做项"，不单独计入 87。

**角色口径：** `ROLE = {GUEST:0, USER:1, ADMIN:10, SUPER_ADMIN:100}`（`src/lib/roles.ts:21-26`）。

| 角色 | 页面数 |
|---|---|
| 公开（未登录） | 21 |
| 登录用户（含管理员亦可访问） | 15 |
| 管理员（role ≥ 10） | 12 |
| 超级管理员（role = 100） | 39 |
| **合计** | **87** |

---

## 二、按角色与模块的页面表

### 2.1 公开页（21）

| # | 路径 | 模块 | 说明 / 守卫 | 来源 |
|---|---|---|---|---|
| 1 | `/` | home | 落地页；内容来自 `GET /api/home_page_content` | `src/routes/index.tsx:23` |
| 2 | `/about` | about | `GET /api/about` | `about/index.tsx:23` |
| 3 | `/pricing` | pricing | 模块开关 `HeaderNavModules.pricing{enabled,requireAuth}`；`?view=card\|table` 等 9 个搜索参数 | `pricing/index.tsx:39` |
| 4 | `/pricing/$modelId` | pricing | 同上守卫；模型详情（API/apps/性能/计费表达式） | `pricing/$modelId/index.tsx:39` |
| 5 | `/rankings` | rankings | 开关 `HeaderNavModules.rankings`；`?period=today\|week\|month\|year` | `rankings/index.tsx:33` |
| 6 | `/setup` | setup | 安装向导；已安装则 `GET /api/setup` 后跳 `/` | `setup/index.tsx:24` |
| 7 | `/privacy-policy` | legal | `GET /api/privacy-policy` | `privacy-policy.tsx:23` |
| 8 | `/user-agreement` | legal | `GET /api/user-agreement` | `user-agreement.tsx:23` |
| 9 | `/oauth/$provider` | auth | 三方回调，`login\|bind\|verify` 三种模式 | `oauth/$provider.tsx:277` |
| 10 | `/sign-in` | auth | 已登录自动跳转；`?redirect=` 需校验 | `(auth)/sign-in.tsx:31` |
| 11 | `/sign-up` | auth | 已登录跳 `/dashboard` | `(auth)/sign-up.tsx:24` |
| 12 | `/forgot-password` | auth | 发送重置邮件 | `(auth)/forgot-password.tsx:23` |
| 13 | `/reset` | auth | `?email=&token=` 重置确认 | `(auth)/reset.tsx:26` |
| 14 | `/user/reset` | auth | 同一组件、另一条邮件链接路径，**必须保留** | `(auth)/user/reset.tsx:26` |
| 15 | `/otp` | auth | 2FA/OTP 挑战 | `(auth)/otp.tsx:23` |
| 16 | `/oauth` | auth | 微信授权落地点（渲染 null，纯副作用） | `(auth)/oauth.tsx:67` |
| 17 | `/401` | errors | 独立全屏错误页 | `(errors)/401.tsx:23` |
| 18 | `/403` | errors | 同上 | `(errors)/403.tsx:23` |
| 19 | `/404` | errors | 同上 | `(errors)/404.tsx:23` |
| 20 | `/500` | errors | 同上 | `(errors)/500.tsx:23` |
| 21 | `/503` | errors | 维护模式 | `(errors)/503.tsx:23` |

### 2.2 登录用户（15）

| # | 路径 | 模块 | 关键子流程 | 来源 |
|---|---|---|---|---|
| 22 | `/dashboard/overview` | dashboard | 概览面板：公告（含详情弹窗）、API 地址（可复制）、FAQ、Uptime、性能健康、摘要卡；面板显示开关 | `dashboard/$section.tsx` + registry:28 |
| 23 | `/dashboard/models` | dashboard | 模型调用分析：时间范围/粒度、筛选弹窗、7 类统计卡、趋势图、消费分布、性能概览、图表偏好持久化 | registry:33 |
| 24 | `/dashboard/flow` | dashboard | 请求流向图 + 节点筛选；admin 用 `/api/data/flow`，普通用户 `/api/data/flow/self` | registry:38 |
| 25 | `/keys` | keys | 令牌表；新建/编辑抽屉（额度/无限/过期/分组/auto group/模型限制/IP 白名单/跨组重试/一次生成 N 个）；单删、批删、批量启停、复制、CC-switch 导出 | `keys/index.tsx:36` |
| 26 | `/usage-logs/common` | usage-logs | 8 类日志筛选、管理员 all/self 视图切换、详情/提示词/图片/音频/失败原因/用户信息弹窗、导出、移动端卡片 | `usage-logs/$section.tsx:52` |
| 27 | `/usage-logs/drawing` | usage-logs | 绘图日志 + 任务详情/图片预览 | registry:31 |
| 28 | `/usage-logs/task` | usage-logs | 异步任务日志 + 详情 | registry:36 |
| 29 | `/usage-logs/audit` | usage-logs | 审计日志 + 字段级详情弹窗；非管理员仅 self | `usage-logs/audit.tsx:23` |
| 30 | `/wallet` | wallet | 余额/用量卡、充值表单、支付方式（支付宝/微信/Stripe/Creem/Waffo/Waffo Pancake）、确认弹窗、转账、账单历史、邀请返利、订阅套餐购买 | `wallet/index.tsx:28` |
| 31 | `/profile` | profile | 个人资料卡、语言偏好、侧边栏模块（个人级开关）、签到日历（`status.checkin_enabled`）、通知偏好 tab | `profile/index.tsx:23` |
| 32 | `/security` | security | 改密、2FA（绑定/备用码/关闭）、Passkey、邮箱/Telegram/微信绑定、访问令牌、登录会话、隐私、注销账号 | `security/index.tsx:23` |
| 33 | `/playground` | playground | 模型/分组选择、参数面板、流式输出、消息编辑/重生成/复制、错误重试、会话本地持久化；模块开关 `chat.playground` 关闭时跳 `/dashboard` | `playground/index.tsx:26` |
| 34 | `/chat/$chatId` | chat | 按索引取 `status.Chats` 预设，web 类型渲染 iframe 并注入 API Key；非法 id 跳 `/dashboard` | `chat/$chatId.tsx:33` |
| 35 | `/chat2link` | chat | 取第一个 web 预设 + 活动 Key 后跳转；无预设给 toast；无菜单入口 | `chat2link.tsx:30` |
| 36 | `/errors/$error` | errors | 登录态内的错误页（unauthorized/forbidden/not-found/internal-server-error/maintenance-error），未知值落 NotFound | `errors/$error.tsx:32` |

（表中 #22–#36 为 15 条；#25 起编号顺延自上一节，仅作阅读序号。）

### 2.3 管理员（12，role ≥ 10）

| 路径 | 模块 | 关键子流程 | 守卫证据 |
|---|---|---|---|
| `/dashboard/users` | dashboard | 用户增长/活跃图表、`GET /api/data/users` | registry `adminOnly` (line 43-44)；**路由本身不拦角色** |
| `/channels` | channels | 渠道表+卡片、优先级拖拽、批量模式、四段式编辑抽屉（Connection & Models / Routing & Mapping / Request & Response / Other Settings）、供应商选择 5 个 tab、20+ 弹窗（测试/余额/取模型/批量映射/多 Key/Codex 用量/Ollama/上游更新/标签/插件登录/风险确认…） | `channels/index.tsx:36` role<ADMIN→/403 |
| `/models/metadata` | models | 模型表、编辑抽屉 3 tab（metadata/pricing/channels&groups）、删除、详情/日志、同步向导、价格同步、广场排序、预填分组、缺失模型 | `models/$section.tsx:51` role<ADMIN→/403 |
| `/models/vendors` | models | 供应商表、新建/编辑弹窗（details/models 两 tab）、绑定模型、操作弹窗 | registry:31 |
| `/models/deployments` | models | 部署表、创建抽屉、续期/重命名/更新配置、上游冲突、访问守卫 | registry:36 |
| `/users` | users | 用户表、新建/编辑抽屉（含 `admin_permissions` 权限矩阵）、额度、删除、绑定、批量 | `users/index.tsx:41` role<ADMIN→/403 |
| `/redemption-codes` | redemption-codes | 兑换码表、新建抽屉（额度/过期/生成数量）、编辑/删除/批量删、导出、移动端列表 | `redemption-codes/index.tsx:34` |
| `/subscriptions` | subscriptions | 套餐表、新建/编辑抽屉、启停、重置订阅、用户订阅列表、购买弹窗、删除确认 | `subscriptions/index.tsx:25` role<ADMIN→/403 |
| `/system-info` | system-info | 实例/节点同步、失效实例、系统任务与历史 | `system-info/index.tsx:25` 非 SUPER_ADMIN→/403 |
| `/task-plugins` | task-plugins | Installed / Marketplace 两 tab、上传、详情抽屉、变更日志、市场源、安装/更新、请求插件编辑器/试运行/沙箱、JS 查看器 | `task-plugins/index.tsx:26` 非 SUPER_ADMIN→/403 |
| `/request-processing` | task-plugins | 有序实例列表（上移/下移整体保存）、实例编辑器、试运行、删除 | `request-processing/index.tsx:25` |
| `/oauth/plugin/$key/callback` | channels | 插件 OAuth 回调页，完成 `/api/channel/:id/plugin_login` | 位于 `_authenticated` 下，无额外角色断言 |

### 2.4 超级管理员 · 系统设置（39，role = 100）

守卫：`system-settings/route.tsx:25-33`，`role !== SUPER_ADMIN → /403`。

| 分组 | 页面（section id / 标题） | 数量 |
|---|---|---|
| Site & Branding | `system-info` 系统信息、`notice` 公告、`header-navigation` 顶栏导航、`sidebar-modules` 侧边栏模块 | 4 |
| Authentication | `basic-auth` 基础认证、`oauth` OAuth 集成、`passkey`、`bot-protection`、`custom-oauth` | 5 |
| Billing & Payment | `quota` 额度、`currency` 货币与显示、`model-pricing` 模型定价（models/unset-models/tool-prices/upstream-sync 四 tab）、`group-pricing` 分组定价、`payment` 支付网关、`checkin` 签到奖励 | 6 |
| Models | `global` 全局模型配置、`gemini`、`claude`、`grok`、`model-deployment` | 5 |
| Request policies | `routing` 会话与重试（含渠道亲和）、`health` 渠道健康 | 2 |
| Security & Limits | `rate-limit` 限流、`ssrf` SSRF、`token-limits` 令牌上限 | 3 |
| Console Content | `dashboard` 数据看板、`announcements`、`api-info`、`faq`、`uptime-kuma`、`chat` 聊天预设、`drawing` 绘图 | 7 |
| Operations | `behavior` 系统行为、`alerts` 性能指标、`email` 邮件、`worker` Worker 代理、`logs` 日志维护、`performance` 性能、`update-checker` 系统维护 | 7 |
| **合计** | | **39** |

设置页的通用交互（每个 section 都必须具备，非复制粘贴）：加载/保存/重置、脏表单离开拦截（`components/form-navigation-guard.tsx`）、密钥类字段只写（显示"已配置"而非回显）、JSON 编辑器校验（`utils/json-validators.ts`）、数字字段校验（`utils/numeric-field.ts`）。

---

## 三、动态路由与 section 注册表（11 个模板）

| 模板 | 合法值 | 非法值行为 | 证据 |
|---|---|---|---|
| `/dashboard/$section` | overview, models, flow, users | 重定向到默认 `overview` | `dashboard/$section.tsx:28-35` |
| `/models/$section` | metadata, vendors, deployments | 先判 `role<ADMIN→/403`，再回落 `metadata` | `models/$section.tsx:52-66` |
| `/usage-logs/$section` | common, drawing, task | 回落 `common`；非 common 会清掉 `?type` 并 `replace` | `usage-logs/$section.tsx:53-77` |
| `/system-settings/site/$section` | system-info, notice, header-navigation, sidebar-modules | 回落 `system-info` | `site/section-registry.tsx` |
| `/system-settings/auth/$section` | basic-auth, oauth, passkey, bot-protection, custom-oauth | 回落 `basic-auth` | `auth/section-registry.tsx` |
| `/system-settings/billing/$section` | quota, currency, model-pricing, group-pricing, payment, checkin | 回落 `quota` | `billing/section-registry.tsx` |
| `/system-settings/models/$section` | global, gemini, claude, grok, model-deployment | 回落 `global` | `models/section-registry.tsx` |
| `/system-settings/request-policies/$section` | routing, health | 回落 `routing` | `request-policies/section-registry.tsx` |
| `/system-settings/security/$section` | rate-limit, ssrf, token-limits | 回落 `rate-limit` | `security/section-registry.tsx` |
| `/system-settings/content/$section` | dashboard, announcements, api-info, faq, uptime-kuma, chat, drawing | 回落 `dashboard` | `content/section-registry.tsx` |
| `/system-settings/operations/$section` | behavior, alerts, email, worker, logs, performance, update-checker | 回落 `behavior` | `operations/section-registry.tsx` |

> 重写建议：把 section registry 当作"页面清单的唯一真源"。若新路由用扁平路径（如 `/settings/site/notice`），也必须在 manifest 中一一对应，且保留旧路径重定向。

---

## 四、重定向 / 兼容路由（13，必须实现跳转但不做 UI）

| 路径 | 目标 | 证据 |
|---|---|---|
| `/register` | `/sign-up`（保留 query） | `(auth)/register.tsx:21` |
| `/dashboard` | `/dashboard/overview` | `dashboard/index.tsx:23` |
| `/models` | `/models/metadata`（先判角色） | `models/index.tsx:25` |
| `/usage-logs` | `/usage-logs/common` | `usage-logs/index.tsx:23` |
| `/system-settings` | `/system-settings/site` | `system-settings/index.tsx:21` |
| `/system-settings/site` | `/site/system-info` | `site/index.tsx:24` |
| `/system-settings/auth` | `/auth/basic-auth` | `auth/index.tsx:24` |
| `/system-settings/billing` | `/billing/quota` | `billing/index.tsx:26` |
| `/system-settings/models` | `/models/global` | `models/index.tsx:25` |
| `/system-settings/request-policies` | `/request-policies/routing` | `request-policies/index.tsx:24` |
| `/system-settings/security` | `/security/rate-limit` | `security/index.tsx:26` |
| `/system-settings/content` | `/content/dashboard` | `content/index.tsx:26` |
| `/system-settings/operations` | `/operations/behavior` | `operations/index.tsx:26` |

### 旧站 legacy 映射（`src/lib/legacy-route.ts:22-90`，根路由 beforeLoad 全局拦截）

| 旧路径 | 新路径 |
|---|---|
| `/login` | `/sign-in`（保留 query） |
| `/forbidden` | `/403` |
| `/console` | `/dashboard` |
| `/console/topup` | `/wallet` |
| `/console/models` | `/models` |
| `/console/deployment` | `/models/deployments` |
| `/console/subscription` | `/subscriptions` |
| `/console/channel` | `/channels` |
| `/console/token` | `/keys` |
| `/console/playground` | `/playground` |
| `/console/redemption` | `/redemption-codes` |
| `/console/user` | `/users` |
| `/console/personal` | `/profile` |
| `/console/log` | `/usage-logs` |
| `/console/midjourney` | `/usage-logs/drawing` |
| `/console/task` | `/usage-logs/task` |
| `/console/chat` | `/dashboard` |
| `/console/chat/:id` | `/chat/:id` |
| `/console/setting?tab=X` | 12 个设置页映射（operation/dashboard/chats/drawing/payment/ratio/ratelimit/models/model-deployment/performance/system/other） |
| 其他 `/console/*` | `/dashboard` |

---

## 五、导航结构（页面可达性的第二证据源）

- **顶栏（公开/控制台共用）** `hooks/use-top-nav-links.ts:66-100`：Home `/`、Console `/dashboard`、Model Square `/pricing`、Rankings `/rankings`、Docs（`status.docs_link` 或 `/docs`）、About `/about`，均受 `HeaderNavModules` 开关控制。
- **侧边栏根导航** `hooks/use-sidebar-data.ts:36-190`：
  - Chat：Playground `/playground`、Chat（`type:'chat-presets'` 动态预设，指向 `/chat/$index`）
  - General：Overview `/dashboard/overview`、Dashboard `/dashboard/models`、API Keys `/keys`、Usage Logs `/usage-logs/common`、Audit Logs `/usage-logs/audit`、Task Logs `/usage-logs/task`（activeUrls 含 `/usage-logs/drawing`）
  - Personal：Wallet `/wallet`、Profile `/profile`、Security `/security`
  - Admin（`group.id==='admin'` 仅 role≥ADMIN 可见）：Channels、Models、Users、Redemption Codes、Subscriptions，以及 `requiredRole: SUPER_ADMIN` 的 System Info、Plugins、Request processing、System Settings
- **系统设置是"钻入式"二级侧栏**：`SYSTEM_SETTINGS_VIEW.pathPattern = /^\/system-settings(\/|$)/`（`config/system-settings.config.ts:76-90`），8 个分组全部展开成组内子项。
- **模块开关双层**：全局 `SidebarModulesAdmin`（设置页可改）+ 用户级 `SidebarModulesAdmin` 覆盖（`/profile` 侧边栏模块卡），URL→key 映射见 `hooks/use-sidebar-config.ts:103-127`。被关掉的模块不出现在菜单，但**路由仍可直达**（除 playground 有 `isSidebarModuleEnabled` 守卫）。

---

## 六、特殊合约与容易漏的页面 / 状态（重写验收重点）

1. **`/user/reset` 与 `/reset` 是两条真实存在的路径**（同一组件），后端邮件模板分别使用，删掉任何一条都会让找回密码链路断掉。`(auth)/reset.tsx` + `(auth)/user/reset.tsx`。
2. **`/oauth`（微信落地）渲染 `null`**，只做 `code` 换 token 再跳转。页面"看起来是空白"不等于可以不做；失败要落 `/sign-in` 并提示。`(auth)/oauth.tsx:38-64`。
3. **`/oauth/$provider` 有三种模式**：`login` / `bind` / `verify`，还要处理 Telegram 的 `telegram_bind=success|error` 与弹窗 `postMessage` 回传。`oauth/$provider.tsx:88-100,132-180`。
4. **`/chat2link`、`/oauth/plugin/$key/callback`、`/errors/$error` 无任何菜单入口**，只能由链接/流程到达；三者在 routeTree 中都存在，不能漏。
5. **`/dashboard` 的 4 个 section 是 4 个页面而不是 1 个页面**，其中 `users` 是管理员专属；`flow` 的数据源会按角色切换 self/all。
6. **`/dashboard/users` 的守卫是"漏的"**：`dashboard/$section.tsx` 只校验 section 合法性，不校验角色（对比 `models/$section.tsx` 有 role 判断）。重写时应显式给出 403/无权限态，而不是靠 API 报错。
7. **`/usage-logs/audit` 对普通用户也在菜单里**，但 `resolveLogsViewAccess` 会把非管理员强制成 `self`（`usage-logs/components/usage-logs-provider.tsx:31-35`）。空态要说明原因，不能显示"无数据"了事。
8. **登录态内还有一套错误页** `/errors/$error`（5 种），与公开的 `/401`…`/503` 并存，样式壳不同（带 Header/搜索/主题切换）。两套都要有。
9. **13 个重定向入口 + 19 条 legacy 映射**：`/console/*`、`/login`、`/forbidden`、`?tab=` 系列设置深链。重写后旧书签/旧邮件链接必须仍能落到正确页面。
10. **`/setup` 是四步向导且与根守卫联动**：未安装时根路由 `beforeLoad` 会强制跳 `/setup`（`__root.tsx:124-140`），已安装访问 `/setup` 会跳 `/`。四个步骤（Database / Admin / Usage mode / Complete）都算覆盖。
11. **`/system-settings/site/header-navigation` 与 `sidebar-modules` 是"配置页面可见性"的元页面**，直接影响其它 80 多个页面的可达性；必须能真正写回并即时生效（`HeaderNavModules`、`SidebarModulesAdmin`）。
12. **设置页的密钥字段只写**：GitHub/Discord/OIDC/Telegram/WeChat client secret、SMTP 密码、支付密钥、io.net api_key、Turnstile secret。原站的 `defaultValues` 里是空串而非回显（如 `auth/index.tsx:35-70`），重写也不能把密钥读回前端或写进日志。
13. **`/models/model-deployment`（设置）与 `/models/deployments`（实例）是两件事**，标题相近、数据源不同（`model_deployment.ionet.*` vs 部署实例 API），不要合并。
14. **`/subscriptions` 是管理员套餐管理，不是用户购买页**；用户购买在 `/wallet` 的订阅套餐卡里（`wallet/components/subscription-plans-card.tsx` → `subscription-purchase-dialog`）。
15. **`/pricing` 与 `/rankings` 可被后台关闭或要求登录**（`HeaderNavModules.pricing/rankings`），守卫失败时 `getModuleAccessForGuard` **关闭时按 disabled + requireAuth 处理**（`lib/nav-modules.ts:181-191`），即网络失败时页面会跳 `/`，重写要保留这个保守策略或明确改为可重试错误页。
16. **`/docs` 是原站的一个死链**：`docs_link` 为空且 `docs` 模块未关时，顶栏会生成 `/docs`，但路由树里没有 `/docs`（`use-top-nav-links.ts:93-97` + `rg --files src/routes` 无 docs）。原站落到 notFoundComponent。重写要么补 docs 页，要么在无链接时不渲染该入口，不能造一个假文档页。
17. **`/chat/$chatId` 的 id 是预设数组下标**（`chat/$chatId.tsx:38-44`），不是数据库 id；非整数直接跳 `/dashboard`。

---

## 七、审计结论（给主会话 / Opus 的硬指标）

- 需要交付 **87** 个可达页面：公开 21、用户 15、管理员 12、超管设置 39。
- 另需实现 **13** 个重定向入口与 **19** 条 legacy 映射，以及 **4** 个壳层（公开壳、认证壳、登录后壳、设置钻入式侧栏）。
- 页面内必做子流程：至少覆盖本文表格中列出的弹窗/抽屉/页签；`routes.json` 的 `flows` 字段逐页列出。
- 任何"一个 GenericPage 套标题"的做法都无法满足：39 个设置页的字段、6 个计费页的编辑器、渠道的 20+ 弹窗、模型的双抽屉，都无法由同一份配置生成。
- 计数复核方法：`python3 build-routes.py` 会重算并断言 `pages == 87`、`settingsSections == 39`。
