# modules/settings — MANIFEST

超管系统设置模块：8 个分组共 39 个子页。本文件按 2026-12-08 补齐阶段结束后的代码逐页核对，以 `registry.ts`、`pages/*.tsx`（含 `pricing-*`、`payment-pancake.tsx`、`policy-decision.tsx` 子文件）、`schema.ts`、`api.ts`、`demoData.ts` 为准。

## 通用约定

| 项 | 实际行为 |
| --- | --- |
| 出口 | [index.ts](index.ts)：`routes`（由 `SECTIONS` 生成 39 个 `/system-settings/<group>/<id>` 键）、`SettingsShell`、`SettingsProvider`、`configureSettingsModule`、`GROUPS`、`SECTIONS`、`findSection`、`resolveSettingsPath`、`SETTINGS_ENDPOINTS`、`SECRET_KEYS`、demo/live 适配器工厂 |
| 挂载 | `router.tsx` 中 `/system-settings/:group[/:section]` 用 `root()` 包裹并渲染 Core `pages/settings/Settings.tsx`。该文件注入 Core `api()` 作为 transport，再渲染 `<SettingsShell pathname mode role navigate>`。`routes` 里的子页组件依赖 `useSettings()`，**必须**放在 `SettingsProvider` 内渲染，单独挂载会抛错 |
| 权限 | 全部 39 页要求 `role === 100`，有两层校验：路由层 `RequireRole exact=100`（不满足时跳 `/403`），`SettingsShell` 内部 `role !== 100` 时渲染 403 面板「仅超级管理员可访问系统设置」 |
| 路径 | 非法分组回落到 `site/system-info`，非法子页回落到该分组默认页（`resolveSettingsPath`），由 Shell 用 replace 导航到规范路径 |
| 壳层 | 桌面端为左侧分组导航，带关键词搜索（匹配标题、id、keywords）。手机端为顶部菜单按钮加抽屉，Esc 可关闭。切页后焦点移到 h1。加载时显示骨架屏。`GET /api/option/` 失败时显示错误框和「重试」，并提示检查 401/403 |
| 表单 | `useOptionForm`：读取快照 → 编辑 → 计算差异 → 对每个变更键 `PUT /api/option/ {key,value}`。部分键写入失败时，如实报告哪些键已写入。`FormActions` 显示「n 项未保存」（`aria-live`），「重置」前确认「放弃未保存的修改？」。切换子页或分组时有未保存守卫「有未保存的修改」，另外挂了 `beforeunload` |
| 密钥 | `SECRET_KEYS`（24 个，含 `WaffoPancakePrivateKey`）和 `isSecretKey()` 后缀规则命中的键，其值永远不进入 `options`，只记录 `configured` / `empty` / `unknown`。`SecretField` 显示「已配置 / 未配置」，留空表示不修改。演示仓库只记录"已配置"，不存值 |
| 演示 | `createDemoAdapter()` 不持有任何 fetch 引用，状态存在 localStorage 键 `kbq-s-demo-v1`，延迟约 120–220ms。Shell 顶部有演示条和「重置演示数据」按钮（需确认）。外部副作用一律抛 `demo-blocked` 错误：「演示模式不会…请切换到真实 API 模式并由后端执行」 |
| live 包络 | `call()`：`success !== true`（包括 HTTP 200 + `success:false`）一律抛 `SettingsApiError`。`rawCall()` 给 Passkey 域名用，以便读取 409 预览体。`paymentCall()` 给 Waffo Pancake 三个端点用：它们以 `message:"success"` 表示成功，没有 `success` 字段 |

**verified 的含义**：`schema.ts` 的 `ENDPOINTS` 全部标为 `verified: true`。这只表示路径和请求体已对照 `v1.0.0-rc.52` 的前端 `web/src/features/system-settings/**` 及 `controller/option.go`、`router/api-router.go` 源码，**没有与真实后端联调过**。下文"端点"一栏如果没有特别说明，指的是通用的 `GET /api/option/` 加逐键 `PUT /api/option/`。

