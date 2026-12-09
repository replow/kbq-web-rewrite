# modules/admin — MANIFEST

管理员运营模块：8 个页面组件，覆盖 10 个路由键（`/models/*` 三个键共用一个组件），另有 `pages/PluginCallbackGate.tsx` 挂在 `/oauth/plugin/:key/callback`。本文件按 2026-12-08 补齐阶段结束后的代码逐页核对，以 `pages/*.tsx`、`api.ts`、`ops-live.ts`、`context.tsx`、`demo/*.ts` 为准。

## 通用约定

| 项 | 实际行为 |
| --- | --- |
| 出口 | [index.ts](index.ts)：`routes`、各页面组件与 `PluginCallbackGate`、`useAdmin`、`AdminProvider`、`coreHttp`、`getDemoApi`、`resetAdminDemo`、`createLiveApi`、`AdminApiError`、`ADMIN_ENDPOINTS`、`LIVE_MISSING_MSG`、`LIVE_PROVIDERS`、`OpsApi` 类型、全部领域类型与 `ROLE_*` 常量。页面子文件（`channels-*`、`models-*`、`users-*`、`plugins-*` 等）是内部实现，不导出 |
| 挂载 | `src/routes/router.tsx` 直接导入 `pages/*`。`/models/:section` 由 `Section allowed={['metadata','vendors','deployments']}` 校验，非法值重定向到 `/models/metadata`。页面内 `Models` 读 `useParams().section` |
| 权限 | 只在路由层校验：`RequireRole`，`admin = role ≥ 10`，`root = role === 100`，不满足时 `<Navigate to="/403">`。页面组件内部**没有**角色拦截（`context.tsx` 头部注释说"页面内再做一次 403 守卫"，与代码不符）。页面里的 `role` 只用于按钮可用性，例如用户页的提权、部署页的系统设置链接 |
| 模式 | `useAdmin()` 依据 Core `getMode()` 选择实现：`demo` 时用 `getDemoApi()`（外包一层 `withDemoProof`），`live` 时用 `createLiveApi(coreHttp, requestProof)` 单例。`AdminApi` 继承 `ops-live.ts` 的 `OpsApi`（渠道 / 模型运维扩展） |
| 演示数据 | `demo/*` 的数据持久化在 localStorage，键为 `kbq.admin.demo.*`（如 `kbq.admin.demo.users.v2`），刷新页面后仍在，用 `resetAdminDemo()` 清空并按种子重建。每次调用延迟 120–300ms，校验失败抛中文 `Error`。演示态业务数据零网络。写操作 toast 带「（演示）」或「（演示数据，未写入后端）」标注。 |
| 密钥 | 渠道只记 `key_count`，编辑时密钥留空表示不修改。兑换码列表只显示掩码，live 适配层收到完整 key 后立即掩码。部署 secret env 只写不回显。插件 secret 配置只存「已配置」 |
| live 包络 | `unwrap()`：`success:false` 一律抛 `AdminApiError`，HTTP 200 也一样。测试渠道、余额、部署设置、任务历史 total 这几处结果在包络顶层，因此直接读原始响应 |
| 安全验证 | 已接通，前端不再阻止 proof 操作。`useAdmin()` 默认注入 Core `useSecureVerification().requestProof`（`GET /api/verify/methods` → `POST /api/verify`）。live：`withProof` 先弹验证对话框取一次性 proof，再以 `X-Security-Proof` 头 + `singleUseAuthorization` 发请求，`coreHttp` 透传请求头。demo：`withDemoProof` 按相同 scope 弹同一对话框（由 Core 演示处理器应答），通过后才调用演示仓库。用户取消时操作不执行，页面静默结束。涉及的 scope：`admin.user.create/update/manage/delete/2fa.disable/passkey.reset/binding.clear`、`channel.key.read` |
| 通用 UI 态 | 列表统一用 `DataTable`（`loading`、`error`+重试、`empty`），表格在 `.table-wrap` 内局部滚动，窄屏可切换为卡片。抽屉表单用 `useUnsavedGuard` 防止误关。危险操作走 `useConfirm({ danger, typeToConfirm })` |

**verified 的含义**：`api.ts` 的 `ENDPOINTS` 全部标为 `verified: true`。这只表示路径、方法和参数已对照 `v1.0.0-rc.52` 的前端 `web/src/features/*/api.ts` 及相关 `controller/*.go` 源码，**没有与真实后端联调过**。

---

## /channels：渠道管理（role ≥ 10）

