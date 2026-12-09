# KBQ / new-api 前端重写 · 可执行验收清单

配套文件：`routes.json`（87 页）、`routes.txt`（逐行 URL）、`redirects.txt`（13 条）、`ROUTE-AUDIT.md`（口径与证据）、`CONTRACT-NOTES.md`（接口/会话/权限）。

**判定规则：** 每条都必须给出"可复核证据"——URL + 操作步骤 + 截图（亮/暗或移动端如相关）+ 浏览器 Console/Network 结论。`未测` ≠ `通过`。任何一项没有证据即判 `未通过`。

**四种状态：** `PASS` / `FAIL` / `BLOCKED`（环境或凭据缺失，写清原因）/ `N/A`（原站也不存在此状态，需引用证据）。

---

## 0. 验收前置（先做，否则后面全是假象）

- [ ] 0.1 仓库只有新工程：`/var/minis/workspace/kbq-opus-rewrite/`，无拷贝原站 `web/src` 组件/样式（抽查 10 个组件文件与 `docs/` 声明）。
- [ ] 0.2 `git status` 干净或改动已提交；有 lockfile；`README.md` 写明 install/dev/build/preview 命令。
- [ ] 0.3 明确声明"演示模式"与"生产 API 模式"两套运行方式，且有可见标识（页头徽标/设置项），默认预览为演示模式。
- [ ] 0.4 `docs/API-STATUS.md` 列出每个接口：已对接 / 未验证 / 仅演示，不得笼统写"全部对接"。
- [ ] 0.5 `docs/ROUTE-MATRIX.md` 的页面总数必须为 **87**，并与 `routes.json` 逐条对得上（脚本见 §2.2）。

---

## 1. 构建与运行（硬门槛）

在本机（iSH Alpine aarch64）执行并**原样粘贴输出**：

```bash
cd /var/minis/workspace/kbq-opus-rewrite
node -v && (bun -v || true) && (pnpm -v || true) && (npm -v || true)
<install-command>            # 必须来自 README
<typecheck-command>          # tsc --noEmit 或等价
<build-command>              # 生产构建
<preview-command>            # 本地静态预览
```

| 检查 | 期望 | 判定依据 |
|---|---|---|
| 1.1 依赖安装 | 成功，无 `--force`/`--legacy-peer-deps` 掩盖 | 退出码 0，lockfile 变更被提交 |
| 1.2 类型检查 | 0 error | 命令输出 |
| 1.3 生产构建 | 成功产出 `dist/` 且有 `index.html` + 入口 js/css | `ls dist` 输出 |
| 1.4 预览可访问 | `curl -I http://127.0.0.1:<port>/` → 200 | 命令输出 |
| 1.5 **深链回退** | `curl -I .../keys`、`/dashboard/models`、`/system-settings/billing/payment` 均 200 且返回同一 `index.html` | 不能 404；SPA fallback 必须配置 |
| 1.6 资源路径 | 部署在子路径时 asset 用相对/正确 base；刷新任意深链 CSS/JS 不 404 | Network 面板无 404 |
| 1.7 构建产物无源码泄露 | `rg -n "apiSecret|client_secret|sk-[A-Za-z0-9]{20,}" dist/` 无命中 | 命中即 FAIL |
| 1.8 构建失败时 | 必须报 `FAIL`，不得以"本地能跑"替代 | 明确结论 |

> Alpine aarch64 上 bun/rsbuild 可能装不上：允许换 Vite/webpack 等可运行方案，但必须写清实际命令与失败记录，**不允许"构建未验证"却宣称完成**。

---

## 2. 路由覆盖（87 页，逐页冒烟）

### 2.1 冒烟方法（每个 URL 都要做）

1. 未登录访问 → 记录实际落点（公开页应停留；受保护页应跳 `/sign-in?redirect=...`）。
2. 对应角色登录后访问 → 页面主体出现（不是空白/无限骨架）。
3. 检查 Console 无未捕获异常、无 404 资源、无 React key/hydration 报错。
4. 截图命名：`<role>__<path with _>__<theme>__<width>.png`。
5. 页面刷新（深链直接加载）再测一次——这是 SPA 最容易漏的。

### 2.2 覆盖计数脚本（防"少做几页"）

```bash
# 新工程里的路由清单（示例：从 manifest 导出，或从构建产物/路由表导出）
# 与原审计清单做差集，差集必须为空或逐条说明
comm -23 <(sort /var/minis/workspace/kbq-opus-route-audit/routes.txt) \
         <(sort docs/implemented-routes.txt)
```

