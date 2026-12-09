# 参考站观察笔记（REFERENCE-NOTES）

- 记录时间：2026-12-08（Asia/Shanghai）
- 记录人：设计研究（docs-ref）
- 约束来源：`spec/BRIEF.md`「视觉参考与研究」、`PROJECT-MEMORY.md` §2。主方向是 platform.deepseek.com 的配色与克制感；其他站只取信息架构和阅读体验，不拼贴、不克隆。

## 0. 方法与可信度说明

- 访问工具：先用 `web_fetch`（返回 HTML 转出的文本/Markdown）。`web_fetch` 失败时（huggingface.co 网络错误、platform.openai.com 与 developers.openai.com 被 Cloudflare 403），改用同一台机器上的 PowerShell `Invoke-WebRequest` 取原始 HTML，再用正则抽取标题、导航、标题层级与正文。
- **没有使用浏览器渲染，也没有截图。** 下文所有观察都来自 HTML 文本结构、公开 CSS 文件里的变量值，或服务端直出的内容。凡是写到"视觉"的地方，只限于从 CSS 源码读出的数值，不代表我看到了渲染效果。
- JS 渲染空壳（`<div id="root"></div>`）的页面，只记录"拿到了什么"，不推测其界面。
- 页面中出现的模型名、价格均为抓取当时的原文，仅作为呈现方式的样本，本项目不引用这些数据。

### 访问结果总表

| 站点 | 结果 | 实际拿到的内容 |
| --- | --- | --- |
| platform.deepseek.com | HTTP 200，**JS 空壳**（HTML 2782 字节，仅 `<div id="root">`） | 页面结构不可见；额外取到公开 CSS 包 `fe-static.deepseek.com/platform/static/7767.480a6c17e6.css`（315 KB），从中读出设计 token |
| deepseek.com | 301 → www.deepseek.com，HTTP 200，服务端直出 | 导航、公告条、hero、页脚分组；另取 api-docs.deepseek.com 的「模型 & 价格」页 |
| huggingface.co | `web_fetch` 两次 `fetch failed`；PowerShell HTTP 200 | 首页、/models、/pricing 的 HTML 文本 |
| openrouter.ai | HTTP 200，返回站点给爬虫的 Markdown 版（非可视页面） | 首页索引、/models、/pricing.md |
| tokenrhythm.studio | HTTP 200，服务端直出 | 首页、/models（列表在客户端加载，抓取时显示"加载中..."，计数全为 0）、/docs/overview |
| platform.openai.com | `web_fetch` HTTP 403（Cloudflare "Sorry, you have been blocked"）；PowerShell HTTP 200 但正文只有标题 "OpenAI Platform"（JS 空壳） | 控制台不可见；/docs/pricing 被 302 到 developers.openai.com/api/docs/pricing，PowerShell 取到 648 KB 服务端直出文档页（`web_fetch` 对该页同样 403） |
| openai.com | HTTP 200，内容被工具截断 | 顶部导航与首屏；/api/pricing 被重定向到 /business/pricing#api，也被截断 |
| www.stepfun.com | HTTP 200，**JS 空壳**（标题"阶跃星辰"，`<div id="root">`） | 无可见内容；改看 platform.stepfun.com（HTTP 200，服务端直出，文本 1588 字） |
| z.ai | 302 → chat.z.ai，HTTP 200，**JS 空壳**（只有标题） | 改看 z.ai/model-api（PowerShell 200，直出）与 docs.z.ai 的 Quick Start、Pricing 页 |

---

## 1. platform.deepseek.com（主方向）

**访问结果**：首页是 JS 空壳，看不到信息架构、导航、页面布局。登录后的控制台（用量、API Key、充值）无法观察，原因是需要登录且页面由 JS 渲染。以下全部来自其公开 CSS 文件中的自定义属性。

**从 CSS 读到的 token（真实数值）**

