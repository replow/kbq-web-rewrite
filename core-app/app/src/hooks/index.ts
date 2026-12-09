import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, type Method } from '../lib/api'

/** Fetch with loading/error/reload. `success:false` is treated as an error. */
export function useApi<T = any>(path: string | null, params?: Record<string, unknown>, method: Method = 'GET') {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(!!path)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify([path, params, method])
  const seq = useRef(0)
  const load = useCallback(async () => {
    if (!path) return
    const id = ++seq.current
    setLoading(true); setError(null)
    try {
      const r = await api<T>(method, path, params)
      if (id !== seq.current) return
      if (r.success) setData(r.data as T)
      else setError(r.message || '请求失败')
    } catch (e) {
      if (id === seq.current) setError((e as Error).message || '网络错误')
    } finally {
      if (id === seq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => { load() }, [load])
  return { data, loading, error, reload: load, setData }
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · 空悲切 KBQ API` }, [title])
}

/** URL-synced state for filters/pagination so views are shareable and survive reload. */
export function useQueryState() {
  const [sp, setSp] = useSearchParams()
  const get = (k: string, d = '') => sp.get(k) ?? d
  const set = useCallback((patch: Record<string, string | number | undefined | null>, resetPage = true) => {
    setSp((prev) => {
      const n = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === '') n.delete(k)
        else n.set(k, String(v))
      }
      if (resetPage && !('p' in patch)) n.delete('p')
      return n
    }, { replace: true })
  }, [setSp])
  return { get, set, sp }
}

/** Warn on navigation away/reload with unsaved form edits. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
}
