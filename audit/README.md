# 路由审计产物（独立审计员，只读）

来源：`/var/minis/workspace/new-api-v1.0.0-rc.52/web`（未修改）
版本：new-api v1.0.0-rc.52
生成：2026-12-08，全部结论来自 `rg` 扫描 + 生成路由树 + section registry，不猜测。

## 文件

| 文件 | 内容 |
|---|---|
| `routes.json` | 机器可读清单：87 页面（含 source/evidence/role/module/flows）、4 layout、11 动态模板、13 重定向、统计口径 |
| `ROUTE-AUDIT.md` | 总数与口径、按角色模块表、动态/兼容路由、菜单结构、17 条容易漏的点、结论 |
| `ACCEPTANCE.md` | 可执行验收清单（覆盖/功能/权限/亮暗/响应式/无假成功/构建/可访问性/判定） |
| `CONTRACT-NOTES.md` | 请求入口、环境、登录会话与刷新、四层权限、模块→接口、数据形状、安全边界 |
| `routes.txt` | 87 个页面 URL，逐行 |
| `redirects.txt` | 13 条重定向 → 目标 |
| `route-coverage.csv` | 87 行覆盖跟踪表（可直接填 implementedPath/status 作为 ROUTE-MATRIX 底稿） |
| `endpoints-scan.txt` | 按 api.ts 文件分组的端点原始扫描结果（证据，未含任何凭据） |
| `verify-routes.sh` | 深链/重定向冒烟脚本（`./verify-routes.sh http://127.0.0.1:PORT`） |
| `build-routes.py` | 从审计表生成 `routes.json` 并断言 87/39 计数 |

## 关键数字

- 路由文件 66 = 1 root + 2 pathless layout + 1 嵌套 layout + 62 可寻址节点
- 62 = 38 独立页面 + 11 动态模板 + 13 重定向
- 页面 87 = 38 + 49 展开（dashboard 4 / models 3 / usage-logs 3 / settings 39）
- 角色：公开 21 / 用户 15 / 管理员 12 / 超管 39

## 给实施方的三条硬约束

1. 87 页逐页可寻址、可刷新、有独立标题与内容，不允许 GenericPage 套标题。
2. 13 条重定向 + 19 条 legacy 映射（`/console/*`、`/login`、`?tab=` 设置深链）必须继续工作。
3. 演示模式与真实接口物理隔离；支付/邮件/OAuth 缺凭据时给诚实状态，不得假成功。