| 用途 | 浅色 | 深色 | 备注 |
| --- | --- | --- | --- |
| 页面底 `--dsw-alias-bg-base` | `#fff` | `#151517` | 主题切换用 `body[data-ds-dark-theme]` |
| 模块底 `bg-module-platform` | `#f5f6f7` | `#353638` | |
| 浮层 layer-1/2/3 | 全部 `#fff` | `#232324` / `#2c2c2e` / `#353638` | 深色模式靠"越上层越亮"区分层级 |
| 主文字 `label-primary` | `#0f1115` | `#f9fafb` | |
| 次文字 `label-secondary` | `#61666b` | `#cfd3d6` | |
| 三级 `label-tertiary` | `#81858c` | `#adb2b8` | 浅色对白底 3.71:1（我计算） |
| 说明 `label-caption` | `#adb2b8` | `#81858c` | 浅色对白底 2.13:1 |
| 边框 l1 / l2 | `rgba(0,0,0,.04)` / `rgba(0,0,0,.1)` | `rgba(255,255,255,.06)` / `.12` | 半透明边框 |
| hover 底 | `rgba(38,49,72,.06)` | `rgba(255,255,255,.08)` | |
| **品牌主色 `brand-primary`** | `#0f1115`（近黑） | `#f9fafb`（近白） | 主按钮填充 = 品牌主色，即黑底白字 / 白底黑字 |
| 主按钮 hover | `#43454a` | `#ebeef2` | |
| DeepSeek 蓝 `static-deepseek-500` | `#3964fe` | — | 只在少数 specific token 出现，例如侧栏激活项强调底 `deepseek-100 #e4edfd` |
| 侧栏 | fill `#f9fafb`，hover `#f1f3f5`，active `#ebeef2` | fill `#1b1b1c`，hover `#2c2c2e`，active `#43454a` | |
| 错误 / 警告 / 成功 | `#ec1313` / `#f59e0b` / `#22c55e` | 错误 `#f25a5a` | 饱和度高 |
| 控件高度 | xs 28 / s 32 / m 36 / l 40（另一处 48） | | |
| 字号 / 行高 | m 14px / 25px，s 12px | | |
| 字体 | `"quote-cjk-patch", "Inter", system-ui, ...` | | 加载 Inter |
| 圆角出现频次 | 10px（28 次）、12px（16）、16px（10）、8px（9）、4096px 胶囊（6） | | 按钮默认 `--dsl-button-border-radius: 4096px`，另有 8px / 10px 变体 |
| 断点 | `not all and (min-width:768px)` 出现 14 次，其次 440px | | 主断点 768 |

**对照与采纳**

- 采纳（已实现）：**主按钮用近黑/近白而非蓝色**。DeepSeek 的 `brand-primary` 就是 `#0f1115`，我们的 `.btn-primary` 用 `--text`（`#111418` / 深色 `#ececee`）做底，方向一致。蓝色 `--accent` 只用于链接、焦点、开关、进度，符合"强调色极少"。
- 采纳（已实现）：**冷灰中性色阶**。DeepSeek 的 bluish 灰阶与我们的 `--bg-subtle #f7f8fa / --bg-hover #f2f3f5 / --bg-active #e9ecf1` 几乎同值域；侧栏用浅灰底、激活项更深一级灰，与 `.sidebar` + `.nav-item.active` 的做法一致。
- 采纳（已实现）：控件高度阶梯。我们 `.btn-sm` 28、`.btn` 34、`.input` 36、触控 40，与其 28/32/36/40 接近，不再改动。
- 不采纳：**三级/说明文字的浅灰**。`#81858c` 只有 3.71:1，`#adb2b8` 只有 2.13:1，达不到 WCAG AA 正文 4.5:1。我们的 `--text-3 #6b7280` 为 4.83:1，保留。
- 不采纳：**高饱和状态色**（`#ec1313`、`#f59e0b`、`#22c55e`）。用于文字时对白底对比不足（`#f59e0b` 远低于 4.5:1）。我们用更深的 `--ok #157347`、`--warn #9a5b00`、`--danger #c4302b`，都在 5:1 以上。
- 不采纳：**深色底 `#151517` 加更亮的浮层**。BRIEF 要求"黑/近黑底"，我们 `--bg #0b0c0e` 更接近黑；层级靠 1px 边框和 `--bg-subtle/--bg-muted` 小步提亮，不靠大块亮面。
- 不采纳：**半透明边框**。叠在不同灰底上会变色，难以预测对比；我们保留实色 `--border #e5e7eb / --border-strong #d1d5db`。代价是在 `--bg-muted` 上边框略显浅，可接受。
- 不采纳：**Inter 网络字体**。我们不加载外部字体，CJK 系统字体优先（`PingFang SC`、`Microsoft YaHei` 等），首屏零字体请求。
- 不采纳：**默认胶囊按钮**。我们按钮与输入框统一 `--r-md 8px`，胶囊只留给 `.badge`、`.chip`、`.mode-pill`，形状本身区分"可操作"与"标签"。
- 参考但暂不改：其正文行高 14/25（约 1.79）比我们的 1.6 松。控制台表格密度优先，保持 1.6；长文 `.prose` 已用 1.75。