- [ ] 2.1 差集为空；若有差异，`docs/ROUTE-MATRIX.md` 每条写明 `未实现/替代路径/原因`。
- [ ] 2.2 公开 21 页全部可达（含 `/401 /403 /404 /500 /503` 五个独立错误页 + `/errors/$error` 五种变体）。
- [ ] 2.3 用户 15 页全部可达（含 `/chat2link`、`/chat/:id`）。
- [ ] 2.4 管理员 12 页全部可达。
- [ ] 2.5 超管 39 个设置页全部可达（按 8 个分组逐一截图，不能只截第一页）。
- [ ] 2.6 13 条重定向全部生效（`redirects.txt` 逐条 curl 或浏览器访问，确认最终 URL 与 query 保留）。
- [ ] 2.7 legacy 19 条映射（`/console/token`、`/login`、`/forbidden`、`/console/setting?tab=payment` 等）落到正确页面。
- [ ] 2.8 非法 section 回落：`/dashboard/nope`→`overview`、`/models/nope`→`metadata`、`/usage-logs/nope`→`common`、`/system-settings/site/nope`→`system-info`。
- [ ] 2.9 未知路径 → 404 页（不是白屏、不是首页）。
- [ ] 2.10 每个页面都有自己的 `document.title`（不是全部 "New API"）。

---

## 3. 权限与守卫（最容易"看起来对"的部分）

### 3.1 测试角色

| 角色 | 条件 |
|---|---|
| A 匿名 | 未登录 |
| B 普通用户 | role=1 |
| C 管理员 | role=10 |
| D 超管 | role=100 |
| E 被禁用用户 | status=disabled（若演示模式支持，否则 BLOCKED） |

### 3.2 权限矩阵（每条都要实测，不要推断）

| 访问目标 | A 匿名 | B 用户 | C 管理员 | D 超管 | 期望实现 |
|---|---|---|---|---|---|
| `/dashboard/overview`、`/keys`、`/wallet`、`/profile`、`/security`、`/usage-logs/*`、`/playground` | → `/sign-in?redirect=` | 可进 | 可进 | 可进 | 重定向后登录应回原页 |
| `/channels`、`/users`、`/redemption-codes`、`/subscriptions`、`/models/*` | → 登录 | **403 页** | 可进 | 可进 | 不能只隐藏菜单 |
| `/system-info`、`/task-plugins`、`/request-processing`、`/system-settings/**` | → 登录 | **403 页** | **403 页** | 可进 | role=10 必须 403 |
| `/dashboard/users` | → 登录 | 明确无权限态 | 可进 | 可进 | 原站守卫缺失，新站须给 403/空权限说明 |
| `/usage-logs/audit` | → 登录 | 可进但仅 self 数据 | 可看管理员范围 | 可看全部 | 越权数据不得出现 |
| `/pricing`、`/rankings`（后台 `requireAuth=true`） | → 登录 | 可进 | 可进 | 可进 | 状态由 status 决定 |
| `/pricing`、`/rankings`（后台 `enabled=false`） | → `/` | → `/` | → `/` | → `/` | 不出现空壳页 |

- [ ] 3.1 五角色 × 上表逐格验证，记录实际落点/状态码/页面文案。
- [ ] 3.2 直接输入 URL 与"从菜单点击"结果一致（防只做菜单隐藏）。
- [ ] 3.3 权限失败页面有解释与返回入口，不是空白或无限 loading。
- [ ] 3.4 登录后被 `redirect` 回原页（含带 query 的深链，且拒绝外站 URL）。
- [ ] 3.5 令牌过期：静默 refresh 成功则继续；失败跳登录并提示，不出现"假成功"或数据错乱。
- [ ] 3.6 退出登录后回退到受保护页不能再看到缓存数据（内存态清空）。
- [ ] 3.7 后台把某模块从侧边栏关闭后，菜单消失；直接访问的表现要写清（保留可达 or 403），与声明一致。

---

## 4. 功能验收（按模块，逐项打勾）

> 通用要求：**列表页必须有** 加载骨架 / 空态 / 错误态(可重试) / 无权限态；**表单必须有** 字段级校验、提交中禁用、服务端错误回显、未保存离开提示；**危险操作必须有** 二次确认（删除/禁用/重置/清空/注销）。