---

## site：站点

| 路由 | 主要字段（option 键） | 弹窗 / 交互 | 演示 / 诚实状态 |
| --- | --- | --- | --- |
| `/system-settings/site/system-info` 站点信息 | `SystemName` `Logo` `Footer` `About` `HomePageContent` `ServerAddress` `TaskPublicAddress` `general_setting.docs_link` `legal.user_agreement` `legal.privacy_policy` | 首页内容按格式识别为 URL（iframe）/ JSON / Markdown；「测试连通」由浏览器请求 `<ServerAddress>/api/status` | 演示态不发请求，只提示"演示模式不会访问外部地址" |
| `/system-settings/site/notice` 公告通知 | `Notice` | 检测到 HTML 时给出 warning | — |
| `/system-settings/site/header-navigation` 顶栏导航 | `HeaderNavModules`（JSON） | 可视化 / JSON 切换；JSON 无法解析时显示 danger 提示；有顶栏预览 | — |
| `/system-settings/site/sidebar-modules` 侧栏模块 | `SidebarModulesAdmin`（JSON） | 可视化 / JSON 切换；将隐藏「系统设置」入口时给出 warning | — |

## auth：登录与认证

| 路由 | 主要字段 | 弹窗 / 交互 | 演示 / 诚实状态 / 端点 |
| --- | --- | --- | --- |
| `/system-settings/auth/basic-auth` 基础认证 | `PasswordLoginEnabled` `RegisterEnabled` `PasswordRegisterEnabled` `EmailVerificationEnabled` `EmailDomainWhitelist` `EmailDomainRestrictionEnabled` `EmailAliasRestrictionEnabled` | 会导致没有任何可用登录方式时显示 danger 提示；未配置 SMTP 时显示 warning；「注册时的协议确认」卡片说明后端没有独立开关（协议正文非空即要求勾选） | — |
| `/system-settings/auth/oauth` OAuth 登录 | GitHub、Discord、OIDC、Telegram、LinuxDO、微信 6 个提供商分页签，各自的 client_id / enabled 等。只写字段：`GitHubClientSecret` `discord.client_secret` `oidc.client_secret` `telegram.client_secret` `LinuxDOClientSecret` `WeChatServerToken` | 根据 `ServerAddress` 生成回调地址，未设置时显示 warning；OIDC 可「自动发现」端点 | 发现：`POST /api/custom-oauth-provider/discovery`（后端代取），演示态拒绝 |
| `/system-settings/auth/passkey` Passkey | `passkey.enabled` `rp_display_name` `rp_id` `legacy_rp_ids` `origins` `allow_insecure_origin` `user_verification` `attachment_preference` | 域名字段两段式提交：先 `preview:true` 预览影响，再弹「更改 / 移除兼容 Passkey 域名？」确认。移除域名时需输入「移除」。显示生效 RP ID 预览，与当前站点不符时给 warning；当前来源不在 origins 列表中时显示 warning | `PUT /api/option/passkey/domains`，409 时读取 `data` 中的 `PasskeyDomainChange`。演示态模拟每个被移除域名影响 3 个凭据 |
| `/system-settings/auth/bot-protection` 人机验证 | `TurnstileCheckEnabled`；`TurnstileSiteKey` 与 `TurnstileSecretKey` 都作为只写字段提交（Site Key 虽是公开值，本页也不回显） | 开启开关时显示 warning（"密钥错误会导致包括管理员登录在内的入口全部验证失败"）；保存时先写密钥，最后写开关 | 演示保存时标注"未写入任何服务器" |
| `/system-settings/auth/custom-oauth` 自定义 OAuth | 提供商列表：名称、slug、端点、client_id、client_secret（只写）、启用状态 | 新建 / 编辑 Modal（可 OIDC 自动发现，有放弃修改确认）；启用 / 停用；删除需输入 slug；空态；刷新按钮 | `GET/POST /api/custom-oauth-provider/`、`PUT/DELETE /api/custom-oauth-provider/:id`。live 返回的 secret 被丢弃，只保留 `has_secret`。演示态 slug 重复时返回 409，发现功能拒绝 |