---

## 2. deepseek.com（含 api-docs 价格页）

**访问结果**：www.deepseek.com HTTP 200，服务端直出，内容在页脚处被工具截断。

**信息架构 / 导航**：顶部导航只有 6 个外链：网页版、Harness、API 开放平台、API 文档、应用下载、加入我们，另有中/EN 切换。首屏上方一条单行公告（一句话 + 链接）。hero 只有一个 h1「探索未至之境」、一行副标题和 3 个 CTA。页脚分为 产品 / 研究 / 法务 & 安全 / 加入我们 四组，底部放 ICP 备案、增值电信许可、公网安备。

**价格呈现（api-docs.deepseek.com/zh-cn/quick_start/pricing，HTTP 200）**：
- 页首一句话写清计价单位："以'百万 tokens'为单位"，并解释 token。
- 一张**模型为列、属性为行**的对比表：BASE URL（OpenAI / Anthropic 两种格式）、模型版本、思考模式、上下文长度、输出长度、功能支持（支持/不支持）、价格（缓存命中 / 未命中 / 输出 × 空闲 / 高峰）、并发限制。
- 表内用 (1)(2)(3) 脚注，表下逐条解释（旧模型名映射、高峰时段定义、并发限制链接）。
- 其余按次计费项（Search/Fetch、OCR、语音）各一张小表，列为"项目 / 计费单位 / 价格"。
- 最后一节"扣费规则"写清扣费顺序（赠送余额优先）。
- 文档框架：左侧目录分组，右侧"本页目录"，页内"复制 Markdown"，底部上一页/下一页。

**采纳**
- 采纳：**价格先写单位，再给数字**。我们的定价页和模型详情要在表头或卡片上方显式写"每百万 tokens"或对应倍率单位，避免用户猜。
- 采纳：**模型详情用"属性-值"纵表**，支持/不支持写成文字。我们已有 `.kv-list`，适合模型详情抽屉。
- 采纳：**脚注解释例外规则**（时段、别名、限制），而不是塞进表格单元格。
- 采纳：**扣费规则单独成段**。钱包/充值页说明扣费顺序与是否可退，属于诚实状态的一部分。
- 采纳：页脚分组 + 备案号位置。我们 `.pub-footer` 已是单行弱化文字，可按需加备案位。
- 采纳：**单行公告**，不用弹窗、不用横幅大图。对应我们首页/控制台的系统公告。
- 不采纳：首页 hero 极简到只有一句口号。我们首页需要说明接入方式与价格入口，保留 `.hero` + `.feature-grid`。

---

## 3. huggingface.co

**访问结果**：`web_fetch` 两次报 `TypeError: fetch failed`（网络层失败，原因未知）。PowerShell 取到首页、/models、/pricing，HTTP 均为 200，均为服务端直出 HTML。`<html class="">` 默认浅色。

**导航**：顶栏 = Logo + 搜索框（"Search models, datasets, users..."，提示 `Ctrl K`）+ Models / Datasets / Spaces / Buckets / Docs / Enterprise / Pricing + "More" 折叠菜单（Tasks、HuggingChat、Collections、Community、Blog、Learn 等）+ Log In / Sign Up。