- 组件：`pages/Channels.tsx`，子文件 `pages/channels-ops.tsx`（运维对话框与卡片视图）、`pages/channels-form.tsx`（表单确认对话框、映射批量、高级自定义路由编辑器）。
- 列表列：ID、名称（含备注）、类型、状态（启用 / 手动禁用 / 自动禁用）、分组、标签、模型数、优先级（行内可编辑）、权重、响应、余额 / 已用。表头可点击排序。
- 视图：`?view=card` 切换为卡片列表（`ChannelCards`），其余为表格。
- 筛选（URL 参数）：关键词 `q`（名称/ID/地址/备注）、模型 `model`、类型 `type`（按内置 / 插件 / 网关 / 自定义分组）、状态 `status`、分组 `group`、标签 `tag`、排序 `sort`（priority / id / response_time / balance），带分页参数 `p` 和 `size`。有筛选时显示「重置」。
- 页头「批量运维」菜单：更新全部余额（确认后排队系统任务，每 2.5 秒轮询进度，最多 120 次）、检测全部上游模型更新（后台任务）、应用全部上游模型更新（危险确认，结束后汇总新增/移除/失败数）。
- 批量操作（勾选后显示 bulkbar）：启用、禁用、设置标签、批量测试（显示进度 n/N）、删除。选中 3 个及以上时删除需输入「确认删除」。
- 行菜单：测试、编辑、禁用/启用、快速更新余额、余额…、多 Key 管理（密钥数 > 1）、Codex 用量（Codex 类型）、Ollama 模型（Ollama 类型）、推理状态（vLLM / SGLang 类型）、检测上游模型更新、移到上一行之前 / 下一行之后（仅按优先级排序的表格视图）、设置标签、复制渠道、插件登录（仅插件渠道）、删除（危险确认）。
- 新建/编辑抽屉：页签「连接与模型 / 路由与映射 / 请求与响应 / 其他设置」，页签上显示错误数，有未保存守卫。
  - 连接与模型：名称、供应商类型（按分类筛选）、Base URL、高级自定义路由（仅「高级自定义」类型，`AdvancedCustomEditor` 编辑 `settings.advanced_custom` 并校验每条路由）、密钥（编辑时留空 = 不修改；追加或替换；多密钥随机/轮询）、「查看当前密钥」（需 `channel.key.read` 验证，只在本窗口显示，可复制、可隐藏）、模型（手动添加、从上游获取并勾选、清空、复制列表）、测试模型。
  - 路由与映射：分组、优先级、权重、模型映射 JSON、「批量添加映射…」（按前缀 / 后缀 / 替换规则生成，可同步模型列表）。
  - 请求与响应：请求体透传、请求头透传（开启前各弹一次风险说明 `PassthroughWarningDialog`）、参数覆盖、请求头覆盖、状态码映射。
  - 其他设置：启用、失败时自动禁用、标签、备注；编辑时显示创建时间、最近测试、已用额度和该渠道日志链接。
  - 提交确认链（对齐原版）：新增 4xx→5xx 等高风险状态码改写时先弹「高风险操作确认」→ 模型映射引用了不在模型列表中的模型时弹 `MissingModelsDialog`（加入列表后保存 / 直接保存 / 取消）→ 保存。