## billing：计费

| 路由 | 主要字段 | 弹窗 / 交互 | 演示 / 诚实状态 / 端点 |
| --- | --- | --- | --- |
| `/system-settings/billing/quota` 额度 | `QuotaForNewUser` `QuotaForInviter` `QuotaForInvitee` `quota_setting.trust_quota_usd` `quota_setting.pre_consume_multiplier` `quota_setting.enable_free_model_pre_consume` `TopUpLink` | 同时显示折合美元；未完成支付合规确认时显示 danger 提示 | — |
| `/system-settings/billing/currency` 货币与显示 | `QuotaPerUnit` `general_setting.quota_display_type` `USDExchangeRate` `general_setting.custom_currency_symbol` `general_setting.custom_currency_exchange_rate` `DisplayInCurrencyEnabled` `DisplayTokenStatEnabled` | 修改额度单位时显示 warning | — |
| `/system-settings/billing/model-pricing` 模型定价 | 11 张定价表（与后端 `modelPricingOptionKeys` 一致）：`ModelPrice` `ModelRatio` `CompletionRatio` `CacheRatio` `CreateCacheRatio` `ImageRatio` `AudioRatio` `AudioCompletionRatio` `billing_setting.billing_mode` `billing_setting.billing_expr` `billing_setting.plugin_billing_expr`；另有 `ExposeRatioEnabled` 和 `tool_price_setting.prices` | 视图切换：模型价格 / 未定价模型（渠道已启用但没有价格的模型）/ 工具价格 / 上游同步。模型价格表支持可视化 / JSON 切换、搜索、删除（确认「从所有倍率表中删除该模型？」）。单模型「计费设置」抽屉（`pricing-editor.tsx`）：按 Token 倍率 / 按次价格 / 表达式与阶梯（可视化阶梯或源码，加请求附加规则），任务插件模型可写插件表达式；内含请求模拟（`pricing-simulate.tsx`，浏览器内解析表达式，不用 eval，结果标「模拟」，不含分组倍率）；「应用到草稿」后需点页面底部保存。定价问题提示（插件价格未设置 / 用量字段不兼容 / 插件已不再提供该模型）可直接打开对应模型。上游同步：选择上游 → 拉取对比 → 选择差异 → 「应用上游价格？」确认，写入草稿 | 打开页面先读定价快照 `GET /api/option/model_pricing` 和 `GET /api/option/model_pricing/issues`；保存时只把改动过的模型以 `PATCH /api/option/model_pricing {changes:[{model_name,expected_version,pricing,reset?}]}` 提交，任一模型版本不符则整批拒绝（409），页面显示「版本冲突，未保存任何模型价格」并可「重新加载最新定价」（确认后放弃定价草稿）。公开倍率与工具价格仍逐键 PUT。快照加载失败时禁止保存。另用 `GET /api/channel/models_enabled`、`GET /api/ratio_sync/channels`、`POST /api/ratio_sync/fetch`。演示态版本检查同样生效，上游同步返回固定示例且只有第一个上游成功 |
| `/system-settings/billing/group-pricing` 分组定价 | `GroupRatio` `TopupGroupRatio` `UserUsableGroups` `GroupGroupRatio` `AutoGroups` `MaxTokenAutoGroups` `DefaultUseAutoGroup` `group_ratio_setting.group_special_usable_group` | 分组表；删除分组需输入分组名；自动分组缺少倍率时显示 warning；JSON 无法解析时停用可视化编辑；导入 / 导出 | — |
| `/system-settings/billing/payment` 支付 | 页签：通用（易支付、充值、支付方式、金额选项、折扣）、Stripe、Creem（产品 Modal）、Waffo、Pancake。27 个普通键；只写字段：`EpayKey` `payment_setting.epay_merchant_private_key` `StripeApiSecret` `StripeWebhookSecret` `CreemApiKey` `CreemWebhookSecret` `WaffoApiKey` `WaffoPrivateKey` `WaffoSandboxApiKey` `WaffoSandboxPrivateKey` | 合规确认卡片：确认弹窗需输入指定文本。live 下未确认合规时锁定表单；有网关配置概况；支付方式 / 产品可增删改和排序。Pancake 页签（`payment-pancake.tsx`）：输入商户 ID 与 API 私钥（只写，都不改时后端用已保存凭据）→ 读取目录校验凭据并列出店铺/商品 → 选择已有店铺+商品或新建一对（返回地址为空时先确认「支付返回地址为空」）→「保存绑定」一次写入，不受底部「保存设置」影响 | `POST /api/option/payment_compliance {confirmed:true}`；Pancake：`GET /api/option/waffo-pancake/catalog`、`POST /api/option/waffo-pancake/pair`、`POST /api/option/waffo-pancake/save`。演示态拒绝合规提交和 Pancake 三个操作，并提示"演示模式：没有可用的支付通道"，"配置完整"只表示字段已填写 |
| `/system-settings/billing/checkin` 签到 | `checkin_setting.enabled` `min_quota` `max_quota` | — | — |