**模型列表（/models）**：
- 左侧筛选面板，分页签 Main / Tasks / Libraries / Languages / Licenses / Other；每组只显示前若干项，其余收为 "+ 44" 这类数字按钮；参数量用区间滑块（< 1B … > 500B）并有 Reset；最后有 "Apply filters"。
- 列表头显示总数 "Models 3,306,354"、开关（Inference Available）、"Sort: Trending"。
- 每行一条：`作者/模型名`，下面一行用 "•" 分隔的元数据：任务类型 • 参数量 • 更新时间（相对时间）• 下载量 • 点赞数。

**定价（/pricing）**：三张方案卡（PRO $9/月、Team $20/人/月、Enterprise $500/人/月），每张一个 CTA + 功能清单；存储按 TB 分档；GPU 硬件是一张宽表（Name / CPU / Memory / Accelerator / VRAM / Hourly price / Monthly price），有"per hour / per month"切换。页面首段 HTML 中有大量装饰字符（✳ ⟡ ◎ ✦ ✧ 反复排列，推测是动画背景）。

**采纳**
- 采纳：**列表头"总数 + 排序"**。我们模型广场/表格工具栏应显示结果数，排序放在同一行（`.toolbar` 已支持）。
- 采纳：**行内次要元数据用"•"分隔的单行灰字**，比多列更适合手机。可用于 ≤720px 的 `.mlist` 卡片和 `.model-card`。
- 采纳：**筛选项过多时折叠为"+N"**。我们 `.chip-list` 供应商/分组标签较多时用同样方式，避免筛选栏过长。
- 采纳：**价格表的单位切换**（按小时/按月）。对应我们"每 1M / 每 1K tokens"或"倍率 / 金额"切换，用 `.seg` 实现。
- 不采纳：/pricing 的装饰字符动画背景。违反 BRIEF"禁止装饰、过度动效"。
- 不采纳：顶栏 7 个一级项 + More。我们公共站一级导航保持少量（首页 / 定价 / 文档等），控制台功能放侧栏。

---

## 4. openrouter.ai

**访问结果**：HTTP 200，但服务端返回的是**给 AI/爬虫的 Markdown 版**（站点自称 "Markdown twin"），不是可视页面。因此只能观察信息架构和数据字段，**观察不到其 UI 布局、颜色、组件**。

**信息架构**：首页索引分为 Docs / Models / Site（Rankings、Pricing、Enterprise、Providers、Compare、Collections、Apps…）/ Benchmarks 等。每个页面都有 `.md` 对应版本和 `llms.txt`。

**模型列表（/models）**：
- 先按输出模态给计数（text 465、embeddings 48、image 67…）。
- 每条：`厂商: 模型名`、等宽的模型 ID（如 `deepseek/deepseek-v4.1-flash`）、输入价 / 输出价（`$x/M tokens`）、上下文长度、模态（`text, image -> text`）、一句话简介。
- 筛选状态全部放在 URL 查询参数：`?q=`、`?output_modalities=`、`?max_price=0`、`?order=pricing-low-to-high`。

**定价（/pricing.md）**：一张方案对比表（Free / Standard / Business / Enterprise），行是功能，值是 Yes/No 或具体数字；表下 FAQ 按主题分组（计费、限速、路由、隐私、支持）。

**采纳**
- 采纳：**模型 ID 用等宽字体单独显示，可复制**。我们 `.model-card .name` 已用 `--font-mono`，并有 `overflow-wrap: anywhere` 防止长 ID 撑破手机布局。
- 采纳：**一条模型固定展示 输入价 / 输出价 / 上下文 / 模态**，价格用 `tabular-nums` 对齐（`.model-card .prices b` 已实现）。
- 采纳：**筛选状态写进 URL 查询参数**，可分享、可后退恢复。建议定价页按此实现（当前是否已实现需由页面负责人确认，本笔记不改代码）。
- 采纳：**模态/类别计数**放在筛选标签上，便于判断筛选后会不会为空。
- 采纳：FAQ 按主题分组。我们已有 `details.faq`。
- 不采纳：Rankings、Benchmarks、Apps 等社区内容，不在本项目范围。
- 不采纳：Markdown twin / llms.txt。属于站点运营能力，非前端重写范围。

---

## 5. tokenrhythm.studio（基元律动）