- 对话框：测试渠道（选择模型）、设置标签、插件登录（新增账号或重新登录第 1 个凭据；OAuth 跳转、回调地址粘贴、字段表单、轮询）、渠道余额、多 Key 管理（统计、按状态筛选、分页；全部启用 / 全部禁用（确认）/ 删除已禁用（确认）；单个启用、禁用、删除（确认））、Codex 账号与用量（用量、重置额度明细、重置用量窗口（确认，消耗 1 次额度）、刷新凭据）、Ollama 模型（版本、列表、拉取、删除（确认）、以追加或替换方式应用到渠道模型列表（替换需确认））、上游模型更新（检测新增/移除后勾选应用）、推理状态（vLLM / SGLang 端点、模型、指标，可每 5 秒自动刷新）。
- 演示行为：测试返回 `ok:false, simulated:true`，界面显示「演示未测试」。快速更新余额返回原值并标「模拟」。更新全部余额不创建任务并以 warn 提示。多 Key 管理只改本地的密钥数量和启停状态，不保存密钥内容。获取上游模型、插件登录、Codex、Ollama、上游模型检测/应用、推理状态全部诚实拒绝（「演示模式不连接上游，未执行」）。查看当前密钥在验证通过后拒绝（演示渠道不存密钥明文）。优先级移动会校验 revision。
- live 端点（`api.ts` ENDPOINTS）：`GET /api/channel/`、`GET /api/channel/search`、`POST/PUT /api/channel/`、`GET /api/channel/:id`、`POST /api/channel/batch`（删除）、`POST /api/channel/status/batch`、`POST /api/channel/batch/tag`、`POST /api/channel/copy/:id`、`GET /api/channel/test/:id?model`、`GET /api/channel/update_balance/:id`、`GET /api/channel/priority/order`、`POST /api/channel/priority/reorder`、`GET /api/channel/fetch_models/:id`、`POST /api/channel/fetch_models`、`POST /api/channel/:id/plugin_login`、`POST /api/channel/:id/plugin_login/continue`、`GET /api/group/`。
- live 端点（`ops-live.ts`，路径内联，未列入 ENDPOINTS 表）：`GET /api/channel/update_balance`、`GET /api/channel/update_balance/task/:task_id`、`POST /api/channel/multi_key/manage`（`get_key_status` / `enable_key` / `disable_key` / `delete_key` / `enable_all_keys` / `disable_all_keys` / `delete_disabled_keys`）、`GET /api/channel/:id/codex/usage`、`GET /api/channel/:id/codex/usage/reset-credits`、`POST /api/channel/:id/codex/usage/reset`、`POST /api/channel/:id/codex/refresh`、`GET /api/channel/ollama/version/:id`、`POST /api/channel/ollama/pull`、`POST /api/channel/upstream_updates/detect`、`POST /api/channel/upstream_updates/apply`、`POST /api/channel/upstream_updates/detect_all`、`POST /api/channel/upstream_updates/apply_all`、`GET /api/channel/:id/{vllm|sglang}/status`、`POST /api/channel/:id/key`（proof）。保存渠道时请求体透传写入 `setting.pass_through_body_enabled`，高级自定义写入 `settings.advanced_custom`。
- 以上端点均已对照 rc.52 `web/src/features/channels/**` 与 `router/channel-router.go`、`router/api-router.go`（verified 含义见上）。
- 已知缺口：
  - 原版没有 tag 过滤参数，也没有"手动/自动禁用"的区分过滤。live 下这两项在当前页结果内过滤，分页总数不准。
  - 删除 Ollama 模型：按原版以带 JSON 请求体的 `DELETE /api/channel/ollama/delete {channel_id, model_name}` 发送（Core `api()` 的 `deleteBody` 选项，`coreHttp` 对带 body 的 DELETE 自动启用）。
  - `LIVE_PROVIDERS` 有 18 个供应商类型（含高级自定义、Codex、vLLM、SGLang），仍是原版常量的子集，未逐一核对。

## /models/metadata、/models/vendors、/models/deployments：模型管理（role ≥ 10）

- 组件：`pages/Models.tsx`，三个路由键共用一个组件，用 `useParams().section` 切换分区，分区之间用子导航跳转。子文件 `pages/models-meta.tsx`（同步向导、广场排序、预填分组、价格同步入口）、`pages/models-vendors.tsx`（供应商编辑、合并/删除/改归属、管理对话框）、`pages/models-deploy.tsx`（部署详情与日志）。

