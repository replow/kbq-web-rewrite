# TEAM-BRIEF — Windows 本地收尾阶段（2026-12-08）

所有队员共享同一文件系统。项目根：`C:\Users\Administrator\Desktop\kbq-web-rewrite`，应用：`core-app\app`。

## 必读
1. `PROJECT-MEMORY.md`、`spec/BRIEF.md`（总任务书，最高约束）、`spec/CORE-API.md`（核心类名/组件/hooks 契约）、`spec/PARALLEL-CONTRACT.md`。
2. 路由与契约基线：`audit/ROUTE-AUDIT.md`、`audit/CONTRACT-NOTES.md`、`audit/routes.json`（按你的路由过滤）、`audit/endpoints-scan.txt`、`audit/ACCEPTANCE.md`。
   - 注意：`/system-info`、`/task-plugins`、`/request-processing` 实际要求 role===100（routes.json 的 access 字段写错，以 evidence 为准）。
3. 原版源码（只读、只取非视觉契约：字段、端点、校验、文案、业务行为；禁止复用其 UI 组件/布局/CSS）：
   GitHub `QuantumNous/new-api` tag `v1.0.0-rc.52`，`web/src/`。
   - 目录列表：`https://api.github.com/repos/QuantumNous/new-api/contents/web/src/features/<x>?ref=v1.0.0-rc.52`
   - 原文：`https://raw.githubusercontent.com/QuantumNous/new-api/v1.0.0-rc.52/web/src/<path>`
   - 后端 Go 源码同仓库（`controller/`、`router/`、`model/`）可用于核对端点。

## 环境
- 无 git、无全局 node。Node：`C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`
- 依赖已装在 `core-app\app\node_modules`（react 19.3、react-router 7.18、esbuild 0.25、typescript 5.9）。**不要**再 install / 改 package.json / tsconfig。
- 类型检查（在 `core-app\app` 下）：`& $node node_modules\typescript\bin\tsc -p tsconfig.json --noEmit`
  其他队员并行写文件，整体报错正常；**你只需保证自己负责的文件 0 错误**（按路径过滤输出）。
- 构建：`& $node scripts\build.mjs`（集成负责人统一跑，你可以跑但不要依赖其结果）。

## 集成结构（已由 lead 完成）
- `modules/admin`、`modules/settings` 已移入 `core-app/app/src/modules/`。从模块到核心的相对导入：`../../lib/api`、`../../components/ui`、`../../hooks`（页面在 `modules/<x>/pages/` 下则多一级 `../../../`）。
- 路由已在 `src/routes/router.tsx` 接好，守卫在路由层完成，**不要改 router.tsx / nav.ts / manifest.ts**（需要改时在最终回复里写明）。
- `modules/user/`（仓库根）未接入：Core 自带用户页已完成，按 CORE-API §7 选用 Core 版。

## 硬约束（来自 BRIEF）
- 视觉：白底/近黑底，1px 边界，克制圆角，强调色极少；禁止光晕、装饰渐变、玻璃拟态、假终端、过度动效。只用 CSS 变量（`--bg --bg-subtle --bg-muted --bg-hover --border --text --text-2 --text-3 --accent --ok --warn --danger` 等，见 tokens.css）。
- 响应式：320/390/768/1440 无整页横向滚动；表格局部滚动（`.table-wrap`）；≤720px 可用卡片列表；触控目标 ≥ 36px。
- 可访问性：语义标签、label 关联、可见焦点、Esc 关闭、焦点还原、aria-live 提示。
- 每页有自己的字段、数据、操作与验证；禁止 GenericPage 换标题。详情/增改表单/批量/筛选分页/危险确认（必要时 typeToConfirm）/空态/加载/错误/禁用态都算覆盖范围。
- 演示 vs 生产严格隔离：演示模式零网络；演示态写操作结果需标注「演示」；支付、邮件、OAuth、外部同步、真实模型调用等缺凭据流程给**诚实状态**，绝不假成功。HTTP 200 + `success:false` 视为失败。
- 密钥字段只写不回显（显示「已配置/未配置」，留空 = 不修改）。不要把任何真实密钥/令牌写入代码、文档或日志。
- UI 文案中文，品牌「空悲切 / KBQ API」，不得出现原品牌字样（New API / QuantumNous / One API）。
- 小文件、分步落盘；不要一次生成巨型文件。遇到网络失败不要无限重试，记录后继续。
- 不触碰任何线上服务器、DNS、数据库；不执行 git 操作。

## 交付回报格式（最终回复）
1. 新建/修改的文件列表；2. 每个路由：实现了哪些子流程（对应 routes.json 的 flows）；3. live 模式使用的端点及是否已核对原版源码（verified/unverified）；4. 已知缺口；5. 自己文件的 tsc 结果（贴出过滤后的输出）。