**访问结果**：首页、/models、/docs/overview 均 HTTP 200，服务端直出。/models 的列表由客户端加载，抓取到的是"加载中..."，所有分类计数为 0，**看不到真实模型行的样子**。这是与我们最接近的产品形态（多模型聚合 API）。

**导航**：顶栏只有 4 项：模型 / 体验 / 文档 / 用户中心。

**首页结构**：hero（英文小标语 + 中文 h1「多模型聚合接入服务」+ 一句话 + 一个 CTA）→ "01 / Capability" 四项能力卡（每项链接到对应文档或用户中心）→ "02 / Quick Start" 四步接入（注册/登录 → 创建 Key → 接入本地框架 → 开始执行，每步链接到真实路由 /register、/account/keys、/docs/…、/account/logs）→ "05 / Docs" 文档卡片 → 页脚（条款、产品、公司、ICP 备案）。

**模型页**：顶部置顶一个自研模型推广块；筛选为 供应商（全部供应商）、状态（全部 / 在线 / 测试中 / 特惠 / 维护中 / 离线）、模态页签带计数（全部 / 文本 / 图像 / 音频 / 视频 / 向量）。

**文档页**：左侧目录分组 开始 / 功能（接入各 Agent 工具）/ 动态（更新日志）/ 帮助（FAQ、错误码）；"快速开始"为 4 个编号步骤，每步一段说明 + 一个链接，写明统一调用地址 `https://tokenrhythm.studio/v1`。

**采纳**
- 采纳：**公共站一级导航控制在 4～5 项**（模型/定价、体验、文档、控制台）。与我们 `.pub-nav` 一致。
- 采纳：**"四步接入"每步直接链接到真实路由**（注册 → 令牌 → 文档 → 日志）。我们首页的接入步骤应链接 `router.tsx` 中实际存在的路由（如 `/sign-up` → `/keys` → `/pricing` → `/usage-logs`），不放无去处的装饰卡片。`.steps` 组件已存在。
- 采纳：**模型状态筛选**（在线 / 维护中 / 离线）。我们的渠道/模型可用性要用文字 + `.badge` 表示，不能只用颜色。
- 采纳：**文档快速开始写明 Base URL**，并提示"完整 Key 仅显示一次"。与我们"密钥只写不回显"的约束一致。
- 不采纳："01 / Capability"这类编号标签和 figma 箭头图标。属于营销装饰，对控制台无信息量。
- 不采纳：列表在客户端加载完成前显示 0 计数。抓取结果显示它在加载期间显示"全部0 文本0"，容易被误读为"没有模型"。我们加载态用 `.skeleton` 或"加载中"，不显示假 0。

---

## 6. platform.openai.com（含 developers.openai.com 价格文档）

**访问结果**：
- platform.openai.com 根路径：`web_fetch` 返回 HTTP 403（Cloudflare 拦截页，"Sorry, you have been blocked"）；PowerShell 返回 HTTP 200，但正文只有标题 "OpenAI Platform"，是 JS 空壳。**控制台（用量、Key、账单）完全不可见**，原因是需要登录且 JS 渲染。
- platform.openai.com/docs/pricing 被重定向到 developers.openai.com/api/docs/pricing。`web_fetch` 对该页同样 403；PowerShell 取到 648 KB 直出 HTML，可读正文约 2.1 万字。

**文档站导航**：顶层 API / ChatGPT / Docs / Use cases / Training / Resources；API 下二级为 Overview、Models、Agents、Tools、Audio & voice、Production、Training、API reference，每项带一句说明。有"Search the API docs"及建议搜索词。

**价格页**：标题下是一组切换：按维度（Flagship models / Speed / Context length Short / Long）和按服务档（Standard / Batch / Flex (beta) / Fast / Ultrafast）。表格上方一句 "Prices per 1M tokens."，列为 Model / Input / Output / Cached input / 30m write / 12h write，每张表后有 "All models" 链接。Flex 下方用星号脚注说明正在下线。页面有 "Copy Page"。