### metadata（模型元数据）
- 列：模型（含描述）、供应商、状态（行内开关）、标签、上下文 / 输出、匹配规则、渠道数（链接到 `/channels?model=`）、定价（覆盖 / 全局倍率）、官方同步、更新时间。
- 有缺失元数据的模型时顶部显示提示，「查看并补全」打开缺失列表，可逐个「创建」。
- 筛选：关键词、供应商、状态、能力标签，带分页和「重置」。批量：启用、禁用、删除。删除确认可选「同时从所有渠道移除」「同时删除定价配置」，3 个及以上需输入「确认删除」。
- 工具栏「上游同步」：`SyncWizardDialog` 先读取预览，候选分「新增 / 冲突或有差异 / 其他」三组；新增按模型勾选，有差异的按字段勾选并并排显示本站值与上游值；可能新建的供应商会注明。
- 「更多模型工具」菜单：同步模型价格…（超管跳到 `/system-settings/billing/model-pricing` 的上游同步，其他角色只显示说明）、模型广场排序…（手动 / 按用量 / 置顶 + 按用量，排名依据请求数或 Tokens，统计 1/7/30 天；只有超管能保存，其他角色只读）、预填分组管理…（模型 / 标签 / 端点三类，增删改，删除需确认）、管理供应商…。
- 抽屉页签：元数据（名称、匹配规则、供应商、描述、能力标签、图标、启用、跟随官方同步；上下文长度和最大输出只在演示态显示）、价格（演示态可单独定价；live 下说明原版元数据没有定价字段、设置不会保存，并链接到系统设置 · 模型定价）、渠道与分组（可用分组、绑定渠道、时间）。
- 演示：同步预览由本地数据生成，字段值带「（示例）」，应用返回 `simulated:true` 不写数据；广场用量全部为 0；预填分组与广场排序写入本地仓库。
- live 端点：`GET /api/models/`、`GET /api/models/search`、`POST/PUT /api/models/`、`PUT /api/models/?status_only=true`、`POST /api/models/delete`、`GET /api/models/missing`（ENDPOINTS 表）；`GET /api/models/sync_upstream/preview?locale=zh-CN`、`POST /api/models/sync_upstream {locale, source_version, selections}`、`GET /api/models/square_usage?days`、`GET/PUT /api/option/`（`model_square_setting.sort_mode / sort_metric / sort_days / sort_models`，只写变化项）、`GET/POST/PUT /api/prefill_group/`、`DELETE /api/prefill_group/:id`（`ops-live.ts`）。均已对照 rc.52 `features/models/**`。
- 缺口：上下文长度、最大输出、价格覆盖是 KBQ 扩展字段，live 不提交也不显示编辑入口，读取时归零。tag 过滤在当前页内进行。旧的一键 `syncModels`（自动全选候选）仍保留在 `AdminApi` 中，页面已不再调用。
- 不做（核对结论）：元数据页没有「查看详情 / 查看日志」对话框。rc.52 的 `ViewDetailsDialog` / `ViewLogsDialog`（`features/models/components/dialogs/view-{details,logs}-dialog.tsx`，数据来自 `getDeploymentLogs` / `listDeploymentContainers`）只被 `deployments-table.tsx:49-50`、`:251/:260` 引用；元数据行菜单 `data-table-row-actions.tsx` 只有编辑/添加元数据、定价、启停、删除，`models-dialogs.tsx` 也不挂这两个对话框。部署页已实现对应功能（见下文 deployments）。

### vendors（供应商）
- 列：排序、供应商（图标 + 名称）、描述、关联模型（链接到 `/models/metadata?vendor=`）、状态（行内开关）、创建时间。筛选：关键词、关联状态（全部 / 有关联模型 / 无关联模型）。
- 批量（勾选后）：合并（至少 2 个）、删除。行菜单：编辑、启用/禁用、合并到其他供应商…、关联模型…、删除（有关联模型时需输入供应商名）。
- 合并 / 删除 / 改归属走两步：`VendorOperationDialog` 先预览受影响的来源供应商和模型，再「应用变更」（带 `expected_version`，数据已变化时拒绝并要求重新预览）。仍有关联模型的供应商不能批量删除。
- 编辑抽屉页签：供应商详情（名称、描述、图标、排序、启用）、关联模型（分页搜索该供应商的模型，可勾选后改归属到其他供应商或清除归属）。
- 排序：只有演示模式在无筛选时提供上下移动。live 下页面注明「后端未提供供应商排序接口」，`reorderVendors` 返回 `LIVE_MISSING_MSG`；排序字段原版后端不保存。
- 演示：合并、删除、改归属只改本地数据，同样校验版本号。
- live 端点：`GET /api/vendors/`、`GET /api/vendors/search`、`POST/PUT /api/vendors/`、`DELETE /api/vendors/:id`（ENDPOINTS 表）；`POST /api/vendors/operations/preview`、`POST /api/vendors/operations`（`ops-live.ts`，对照 rc.52 `features/models/vendor-api.ts`）。

