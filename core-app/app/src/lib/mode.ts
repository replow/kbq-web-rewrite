// Runtime mode: 'demo' (in-browser mock backend, nothing leaves the browser)
// or 'api' (same-origin new-api backend). Mode is chosen at build time
// (--mode=) and can be switched at runtime; switching clears the session so
// demo identities never leak into api mode and vice versa.
declare const __KBQ_DEFAULT_MODE__: string
declare const __KBQ_BUILD_TIME__: string

export type Mode = 'demo' | 'api'
const KEY = 'kbq.mode'

export function getMode(): Mode {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'demo' || v === 'api') return v
  } catch { /* ignore */ }
  return (typeof __KBQ_DEFAULT_MODE__ !== 'undefined' && __KBQ_DEFAULT_MODE__ === 'api') ? 'api' : 'demo'
}

export function setMode(m: Mode) {
  localStorage.setItem(KEY, m)
  localStorage.removeItem('kbq.session')
  sessionStorage.clear()
  location.assign('/')
}

export const BUILD_TIME = typeof __KBQ_BUILD_TIME__ !== 'undefined' ? __KBQ_BUILD_TIME__ : 'dev'
export const isDemo = () => getMode() === 'demo'