**采纳**
- 采纳：**表格上方单独一行写计价单位**（"每 1M tokens"），表头只放字段名。
- 采纳：**用分段切换（`.seg`）在同一张表的不同计费档之间切换**，比堆叠多张表短。对应我们的分组/倍率展示。
- 采纳：**"缓存输入"作为独立价格列**。OpenAI、DeepSeek、Z.ai 三家都单列缓存价格，我们模型价格若后端提供缓存倍率，应单列展示，没有则显示"—"而不是 0。
- 采纳：一级导航项带一句说明，适合我们设置页/文档目录的分组标题。
- 不采纳：深层导航（6 个顶层 × 多个二级）。我们文档范围小，保持两级以内。

---

## 7. openai.com

**访问结果**：HTTP 200，工具截断了首屏之后的内容。/api/pricing 被重定向到 /business/pricing#api，也在首屏后截断。

**可观察到的**：顶部导航 Research / Products / Business / Developers / Company / Foundation，右侧 Log in、Talk to us、Try ChatGPT；有"Skip to main content"跳转链接。首页首屏是一个对话输入框（"What can I help with?" / "Message ChatGPT"）。商业定价页顶部有限时促销横幅，下方 ChatGPT / API 两个页签。

**采纳**
- 采纳：**"跳到主要内容"链接**。我们 `base.css` 已有 `.skip-link`（获得焦点时显示）。
- 不采纳：**首页放对话输入框**。我们没有免登录的真实模型调用，放一个输入框会暗示可以直接对话，违反"缺凭据给诚实状态，绝不假成功"。体验入口放在登录后的 Playground。
- 不采纳：促销横幅。

---

## 8. www.stepfun.com / platform.stepfun.com

**访问结果**：www.stepfun.com HTTP 200，但是 **JS 空壳**（`<div id="root"></div>`，只有标题"阶跃星辰"），看不到任何内容。改看 platform.stepfun.com：HTTP 200，服务端直出（`<html style="font-size:12px">`）。另试 platform.stepfun.com/docs/pricing/details 为 404（我猜错了路径），只看到其 Mintlify 文档框架：顶部页签 首页 / 模型 / 平台指南 / 开发指南 / Step Plan / Step Code / API 参考 / 更新与公告，右上 API Key / 个人中心。

**开放平台首页结构**：顶栏 开放平台 / 模型 / 文档 / 开发者资源 / Step Plan / Step Code / AI Studio / 官网 / 登录 / EN → 轮播式 hero → "语言、语音、图像模型 同一套 API 接入" → 模型概览（按系列分组：旗舰基模、语音）→ **"三步完成首次调用"代码块，Python / cURL 两个页签，`base_url` 和 `api_key = "YOUR_STEP_API_KEY"` 占位** → 其他接入方式（订阅、Studio）→ 开发者资源与技术支持 → 页脚备案。

**采纳**
- 采纳：**接入示例代码块带语言页签（cURL / Python / Node）**，Key 用明显的占位符，绝不填真实值。我们 `.code` + `.code-bar` + `.tabs` 可组合实现；手机上 `.scroll-hint` 提示横向滚动。
- 采纳：**模型按系列/用途分组展示**，而不是一个长列表。
- 不采纳：轮播 hero（同一内容在抓取文本中出现两次，可推测为轮播）。轮播会隐藏信息，也带来动效。
- 不采纳：根元素 `font-size:12px`。我们正文 14px，手机输入框 16px 防止 iOS 缩放。

---

## 9. z.ai（含 z.ai/model-api、docs.z.ai）

**访问结果**：z.ai 302 到 chat.z.ai，HTTP 200，**JS 空壳**（只有标题 "Z.ai - Advanced AI Chatbot & Agent powered by GLM-5.3-Flash"）。z.ai/model-api（PowerShell，HTTP 200，直出）与 docs.z.ai 的 Quick Start、Pricing（`web_fetch` HTTP 200）可读。

**API 平台页**：顶栏 Chat / API / Coding Plan / Pricing / Contact / Docs / English / Login。hero 一句话 + View Docs / Start Building 两个 CTA。能力清单 9 项，每项"名称 + 一行说明"（如 Long Context — Up to 1M tokens）。之后是第三方用户评价、"自助接入 vs 联系销售"两栏对比、页脚。