### deployments（模型部署运行实例）
- 先调 `deploymentSettings()`。服务未启用或返回失败时，整页显示诚实状态「部署服务未启用或未配置」并附后端原文。超管看到「前往部署服务配置」（链接到 `/system-settings/models/model-deployment`），其他角色看到"请联系超级管理员"，并可「重新检查」。
- 列：名称（含 ID）、镜像、状态（运行中 / 创建中 / 已停止 / 失败 / 已到期）、硬件、副本、区域、费用、剩余 / 到期、接入地址（可复制）。筛选：名称、状态。
- 行操作：详情、日志、重命名、续期（小时；失败的部署不可续期）、修改配置（镜像、端口、env、secret env，留空不修改；已到期或失败时不可用）、停止（仅演示可用）、删除（需输入部署名）。
- 详情对话框：读取部署详情和容器列表，可跳到日志。日志对话框：选择容器和输出流（stdout / stderr / 全部），每次最多 500 行，可每 5 秒自动刷新。
- 创建抽屉字段：容器名称、镜像、服务端口、硬件类型、每容器 GPU 数、副本数、时长（小时）、部署位置（按硬件和 GPU 数加载）、env / secret env、镜像仓库用户名和密钥。
- 演示：只记录一条「排队中」的部署，不调用算力平台，硬件和位置为示例；详情来自本地记录，容器为空，日志诚实拒绝。
- live 端点：`GET /api/deployments/settings`、`GET /api/deployments/hardware-types`、`GET /api/deployments/available-replicas`、`GET /api/deployments/`、`GET /api/deployments/search`、`POST /api/deployments/`（ENDPOINTS 表）；`PUT /api/deployments/:id/name`、`POST /api/deployments/:id/extend`、`PUT /api/deployments/:id`、`DELETE /api/deployments/:id`（由基础路径拼接）；`GET /api/deployments/:id`、`GET /api/deployments/:id/containers`、`GET /api/deployments/:id/logs?container_id&stream&limit`（`ops-live.ts`）。
- 缺口：原版没有停止接口，live 下菜单显示「停止（后端无此接口）」并禁用。部署状态由服务商原始文本归一为 5 类，原文保存在 `status_text`。

## /users：用户管理（role ≥ 10）

- 组件：`pages/Users.tsx`，子文件 `pages/users-perms.tsx`（权限矩阵）、`pages/users-dialogs.tsx`（账号绑定弹窗、订阅管理抽屉）。
- 列：ID、用户（用户名/显示名/邮箱）、角色、状态（正常 / 已封禁 / 已删除）、分组、剩余 / 已用、请求数、安全（2FA/Passkey）、邀请人、注册 / 最近登录。
- 筛选：关键词、角色、分组、状态，分页（默认每页 10 条）。
- 批量（勾选后显示 bulkbar）：解封、封禁、删除。原版没有批量接口（其 bulk 工具栏为空），这里逐个调用 `POST /api/user/manage` / `DELETE /api/user/:id/`，每个用户各完成一次身份验证，取消即停止；超管、角色不低于自己的用户、已删除或状态已一致的用户跳过；删除 ≥3 个需输入「确认删除」；结束后汇总成功/失败/跳过。
- 行菜单：编辑、调整额度、封禁/解封、提升为管理员（只有超管可用）/降级、账号绑定…、订阅管理…、重置 Passkey、重置两步验证、删除（需输入用户名）。不能操作角色不低于自己的用户（超管除外），超管账号不可做危险操作。
- 新建/编辑抽屉：用户名、角色（仅新建；管理员只能建普通用户，任何人都不能直接建超管）、显示名、密码（编辑时留空不修改）、分组、备注、只读绑定信息。超管编辑/新建管理员时显示「管理员权限」矩阵：目录来自 `GET /api/authz/catalog`，当前值来自 `GET /api/user/:id`，缺失格子取 admin 基线（原版 `normalizeAdminPermissions`），可恢复默认；编辑时矩阵未改动不提交（避免多余验证），改动后随 `PUT /api/user/` 提交并需 `admin.user.update` 验证；目录加载失败时不提交权限。
- 账号绑定弹窗：内置绑定（`GET /api/user/:id` 字段）+ 自定义 OAuth 绑定（`GET /api/user/:id/oauth/bindings`，提供方列表取 `/api/status` 的 `custom_oauth_providers`；提供方已移除但仍有绑定时标「已停用」）；「仅显示已绑定 / 显示全部」切换；行内二次确认解绑（内置 `DELETE /api/user/:id/bindings/:type`，自定义 `DELETE /api/user/:id/oauth/bindings/:provider_id`，均需 `admin.user.binding.clear` 验证）。
- 订阅管理抽屉（原版 user-subscriptions-dialog）：列出该用户订阅；新增（选择套餐）；按套餐重置额度（可选顺延下次重置时间，`POST /api/subscription/admin/users/:id/subscriptions/reset`）；作废；硬删除（`DELETE /api/subscription/admin/user_subscriptions/:id`）。
- 弹窗：调整额度（增加 / 扣减 / 设为，预览调整后数额，结果为负时标红）。
- 演示：所有写操作在本地仓库执行并带演示标注，校验规则与原版一致（用户名 ≤ 20、密码 8–128、不能创建超管等）；权限目录与 rc.52 `service/authz` 一致；自定义 OAuth 提供方与绑定为示例。
- live 端点：`GET /api/user/`、`GET /api/user/search`、`GET /api/user/:id`、`POST/PUT /api/user/`、`POST /api/user/manage`、`DELETE /api/user/:id/`、`DELETE /api/user/:id/2fa`、`DELETE /api/user/:id/reset_passkey`、`DELETE /api/user/:id/bindings/:type`、`GET /api/user/:id/oauth/bindings`、`DELETE /api/user/:id/oauth/bindings/:provider_id`、`GET /api/authz/catalog`、`GET /api/group/`，订阅相关见下节。全部按 rc.52 `features/users/api.ts`、`router/api-router.go`、`router/authz-router.go` 核对。
- 需要身份验证的操作：新建管理员、编辑时改密码或改管理员权限、封禁/解封/提升/降级、删除、重置 2FA/Passkey、解绑。不需要：新建普通用户、编辑资料、调整额度、订阅操作（原版不要求 proof）。
- 缺口：原版列表接口不返回 2FA/Passkey 状态，live 下「安全」列恒为未启用。权限矩阵的中文文案由前端按原版英文 label_key 映射，后端新增的键显示原文。

