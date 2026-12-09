import { useSyncExternalStore } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'kbq.theme'
const listeners = new Set<() => void>()
const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch { /* ignore */ }
  return 'system'
}

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && !!mq?.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

let current = read()
apply(current)
mq?.addEventListener?.('change', () => { if (current === 'system') { apply('system'); listeners.forEach((l) => l()) } })

export function setTheme(p: ThemePref) {
  current = p
  try { localStorage.setItem(KEY, p) } catch { /* ignore */ }
  apply(p)
  listeners.forEach((l) => l())
}

export function useTheme() {
  const pref = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => current)
  const resolved = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  return { pref, resolved, setTheme }
}
