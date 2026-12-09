/**
 * Opus-Admin 演示数据层：getDemoApi(): AdminApi。
 * - 零网络请求：所有数据来自 ./demo/* 的内存仓库，持久化到 localStorage（键前缀 `kbq.admin.demo.`）。
 * - 每个方法模拟 120–300ms 延迟，校验失败抛 Error(中文消息)。
 * - 涉及外部系统的操作（测试渠道、查询余额、拉取上游模型、模型同步、节点同步、插件下载/安装、OAuth、试运行）
 *   一律返回 simulated:true 或抛出「演示模式不连接上游」错误，不伪装真实成功。
 * - 密钥类字段从不入库：渠道仅记 key_count；兑换码仅存掩码（生成当次返回完整演示码 DEMO…）；
 *   插件 secret 配置只存 true（已配置）/ ''（未配置）。
 */
import type { AdminApi } from './api';
import { channelApi } from './demo/channels';
import { modelApi } from './demo/models';
import { userApi } from './demo/users';
import { sysApi } from './demo/system';
import { DEMO_PREFIX, resetStore, SIMULATED_NOTE } from './demo/store';

let singleton: AdminApi | null = null;

export function getDemoApi(): AdminApi {
  if (!singleton) {
    singleton = { mode: 'demo', ...channelApi, ...modelApi, ...userApi, ...sysApi };
  }
  return singleton;
}

/** 清空全部管理端演示数据（localStorage + 内存），下次读取时按种子重建。调用后页面应重新加载列表。 */
export function resetAdminDemo(): void {
  resetStore();
}

export { DEMO_PREFIX as ADMIN_DEMO_STORAGE_PREFIX, SIMULATED_NOTE as ADMIN_DEMO_SIMULATED_NOTE };
export { DEMO_GROUPS } from './demo/seedChannels';
export { DEPLOYMENT_NOTE as ADMIN_DEMO_DEPLOYMENT_NOTE } from './demo/models';