## /redemption-codes：兑换码（role ≥ 10）

- 组件：`pages/Redemptions.tsx`
- 列：ID、名称、兑换码（掩码）、状态（未使用 / 已禁用 / 已使用 / 已过期）、额度、创建时间、过期时间、兑换人 / 时间。
- 筛选：关键词（名称或 ID）、状态，分页（默认 10）。批量：启用、禁用、删除。页头操作：「清理失效兑换码」（危险确认）。
- 抽屉：生成（名称、额度 USD、生成数量 1–100、过期时间）和编辑（已使用的码不能编辑）。
- 生成结果弹窗：完整码只展示这一次，提供「复制全部」和「导出 txt」。
- 演示：生成的码以 `DEMO` 开头，标注无法在真实站点兑换。库中只存掩码。
- live 端点：`GET /api/redemption/`、`GET /api/redemption/search`、`POST/PUT /api/redemption/`、`PUT /api/redemption/?status_only=true`（批量时逐个请求）、`DELETE /api/redemption/:id/`（单个）、`POST /api/redemption/batch`（多个）、`DELETE /api/redemption/invalid`。全部 verified。
- 缺口：批量启用/禁用没有批量接口，按 id 串行 PUT，中途失败时前面的修改已生效。

## /subscriptions：订阅套餐（role ≥ 10）

- 组件：`pages/Subscriptions.tsx`，页签 `?tab=plans|users`。
- 套餐页签：列有套餐、价格、有效期、额度 / 重置、分组变更、限购、状态、生效订阅（仅演示）、支付方式、排序。行操作：编辑、上架/下架（确认）、重置订阅额度（需输入套餐标题，可选顺延下次重置时间）、删除。
  - 抽屉字段：标题、副标题、价格（USD）、有效期单位与数值或自定义秒数、套餐额度、额度重置周期或自定义秒数、购买后升级 / 到期后降级分组、每人限购、排序值、Stripe Price ID、Creem Product ID、Waffo Pancake Product ID、「允许使用钱包余额购买」开关。
- 用户订阅页签：按用户 ID 查询，也支持套餐和状态筛选。没有输入用户 ID 时，live 显示空态说明"原版只提供按用户查询"。操作：作废（危险确认）、手动发放（选择用户 ID 和套餐）。
- 演示：可查看全局订阅列表并删除套餐（套餐仍有有效订阅时拒绝）。不创建任何支付产品或扣款。
- live 端点：`GET/POST /api/subscription/admin/plans`、`PUT/PATCH /api/subscription/admin/plans/:id`、`POST /api/subscription/admin/plans/:id/subscriptions/reset`、`GET/POST /api/subscription/admin/users/:id/subscriptions`、`POST /api/subscription/admin/user_subscriptions/:id/invalidate`。全部 verified。
- 缺口：原版后端没有删除套餐和全局订阅列表接口。live 下删除菜单禁用并注明 `LIVE_MISSING_MSG`，全局列表需先输入用户 ID。

## /system-info：系统信息（role === 100）

