// PUT /api/user/setting replaces the whole setting object, so rc.52
// (features/profile/api.ts updateUserSettings) reads GET /api/user/self first and
// merges the patch into the current setting before saving.
import { api, type ApiResp } from '../../lib/api'

export function parseSetting(raw: unknown): Record<string, any> {
  if (raw && typeof raw === 'object') return { ...(raw as Record<string, any>) }
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
}

export async function updateUserSettings(patch: Record<string, unknown>): Promise<ApiResp> {
  const me = await api<any>('GET', '/api/user/self')
  if (!me.success || !me.data) return { success: false, message: me.message || '读取当前设置失败' }
  return api('PUT', '/api/user/setting', { ...parseSetting(me.data.setting), ...patch })
}
