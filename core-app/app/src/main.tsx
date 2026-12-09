import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import './styles/tokens.css'
import './styles/base.css'
import './styles/layout.css'
import { Providers } from './components/ui'
import { SecureVerificationProvider } from './components/SecureVerification'
import { routes } from './routes/router'
import { bootstrap, useSession } from './lib/session'
import { api } from './lib/api'
import { isDemo } from './lib/mode'

const router = createBrowserRouter(routes)

// Global setup guard (原站 __root.tsx beforeLoad): in api mode, until GET /api/setup
// has once reported an initialised system, every navigation outside /setup checks it
// and an uninitialised system is sent to /setup. A failed check is ignored (retried on
// the next navigation), exactly like the original. Demo mode is always initialised.
let setupChecked = isDemo()
let setupChecking = false
async function checkSetup(pathname: string) {
  if (setupChecked || setupChecking || pathname.startsWith('/setup')) return
  setupChecking = true
  try {
    const r = await api<{ status?: boolean }>('GET', '/api/setup', { t: Date.now() })
    if (r.success && r.data) {
      if (!r.data.status) { if (!router.state.location.pathname.startsWith('/setup')) router.navigate('/setup', { replace: true }) }
      else setupChecked = true
    }
  } catch { /* offline: try again on next navigation */ } finally { setupChecking = false }
}
router.subscribe((s) => { checkSetup(s.location.pathname) })

// Capture ?aff= invite code on any page (原站 __root.tsx behaviour).
try { const aff = new URLSearchParams(location.search).get('aff'); if (aff) localStorage.setItem('kbq.aff', aff.trim()) } catch { /* ignore */ }

function App() {
  const { ready } = useSession()
  useEffect(() => { Promise.all([bootstrap(), checkSetup(location.pathname)]) }, [])
  if (!ready) return <div className="state" aria-busy="true" style={{ minHeight: '60vh' }}><div className="skeleton" style={{ width: 160 }} /></div>
  return <RouterProvider router={router} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><Providers><SecureVerificationProvider><App /></SecureVerificationProvider></Providers></StrictMode>
)