- 组件：`pages/SystemInfo.tsx`
- 配置同步区：列有主题、修订、更新时间、在线节点（已加载数 / 节点总数，附首个错误）。
- 实例区：列有节点、状态（在线 / 离线）、角色、版本、最近心跳、CPU、内存、同步、任务。点击行打开实例详情抽屉（各主题的同步修订和错误）。离线实例可单个删除，也可「清理离线实例（n）」（危险确认），没有离线实例时按钮禁用。
- 任务历史区：筛选类型、状态，分页。列有任务、状态、执行节点、创建时间、耗时、错误。「清理任务历史」按当前筛选删除已完成任务，保留活动任务和每类最近一次（危险确认）。
- 页头说明站点名称等在 `/system-settings/site/system-info` 修改。
- 演示：节点、同步状态、任务为本地示例，删除和清理只改本地状态，只能删除 stale 实例。
- live 端点：`GET /api/system-info/instances`、`DELETE /api/system-info/instances/:node`（拼接路径）、`DELETE /api/system-info/stale-instances`、`GET /api/system-info/sync`、`GET /api/system-task/list?scope=history&limit&offset&type&status`、`DELETE /api/system-task/history`。均已核对 rc.52 前端源码。

## /task-plugins：插件（role === 100）

- 组件：`pages/TaskPlugins.tsx`，以及 `plugins-detail.tsx`、`plugins-market.tsx`、`plugins-review.tsx`（安装审阅 / 批量更新 / 能力）、`plugins-docs.tsx`（源码 diff、README、CHANGELOG）、`plugins-runs.tsx`。页签 `?tab=installed|market|runs`。
- 总开关 `TaskPluginEnabled`：关闭前确认，列出受影响的自定义插件及其渠道数和进行中任务数。
- 已安装页签：按组成部分筛选并支持搜索。列有插件、组成、版本、来源、运行状态（已注册 / 编译失败 / 已停用 / …）、渠道 / 进行中、启用开关。停用正在使用的插件时需确认，并以 `cascade` 提交。行菜单：上传新版本、在市场中查看更新。
- 详情抽屉页签：概览、版本（切换需确认；删除最后一个且没有内置回退的版本需输入插件 key；仍被使用时二次确认「强制删除」）、源码（只读）、源码对比（选择历史版本，与当前版本做浏览器内行级 LCS diff，显示 +/− 行数与新旧行号；行数过大时诚实提示）、沙箱（仅含任务部分的插件：选择钩子、填写 JSON 数组参数，`POST /api/plugin/task/:key/dryrun` 由服务端执行并显示返回值；浏览器内不运行插件代码）。
- 上传弹窗：从 https 源码地址读取或选择本地文件，加备注。
- 市场页签：选择市场源并搜索。安装/更新/详情打开审阅对话框：版本选择；页签「插件详情」（描述、README 使用说明、能力：组成、支持的模型、适用渠道、上游认证、默认 API 地址、额外请求域名，来源标注为市场索引）、「版本差异」（已安装源码 → 目标版本源码的行级 diff）、「完整源码」、「更新日志」（CHANGELOG，按原版格式校验并分类渲染）；需勾选「已审阅」后安装。「检查更新」打开独立批量更新对话框：按原版 `getMarketplaceUpdates` 规则列出可更新项，下架/停用/哈希不可校验/本地代码与发布版本不一致的跳过并说明原因；每项可「审阅变更」；「全部更新（N）」前重新读取索引与已安装列表，只应用审阅时的版本与哈希，逐个安装并显示进度与结果汇总。「市场源」弹窗可增删市场源（只允许 https，名称和地址去重），保存时整表替换。
- README / CHANGELOG：由浏览器读取（不带凭据、不跟随重定向、无 referrer、256 KB 上限、404 视为无文档），优先 zh-CN 译文，译文缺失或分类不一致时回落英文并提示；禁止原始 HTML、图片与非 http/https/mailto 链接；渲染经 `lib/markdown`（DOMPurify）。front matter 用简化解析（原版用 YAML 库），只支持 `key: value` 与一层 `translations` 映射。
- 运行记录页签：筛选插件和状态，可清理 N 天前的记录（1–3650 天）。
- 演示：插件、版本、市场为本地示例（不同版本源码有差异以便演示 diff；README/CHANGELOG 为本地示例文本）。上传只解析 meta 后诚实拒绝；URL 读取、市场安装/更新、源码下载一律拒绝（「演示模式不连接上游，也不下载或执行任何外部插件代码」）；沙箱如实返回「演示模式不执行插件代码」。开关、版本切换、删除只改本地状态。
- live 端点：`GET/PUT /api/option/`（`TaskPluginEnabled`）、`GET/POST /api/plugin/task`、`GET /api/plugin/task/:key[?version]`、`GET /api/plugin/task/:key/versions`、`POST /api/plugin/task/:key/status`、`POST /api/plugin/task/:key/activate`、`POST /api/plugin/task/:key/dryrun`、`DELETE /api/plugin/task/:key/versions/:v`、`GET/PUT /api/plugin/task/marketplace/sources`。均已核对 rc.52 前端源码与 `router/api-router.go`，key 相关子路径由基础路径拼接。
- 浏览器直读：插件源码 URL、市场索引与文档由浏览器 `fetch`（只允许 https，不带凭据），需对方允许跨域。安装前校验 sha256，不发送 `force`。
- 缺口：rc.52 没有插件运行记录接口。live 下运行记录页签显示「运行记录不可用」，`runHistory` 和 `clearRunHistory` 恒拒绝。能力展示只读市场索引字段，未像原版那样从插件源码解析 meta（原版 plugin-meta-preview 需在浏览器解析 JS，未移植）。官方市场代理索引的 CHANGELOG 地址改写规则（GitHub 仓库）未移植，只按 plugin.js 同目录推导。