## models：模型

| 路由 | 主要字段 | 备注 |
| --- | --- | --- |
| `/system-settings/models/global` 全局 | `global.pass_through_request_enabled` `global.thinking_model_blacklist` `global.chat_completions_to_responses_policy` `general_setting.ping_interval_enabled` `general_setting.ping_interval_seconds` | Responses 转换处有实验性 warning |
| `/system-settings/models/gemini` Gemini | `gemini.safety_settings` `version_settings` `supported_imagine_models` `thinking_adapter_enabled` `thinking_adapter_budget_tokens_percentage` `function_call_thought_signature_enabled` `remove_function_response_id_enabled` | — |
| `/system-settings/models/claude` Claude | `claude.model_headers_settings` `default_max_tokens` `thinking_adapter_enabled` `thinking_adapter_budget_tokens_percentage` | — |
| `/system-settings/models/grok` Grok | `grok.violation_deduction_enabled` `violation_deduction_amount` | — |
| `/system-settings/models/model-deployment` 模型部署 | `model_deployment.ionet.enabled`，只写字段 `model_deployment.ionet.api_key` | 启用但未配置 Key 时校验报错。「测试连接」调用 `adapter.testIoNetConnection` → `POST /api/deployments/settings/test-connection`（verified：rc.52 `controller/deployment.go` TestIoNetConnection、`features/models/api.ts` testDeploymentConnectionWithKey）：输入框有新 Key 时带 `{api_key}`（保存前即可测试），留空发 `{}` 由后端用已保存的 Key；成功显示 `hardware_count` / `total_available`，失败显示后端消息（`api_key is required` 等译成中文）。Key 只进请求体、不回显。演示态诚实拒绝「演示模式不会连接 io.net 测试 API Key」 |

## request-policies：请求策略

| 路由 | 主要字段 | 弹窗 / 交互 | 端点 / 演示 |
| --- | --- | --- | --- |
| `/system-settings/request-policies/routing` 路由与重试 | `RetryTimes` `AutomaticRetryStatusCodes`，`channel_affinity_setting.` 下的 `enabled` `session_mode` `switch_on_success` `keep_on_channel_disabled` `max_entries` `default_ttl_seconds` `rules` | 规则表：可视化 / JSON 切换、排序、编辑 Modal（key 来源可排序）、删除确认、「追加模板规则？」确认。亲和缓存统计：清空全部需输入「清空」，按规则清空只需确认。「决策记录预览」（`policy-decision.tsx`）按当前草稿推演一次示例请求的选渠道 / 重试 / 停止过程，标注「示例」，不调用后端 | `GET/DELETE /api/option/channel_affinity_cache`。保存时逐键 PUT，没有使用原版 `PATCH /api/option/request_policy`。演示态的缓存统计为本地模拟并注明 |
| `/system-settings/request-policies/health` 渠道健康 | `AutomaticDisableChannelEnabled` `AutomaticEnableChannelEnabled` `ChannelDisableThreshold` `AutomaticDisableStatusCodes` `AutomaticDisableKeywords`，`monitor_setting.` 下的 `auto_test_channel_enabled` `auto_test_channel_minutes` `channel_test_concurrency`（1–32） `channel_test_mode`（3 种） | 状态码规则校验 | 同上，逐键 PUT |

