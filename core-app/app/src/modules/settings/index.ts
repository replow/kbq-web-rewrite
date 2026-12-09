/**
 * Opus-Settings 模块统一出口（PARALLEL-CONTRACT §2）。
 *
 * - routes：39 个 `/system-settings/<group>/<id>` → 子页组件，由 registry.ts 的 SECTIONS（页面清单唯一真源）生成。
 * - 注意：子页组件依赖 useSettings()，必须在 <SettingsProvider> 内渲染；直接单独挂载会抛错。
 *   推荐整体挂载 <SettingsShell pathname=… />（含 role===100 校验、分组导航、加载/错误态、未保存守卫），
 *   当前集成方式见 src/pages/settings/Settings.tsx。
 */
import type { ComponentType } from 'react';
import { SECTIONS } from './registry';
import { SETTINGS_BASE } from './schema';

export const routes: Record<string, ComponentType> = Object.fromEntries(
  SECTIONS.map((s) => [`${SETTINGS_BASE}/${s.group}/${s.id}`, s.component]),
);

export { SettingsShell } from './SettingsShell';
export type { SettingsShellProps } from './SettingsShell';
export { configureSettingsModule, SettingsProvider } from './context';
export type { SettingsModuleConfig } from './context';
export { GROUPS, SECTIONS, findSection, resolveSettingsPath } from './registry';
export type { GroupDef, SectionDef } from './registry';
export { ENDPOINTS as SETTINGS_ENDPOINTS, SECRET_KEYS, SETTINGS_BASE, isSecretKey } from './schema';
export { createDemoAdapter, resetDemoSettings } from './demoData';
export { createLiveAdapter } from './api';
export type { SettingsAdapter, Transport } from './api';
export type { GroupId, SettingsMode, SecretState, OptionMap } from './types';