### 4.1 公共与认证

- [ ] `/` 落地页：品牌名/Logo 来自配置；无 CTA 死链；移动端单列。
- [ ] `/about`、`/privacy-policy`、`/user-agreement`：内容为空时有明确空态（不显示破版 markdown）。
- [ ] `/pricing`：搜索、供应商/分组/计费类型/端点/标签筛选、排序、卡/表视图切换、分页或无限滚动、金额单位 M/K 切换、空结果态。切换后 **URL 可分享且刷新保持**。
- [ ] `/pricing/$modelId`：从卡片进入；返回保留筛选；计费表达式/阶梯价显示正确；API 示例可复制。
- [ ] `/rankings`：四个周期切换、榜单空数据态。
- [ ] `/sign-in`：密码登录；OAuth 按钮只在 provider 启用时出现；Telegram 登录弹窗；Turnstile 出现/失败态；错误提示不泄露账号是否存在。
- [ ] `/sign-up`：注册开关关闭时给明确提示；邮箱验证码倒计时/重发/错误码；邀请码；协议勾选；密码规则。
- [ ] `/forgot-password` → `/reset?email=&token=` 全链路（真实发信不可用时必须 `BLOCKED` + 界面说明，不得弹"邮件已发送"假成功）。
- [ ] `/user/reset` 同样可打开并可用（与 `/reset` 行为一致）。
- [ ] `/otp`：6 位输入、备用码、错误锁定、返回。
- [ ] `/oauth`、`/oauth/$provider`：无 code/state 时的错误态；失败回 `/sign-in`；bind/verify 模式提示正确；弹窗关闭后主窗口能收到结果。
- [ ] `/setup`：四步向导；数据库步骤只读展示；管理员账号校验；模式选择；完成页；已安装再访问跳 `/`。

### 4.2 用户区

- [ ] `/dashboard/overview`：公告详情弹窗、API 地址复制、FAQ 展开、Uptime 面板、面板开关持久化。
- [ ] `/dashboard/models`：时间/粒度切换触发重取；筛选弹窗；7 类统计卡；图表 tooltip；无数据时零值而非 NaN；性能概览可折叠。
- [ ] `/dashboard/flow`：图渲染、节点筛选、缩放/拖拽可用（或明确静态说明）。
- [ ] `/keys`：新建（名称/额度/无限额度联动/过期时间/分组/auto group/模型限制/IP 白名单/一次生成多个）→ 列表出现；编辑回填；复制 key（带已复制反馈）；启用/禁用；单个删除确认；批量删除确认；批量启停；空态指引。
- [ ] `/usage-logs/common`：8 类筛选组合、时间范围、请求 ID 精确查、分页；行详情；提示词/图片/音频/失败原因弹窗；导出；管理员 all/self 切换后数据范围变化；移动端卡片视图。
- [ ] `/usage-logs/drawing`、`/usage-logs/task`：任务状态、详情、失败原因、刷新。
- [ ] `/usage-logs/audit`：管理员筛选用户；详情字段差异展示；普通用户仅自己。
- [ ] `/wallet`：金额输入校验（最小额/非法值）；支付方式跟随后台开关；点击充值→确认弹窗→（演示模式）明确"演示，不会真实扣款"；转账（余额不足/给自己转）；账单历史分页；邀请链接复制；订阅套餐购买弹窗（余额支付/第三方跳转）。
- [ ] `/profile`：改显示名保存；语言切换即时生效并持久化；侧边栏模块开关保存后菜单变化；签到（未启用时不显示/禁用说明）；通知偏好保存。
- [ ] `/security`：改密（旧密码错误提示）；2FA 绑定（二维码/密钥/验证码/备用码下载）；关闭 2FA 需验证；Passkey 注册/删除；邮箱绑定验证码；Telegram/微信绑定；访问令牌创建（scope 选择/过期/一次性显示）；登录会话撤销；注销账号输入确认。
- [ ] `/playground`：选模型→发送→流式输出→停止；参数修改生效；消息编辑/重生成/复制/删除；错误可重试；刷新后会话恢复；清空会话。
- [ ] `/chat/:id`：合法预设渲染 iframe 或外链；非法 id 跳 `/dashboard`；无 Key 时给明确说明。
- [ ] `/chat2link`：有预设时跳转成功；无预设时 toast 说明。
- [ ] `/errors/forbidden` 等 5 种变体可达且文案正确。