## security：安全

| 路由 | 主要字段 | 弹窗 / 交互 |
| --- | --- | --- |
| `/system-settings/security/rate-limit` 速率限制 | `ModelRequestRateLimitEnabled` `DurationMinutes` `Count` `SuccessCount` `ModelRequestRateLimitGroup`（JSON） | 分组限制：可视化 / JSON 切换、删除确认、空态；JSON 无法解析时显示 danger 提示 |
| `/system-settings/security/ssrf` SSRF 防护 | `fetch_setting.` 下的 `enable_ssrf_protection` `allow_private_ip` `domain_filter_mode` `domain_list` `ip_filter_mode` `ip_list` `allowed_ports` `apply_ip_filter_for_domain` | 关闭防护时显示 danger 提示，白名单为空时显示 warning |
| `/system-settings/security/token-limits` 令牌限制 | `token_setting.max_user_tokens` | — |

## content：内容

| 路由 | 主要字段 | 弹窗 / 交互 |
| --- | --- | --- |
| `/system-settings/content/dashboard` 控制台面板 | 数据看板 `DataExportEnabled` `DataExportInterval` `DataExportDefaultTime`；概览面板开关 `console_setting.{announcements,api_info,faq,uptime_kuma}_enabled`（两个独立表单） | — |
| `/system-settings/content/announcements` 系统公告 | `console_setting.announcements`（最多 100 条，Markdown，时间） | 通用 `ListSection`：可视化 / JSON 切换、全选和批量删除、排序、添加 / 编辑 Modal、删除确认、空态、校验失败时显示 danger 提示 |
| `/system-settings/content/api-info` API 地址 | `console_setting.api_info`（最多 50 条） | 同上 |
| `/system-settings/content/faq` 常见问题 | `console_setting.faq`（最多 100 条） | 同上，另有搜索 |
| `/system-settings/content/uptime-kuma` Uptime Kuma | `console_setting.uptime_kuma_groups`（最多 20 组，URL + slug） | 可视化 / JSON 切换 |
| `/system-settings/content/chat` 聊天预设 | `Chats`（JSON） | URL 模板占位符说明；「链接预览」按原版 `resolveChatUrl` 规则用示例令牌和站点地址替换占位符；搜索、排序、添加 / 编辑 Modal、删除确认、空态、JSON 不合法时显示 danger 提示 |
| `/system-settings/content/drawing` 绘图 | `DrawingEnabled` `MjNotifyEnabled` `MjAccountFilterEnabled` `MjForwardUrlEnabled` `MjModeClearEnabled` `MjActionCheckSuccessEnabled` | 未启用绘图时子项禁用 |

## operations：运维

