/**
 * Opus-Admin 模块统一出口（PARALLEL-CONTRACT §2）。
 *
 * - routes：原路由 → 页面组件。守卫（role≥10 / role===100）由 src/routes/router.tsx 的 RequireRole 负责，
 *   页面内部不再做角色拦截，见 MANIFEST.md。
 * - 本文件只做转出，不改变 router.tsx 的挂载方式。
 */
import type { ComponentType } from 'react';
import Channels from './pages/Channels';
import Models from './pages/Models';
import Users from './pages/Users';
import Redemptions from './pages/Redemptions';
import Subscriptions from './pages/Subscriptions';
import SystemInfo from './pages/SystemInfo';
import TaskPlugins from './pages/TaskPlugins';
import RequestProcessing from './pages/RequestProcessing';
// /oauth/plugin/:key/callback 只要求登录（页面内判断 role ≥ 10），router.tsx 直接挂载，不放入 routes 映射
import PluginCallbackGate from './pages/PluginCallbackGate';

export const routes: Record<string, ComponentType> = {
  '/channels': Channels,
  // 三个 /models/* 键指向同一组件：Models 通过 useParams().section 区分 metadata / vendors / deployments，
  // 因此必须挂在带 :section 参数的路由下（router.tsx 已用 '/models/:section' + Section 校验挂载）。
  // 若按下面的静态路径逐条挂载，useParams().section 为 undefined，页面会回落到 metadata。
  '/models/metadata': Models,
  '/models/vendors': Models,
  '/models/deployments': Models,
  '/users': Users,
  '/redemption-codes': Redemptions,
  '/subscriptions': Subscriptions,
  '/system-info': SystemInfo,
  '/task-plugins': TaskPlugins,
  '/request-processing': RequestProcessing,
};

export { Channels, Models, Users, Redemptions, Subscriptions, SystemInfo, TaskPlugins, RequestProcessing, PluginCallbackGate };

/* 运行上下文 */
export { useAdmin, AdminProvider, coreHttp } from './context';
export type { AdminContextValue } from './context';

/* 演示数据层（零网络） */
export {
  getDemoApi,
  resetAdminDemo,
  ADMIN_DEMO_STORAGE_PREFIX,
  ADMIN_DEMO_SIMULATED_NOTE,
  ADMIN_DEMO_DEPLOYMENT_NOTE,
  DEMO_GROUPS,
} from './demoData';

/* live 适配器 */
export { createLiveApi, AdminApiError, ENDPOINTS as ADMIN_ENDPOINTS, LIVE_MISSING_MSG, LIVE_PROVIDERS } from './api';
export type {
  AdminApi,
  HttpFn,
  HttpMethod,
  HttpOptions,
  ProofFn,
  PageReq,
  ChannelQuery,
  ModelQuery,
  VendorQuery,
  DeploymentQuery,
  UserQuery,
  RedemptionQuery,
  UserSubQuery,
  TaskHistoryQuery,
  RunHistoryQuery,
  UserAction,
  QuotaAdjustMode,
} from './api';
export type { OpsApi } from './ops-live';

/* 领域类型与角色常量 */
export * from './types';
