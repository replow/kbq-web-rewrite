# KBQ Web Rewrite

空悲切（KBQ API）/ new-api `v1.0.0-rc.52` 前端全量重写。React 19 + TypeScript + esbuild，浅色纯白 / 深色近黑，简约风格。

覆盖审计基线全部 **87 个页面** 与 13 条重定向 + legacy `/console/*` 兼容链接，见 [docs/ROUTE-MATRIX.md](docs/ROUTE-MATRIX.md)。

## 目录

| 路径 | 内容 |
|---|---|
| `core-app/app/` | 应用工程（唯一可构建入口） |
| `core-app/app/src/pages/` | Core：公开页、认证页、错误页、用户控制台、操练场/聊天 |
| `core-app/app/src/modules/admin/` | 管理端 10 页（渠道、模型 3 区、用户、兑换码、订阅、系统信息、任务插件、请求处理）及其 demo/live 适配器 |
| `core-app/app/src/modules/settings/` | 超管系统设置 39 页（8 组）及其壳层、demo/live 适配器 |
| `core-app/tests/` | `static.mjs`（覆盖/导入/品牌词/密钥扫描）、`e2e.mjs`（真实 Chrome 逐页验收）、`run-all.mjs` |
| `modules/user/` | 并行阶段的用户模块基础层，**未接入**（Core 版用户页完成度更高，按 CORE-API §7 选用 Core 版） |
| `docs/` | 路由覆盖表、route-manifest.json、API 状态、参考笔记、设计 token、进度、测试结果、截图 |
| `spec/` / `audit/` | 任务书、并行契约、核心接口约定 / rc.52 路由审计基线（只读） |
| `PROJECT-MEMORY.md` | 项目决策与阶段记录 |

## 运行

需要 Node ≥ 20 与 pnpm。测试另需本机 Chrome 或 Edge（可用 `KBQ_CHROME` 指定路径）。

```sh
cd core-app/app
pnpm install            # pnpm 11 会提示 esbuild 构建脚本被忽略；平台二进制随可选依赖安装，实测可直接使用
node scripts/build.mjs              # 生产构建，默认演示模式 → dist/
node scripts/build.mjs --mode=api   # 默认连接同源 new-api 后端的构建
node scripts/build.mjs --serve      # 开发构建（未压缩 + sourcemap）
node scripts/preview.mjs 4174       # 预览 dist/，SPA 回退，仅绑定 127.0.0.1
node ../tests/run-all.mjs           # typecheck → build → static → e2e
node ../tests/run-all.mjs --shots   # 同上并输出 docs/screenshots/
```

## 演示模式与生产模式

- 演示模式（默认）：全部请求由浏览器内 mock 处理，**零网络请求**。登录页可选普通用户 / 管理员 / 超管三种身份。支付、邮件、OAuth、上游同步、模型调用、插件安装等外部动作会明确拒绝或标注「模拟」，不会伪装成功。
- 生产模式：同源请求 new-api，access token 只存内存，401 单次刷新重放；HTTP 200 + `success:false` 视为失败；密钥字段只写不回显。
- live 端点已对照 rc.52 源码核对，但**尚未与真实后端联调**，见 [docs/API-STATUS.md](docs/API-STATUS.md)。
- 运行时可在顶栏切换模式，切换会清空会话。