| 路由 | 主要字段 | 弹窗 / 交互 | 端点 / 演示 / 诚实状态 |
| --- | --- | --- | --- |
| `/system-settings/operations/behavior` 系统行为 | `DefaultCollapseSidebar` `DemoSiteEnabled` `SelfUseModeEnabled` | 演示站模式有 warning | — |
| `/system-settings/operations/alerts` 性能指标 | `perf_metrics_setting.` 下的 `enabled` `flush_interval` `bucket_time` `retention_days` | — | — |
| `/system-settings/operations/email` 邮件 SMTP | `EmailProvider`（smtp / resend）、`SMTPServer` `SMTPPort` `SMTPAccount` `SMTPFrom` `SMTPSSLEnabled` `SMTPStartTLSEnabled` `SMTPInsecureSkipVerify` `SMTPForceAuthLogin` `ResendFrom` `QuotaRemindEnabled` `QuotaRemindThreshold`；只写字段 `SMTPToken` `ResendApiKey` | 跳过证书校验时显示 warning；有测试发信卡片 | rc.52 **没有**测试发信端点：live 和演示都诚实拒绝，live 提示用「忘记密码」流程实际验证 |
| `/system-settings/operations/worker` Worker 代理 | `WorkerUrl` `WorkerAllowHttpImageRequestEnabled`，只写字段 `WorkerValidKey` | 使用 http:// 地址时显示 warning | — |
| `/system-settings/operations/logs` 日志 | `LogConsumeEnabled` `log_setting.user_export_enabled` `log_setting.max_range_days` `system_task_setting.retention_days` | 清理历史日志：选择时间点，确认需输入「清理日志」，以后台任务执行并轮询进度。服务器日志文件：可按数量或天数清理（危险确认）；服务器未设置日志目录时显示"无需清理" | `POST /api/system-task/log-cleanup?target_timestamp=`、`GET /api/system-task/:id`、`GET /api/system-task/current?type=log_cleanup`、`GET/DELETE /api/performance/logs`。演示态只修改本地模拟数据并注明 |
| `/system-settings/operations/performance` 性能与缓存 | `performance_setting.` 下的 `disk_cache_enabled` `disk_cache_threshold_mb` `disk_cache_max_size_mb` `disk_cache_path` `monitor_enabled` `monitor_cpu/memory/disk_threshold` | 统计卡片；清理磁盘缓存、重置统计（危险确认）；GC | `GET /api/performance/stats`、`DELETE /api/performance/disk_cache`、`POST /api/performance/reset_stats`、`POST /api/performance/gc`。演示态拒绝 GC，其余只改本地模拟 |
| `/system-settings/operations/update-checker` 更新检查（页内标题「系统维护」） | 只读：当前版本和启动时间（来自 Core `useSession().status`）；浏览器本地偏好：版本通道（全部 / 仅正式版）、打开时自动检查、已忽略版本 | 检查更新；发现新版本时可查看更新说明（Markdown）、打开发行页、忽略此版本或恢复提醒；「应用升级」卡片说明后端没有在线升级接口，需按部署方式手动升级 | 与原版一致，由浏览器直读上游 GitHub releases 列表（10 秒超时，限流和格式异常都如实报错，绝不假装"已是最新"）。偏好只存在当前浏览器，后端没有对应设置项。演示态拒绝检查，也不自动检查 |

---

## 已知缺口

1. 路由/健康页没有使用原版的批量接口 `PATCH /api/option/request_policy`，改为逐键 `PUT /api/option/`，中途失败时已写入的键会保留并如实报告。
2. 模型定价已改用版本化的 `PATCH /api/option/model_pricing`；但模型价格写入成功后，公开倍率或工具价格的逐键写入若失败，会出现部分保存（页面会刷新定价基线并报告）。表达式解析与请求模拟只是浏览器内预览，实际扣费以后端 `pkg/billingexpr` 为准。
3. 模型部署设置页的 io.net 连接测试已接入（见上表）；尚未与真实 io.net 联调，演示态不连接。
4. 测试发信在 rc.52 没有后端端点，live 下也不可用。
5. 决策记录预览是按草稿推演的示例，不读取真实请求日志。
6. 更新检查的偏好（通道、自动检查、忽略版本）只存在当前浏览器，换浏览器后丢失。
7. `schema.ts` 中更新检查的 URL 含原版仓库路径，只用于请求，不出现在 UI 文案中。若需替换为 KBQ 自己的发行源，需改 `ENDPOINTS.updateCheck`。
8. 所有端点都没有与真实后端联调过。live 写入前应先在测试实例上确认 `GET /api/option/` 的键集合与本模块一致。