### 4.3 管理区

- [ ] `/channels`：新建渠道（供应商选择 5 个 tab、连接/路由/请求/其他四段）；编辑回填；测试渠道（成功/失败/超时）；批量测试；启用禁用；优先级拖拽后顺序保存；批量模式多选；余额查询/更新；获取模型/配置模型；模型映射（单条+批量）；多 Key 管理（增删/统计）；复制渠道；标签批量编辑；删除确认；筛选与分页；空态。
- [ ] `/models/metadata`：新建/编辑（三个 tab：元数据/价格/渠道与分组）；删除；查看详情/日志；同步向导；价格同步；广场排序；预填分组管理；供应商筛选。
- [ ] `/models/vendors`：新建供应商（details/models）；绑定模型；操作；删除。
- [ ] `/models/deployments`：创建；续期；重命名；更新配置；上游冲突提示；删除。
- [ ] `/users`：新建用户（角色/额度/分组/备注/权限矩阵）；编辑回填；额度调整；禁用；删除；OAuth 绑定查看/解绑；批量操作；筛选。
- [ ] `/redemption-codes`：生成（数量/额度/过期）；编辑；删除；批量删；导出（复制/下载）；已使用不可编辑。
- [ ] `/subscriptions`：新建套餐；编辑；启停；重置订阅（强确认）；查看某用户订阅；购买弹窗；删除。
- [ ] `/system-info`：实例列表/同步/失效实例；任务列表与历史；同步中状态与失败提示。
- [ ] `/task-plugins`：Installed/Marketplace 切换；上传（文件/URL，错误格式提示）；启用/停用；详情抽屉；市场源管理；安装/更新/卸载；请求插件配置与试运行；沙箱；版本变更日志。
- [ ] `/request-processing`：新增实例、排序保存、编辑作用域（全局/分组/渠道）、试运行、删除、空态。
- [ ] `/oauth/plugin/:key/callback`：成功/失败/取消三态，最终回到渠道页。

### 4.4 系统设置（39 页逐页签核）

每页至少验证：**打开有值 → 改一个字段 → 保存 → 刷新后仍在 → 重置恢复 → 非法值被拦截 → 未保存离开有提示**。

- [ ] site：`system-info`（名称/Logo/ServerAddress/法律文档）、`notice`、`header-navigation`（改后顶栏立即变化）、`sidebar-modules`（改后侧栏立即变化）。
- [ ] auth：`basic-auth`（关闭注册后 `/sign-up` 表现一致）、`oauth`（provider 开关影响登录页按钮）、`passkey`、`bot-protection`、`custom-oauth`（新增 provider → 登录页出现）。
- [ ] billing：`quota`、`currency`（改符号/汇率影响全站金额显示）、`model-pricing`（4 个 tab、阶梯价/表达式编辑器、上游同步冲突）、`group-pricing`、`payment`（各网关开关、金额选项、优惠）、`checkin`。
- [ ] models：`global`、`gemini`、`claude`、`grok`、`model-deployment`（密钥只写，显示"已配置"）。
- [ ] request-policies：`routing`（含渠道亲和规则增删改）、`health`。
- [ ] security：`rate-limit`（按组配置）、`ssrf`（域名/IP 列表校验）、`token-limits`。
- [ ] content：`dashboard`、`announcements`（增删改后概览页出现）、`api-info`、`faq`、`uptime-kuma`、`chat`（预设改后 `/chat/0` 生效）、`drawing`。
- [ ] operations：`behavior`、`alerts`、`email`（测试发信要真实结果或明确 BLOCKED）、`worker`、`logs`（清理需强确认）、`performance`、`update-checker`（检查更新失败要报错，不能假装已是最新）。

---

## 5. 亮/暗主题

- [ ] 5.1 三态：亮 / 暗 / 跟随系统；切换即时生效。
- [ ] 5.2 持久化：刷新、重启浏览器、直链进入都保持；**无首屏闪白/闪黑**（禁用缓存后录屏或连拍）。
- [ ] 5.3 系统偏好变化（模拟 `prefers-color-scheme`）在"跟随系统"时生效。
- [ ] 5.4 两套主题下逐页抽查：表格斑马纹/边框 1px、禁用态、hover/focus、图表配色、代码块、Toast、弹窗遮罩、骨架屏。
- [ ] 5.5 文本对比度 ≥ 4.5:1（正文）、3:1（大字），用取色器或 DevTools 抽查 10 处。
- [ ] 5.6 品牌 Logo 在两主题下都可辨识（不强行反色）。