## /request-processing：请求处理（role === 100）

- 组件：`pages/RequestProcessing.tsx` 与 `request-editor.tsx`
- 表格按运行顺序排列，列有顺序（上移/下移）、名称、插件（插件停用时标记）、作用范围（全部请求 / 分组 / 仅渠道添加，加模型限定）、启用开关、编辑/删除。
- 调整顺序后显示未保存 bulkbar（`aria-live`），可「保存顺序」或「撤销」。有未保存顺序时禁用其他写操作，并启用离开守卫。
- 编辑抽屉：插件、名称、作用范围（全部请求 / 指定分组 / 仅渠道添加，可再限定模型）、按插件 schema 生成的配置表单（secret 字段只写）。
- 试运行弹窗：格式、模型、分组、渠道、请求体 JSON。结果展示每步状态、拒绝或出错信息、最终请求体和请求头。
- 删除：危险确认，删除后整表保存。
- 演示：实例存在本地，按 schema 校验配置。试运行结果 `simulated:true`，标「演示 · 模拟结果」。
- live 端点：`GET /api/task_plugin_options`（过滤 `transform=true`）、`GET /api/channel/models_enabled`、`GET /api/group/`、`GET /api/channel/`（试运行渠道下拉）、`GET/PUT /api/request_plugin/instances`（整表保存，数组顺序即运行顺序）、`POST /api/request_plugin/dry_run`。均 verified。

---

## 不在本 index 中但由本模块提供能力的路由

- `/oauth/plugin/:key/callback`（仅要求登录，与原版 `_authenticated/oauth/plugin/$key/callback.tsx` 一致）：路由挂 `pages/PluginCallbackGate.tsx`。role ≥ 10 时渲染 Core `pages/auth/OAuthCallback.tsx` 的 `PluginCallback`，调用 `useAdmin().api.completePluginOAuth` → `POST /api/channel/plugin_login/callback`；role < 10 时显示「当前账号无权完成插件登录」，且不把回调参数（授权码）发给后端。演示态返回 `ok:false`，说明授权码未交换。
- `/dashboard/users`（role ≥ 10）：Core `Dashboard section="users"` 自行实现。本模块的 `userAnalytics`（`GET /api/data/users?start_timestamp&end_timestamp`，unix 秒；已按 rc.52 `features/dashboard/api.ts` getUserQuotaDataByUsers 与 `controller/usedata.go` GetQuotaDatesByUser 修正，返回按 username + created_at 聚合的 `UserQuotaData[]`；演示实现返回同形本地数据）目前**没有被任何页面调用**。

## 已知缺口汇总

1. 页面内没有角色守卫，完全依赖 router.tsx（`PluginCallbackGate` 例外，它自己判断 role ≥ 10）。若有人绕过 router 直接渲染组件，不会显示 403。
2. 安全验证依赖 Core 验证对话框（2fa / password / passkey / oauth / session 均已实现；oauth 需要已绑定账号，demo 下不可选）。
3. 原版缺接口、live 诚实拒绝：供应商排序、停止部署、删除套餐、全局订阅列表、插件运行记录。
4. 渠道 tag 和禁用细分、模型 tag 在 live 下按当前页过滤。
7. `ops-live.ts` 中的运维端点路径是内联的，没有列入 `ADMIN_ENDPOINTS` 表。
8. 所有端点都没有与真实后端联调过。