**文档（Mintlify）**：顶部页签 Guides / API Reference / Coding Plan / Released Notes / Terms and Policy / Help Center；左侧分组 Get Started / Models / Capabilities / Tools / Agents；右侧 "On this page"；顶部有促销条。Quick Start 用编号步骤（Get API Key → Choose Model → Choose the Calling Method）。

**价格页**：开头写"All prices are in USD"，每张表上方一句 "Prices per 1M tokens."；列为 Model / Input / Cached Input / Cached Input Storage / Output；按 Latest / Text / Vision / Image / Video / Agents 分表；免费模型直接写 "Free"；不适用的单元格写 "-"；按次计费的工具和图片单独成表，单位写在值里（"$0.01 / use"）。

**采纳**
- 采纳：**页首声明币种**，每表声明单位。我们的价格要写明是额度、人民币还是美元，以及倍率换算方式。
- 采纳：**免费写"免费"，不适用写"—"**，不用 0 代替，避免歧义。
- 采纳：**按计费方式分表**（按 token / 按次 / 按张）。我们的"按量计费"与"按次计费"模型应分开展示，单位不同的价格不放同一列。
- 采纳：能力清单"名称 + 一行说明"的写法，适合首页 `.feature-grid`。
- 不采纳：用户评价墙、促销条。

---

## 10. 汇总：与已实现 token / layout 的对照

| 决策 | 现状（tokens.css / base.css / layout.css） | 参考依据 | 结论 |
| --- | --- | --- | --- |
| 主按钮颜色 | `.btn-primary` = `--text` 底、`--bg` 字 | DeepSeek `brand-primary #0f1115` | 保持 |
| 强调色 | 单一蓝 `--accent #2659d9 / #6f9bff`，用于链接、焦点、开关、进度、`.btn-accent` | DeepSeek 蓝只在少数 specific token 出现 | 保持，不扩大使用面 |
| 中性灰 | 冷灰 `#f7f8fa / #f2f3f5 / #e9ecf1` | DeepSeek bluish 灰 `#f9fafb / #f1f3f5 / #ebeef2` | 保持 |
| 次级文字 | `--text-3 #6b7280`（4.83:1） | DeepSeek tertiary 3.71:1、caption 2.13:1 | 保持我们的更深值 |
| 状态色 | 深色调 ok/warn/danger + soft 底 | DeepSeek 高饱和状态色 | 保持我们的，文字对比更高 |
| 暗色底 | `#0b0c0e` | DeepSeek `#151517` | 保持（BRIEF 要求近黑） |
| 边框 | 实色 `#e5e7eb / #d1d5db` | DeepSeek 半透明 | 保持实色 |
| 圆角 | 6 / 8 / 12，按钮 8 | DeepSeek 多为 10 / 12，按钮默认胶囊 | 保持，胶囊只用于标签类 |
| 字体 | 系统 CJK 栈 | DeepSeek 加载 Inter | 保持，零外部字体 |
| 控制台结构 | 232px 侧栏 + 56px 顶栏，≤1024px 侧栏收入抽屉 | DeepSeek 侧栏 token；主断点 768 | 保持 |
| 定价页 | 220px 筛选栏 + 卡片网格，≤900px 单列 | HF 左筛选、OpenRouter 字段、OpenAI/Z.ai 单位行 | 保持结构；建议补"结果数 + 排序"、单位说明行、缓存价列、URL 查询参数 |
| 表格 → 卡片 | `.has-mlist` ≤720px 切卡片 | HF 单行"•"元数据 | 保持，卡片内可用"•"压缩次要信息 |
| 代码示例 | `.code` + `.code-bar`，手机滚动提示 | StepFun 多语言页签 + 占位 Key | 建议加语言页签，Key 用占位 |
| 跳转链接 | `.skip-link` | openai.com | 已实现 |

已发现的对比度问题（详见 `docs/DESIGN-TOKENS.md` §6）：深色模式下 `.btn-danger`、`.toast.err`、`.toast.warn` 使用硬编码 `#fff` 文字，对比度分别为 2.79:1、2.79:1、2.2:1，未达 AA。本笔记不修改源代码，交由样式负责人处理。