## 6. 响应式（320 / 390 / 768 / 1440）

- [ ] 6.1 全局：四个宽度下**无整页横向滚动**（`document.documentElement.scrollWidth <= clientWidth + 1`）。
- [ ] 6.2 表格：容器内横向滚动且有可见提示（渐隐/滚动条/"可左右滑动"），关键列（名称/状态/操作）不被裁掉。
- [ ] 6.3 手机导航：单行头部 + 抽屉；抽屉开关有焦点管理，Esc 关闭。
- [ ] 6.4 渠道抽屉/模型抽屉在 320 宽下可用（全屏或可滚动，按钮不被挤出）。
- [ ] 6.5 代码/密钥：可横向滚动且有一键复制；长串不撑破布局。
- [ ] 6.6 图表：容器内缩放，标签不重叠到不可读；必要时降级为表格。
- [ ] 6.7 触控目标 ≥ 44×44（iOS），行操作菜单在手机上可点开。
- [ ] 6.8 弹窗在 320 宽下不超出视口，内容可滚动，关闭按钮常驻可见。

## 7. 无假成功 / 诚实边界（最高优先级）

- [ ] 7.1 演示模式有全局可见标识，且**所有写操作**（保存设置/创建令牌/充值/支付/发送邮件/绑定 OAuth/权限校验）要么走本地 mock 并明示"演示数据，未提交后端"，要么禁用并说明原因。
- [ ] 7.2 Network 面板核对：演示模式下不得向线上域名发写请求；生产模式不得静默失败后弹"成功"。
- [ ] 7.3 支付：未配置网关 → 按钮禁用/提示"未配置支付方式"；已配置但无凭据 → 明确 `BLOCKED`，不得伪造二维码或跳转。
- [ ] 7.4 邮件：SMTP 未配置 → 明确提示；不得显示"验证码已发送"。
- [ ] 7.5 第三方 OAuth：client id/secret 缺失 → 按钮隐藏或提示未启用；不得用假账号登录。
- [ ] 7.6 上传/导入：失败要显示真实错误（文件过大/格式不支持/网络失败），不得显示成功。
- [ ] 7.7 API 适配层：未验证接口在 `docs/API-STATUS.md` 标 `unverified`，界面不声称"实时数据"。
- [ ] 7.8 任何"示例数据"都要有标识（如"示例"徽标或设置项），且不写入用户真实账户。

## 8. 可访问性与键盘

- [ ] 8.1 全部交互元素可 Tab 到达，焦点可见（非 `outline:none` 无替代）。
- [ ] 8.2 弹窗/抽屉：打开聚焦首个可交互项，Tab 循环，Esc 关闭，关闭后焦点回到触发元素。
- [ ] 8.3 语义：`nav/main/h1/table/th scope`、按钮用 `button`、表单 `label` 关联。
- [ ] 8.4 图标按钮有 `aria-label`；状态变化有 `aria-live`（toast/保存结果）。
- [ ] 8.5 只用键盘完成：登录 → 创建令牌 → 复制 → 退出。
- [ ] 8.6 200% 缩放不破版。

## 9. 交付判定

| 维度 | 通过条件 |
|---|---|
| 覆盖 | 87/87 页面有证据；13 重定向 + 19 legacy 全通 |
| 功能 | §4 全部 PASS，或有 `BLOCKED` 且理由成立（缺凭据不算失败，假装成功算失败） |
| 权限 | §3 矩阵全格实测，无越权数据、无仅靠菜单隐藏 |
| 主题 | 亮/暗/系统三态 + 无闪 + 对比度抽查通过 |
| 响应式 | 320/390/768/1440 无整页横向滚动，表格有滚动提示 |
| 诚实 | 无假成功；演示/生产隔离；未验证接口已声明 |
| 构建 | install/typecheck/build/preview 真实通过，输出已粘贴 |

**结论写法（必须）：**
```
页面覆盖：__/87  PASS（差集：__）
重定向/legacy：__/32 PASS
功能项：PASS __ / FAIL __ / BLOCKED __（列明）
权限矩阵：__/__ PASS
主题：PASS/FAIL   响应式：PASS/FAIL（列出破裂宽度）
构建：install/typecheck/build 真实结果（粘贴命令与退出码）
假成功风险：无 / 存在（列出）
```
