import React, { lazy, startTransition, Suspense, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { CatalogProvider } from './hooks/useCatalog.tsx'
import AppRecovery from './components/AppRecovery.tsx'
import { datasetRequest } from './lib/datasets.ts'
import { readFavorites } from './lib/scenic.ts'
import { usesExplorer } from './lib/themes.ts'
import { initializeAppearance } from './lib/appearance.ts'
import './index.css'
import './appearance.css'

initializeAppearance()

const explore = usesExplorer(new URL(location.href))
const preload = document.createElement('link')
preload.rel = 'preload'
preload.as = 'fetch'
preload.crossOrigin = 'anonymous'
const params = new URL(location.href).searchParams
let savedDirectory = false
if (params.get('view') === 'saved') {
  try { savedDirectory = readFavorites(localStorage).size > 0 } catch { /* Storage may be disabled. */ }
}
const localBrowse = params.has('place') || savedDirectory || (params.get('view') !== 'saved' && (params.has('region') || params.has('city')))
const file = !explore ? 'theme-directory.json' : localBrowse ? 'local/v1/directory.json' : 'catalog-seed.json'
preload.href = datasetRequest(file + ('DecompressionStream' in window ? '.gz' : ''))[0]
document.head.appendChild(preload)

const Explorer = lazy(() => import('./App.tsx'))
const Themes = lazy(() => import('./ThemeAtlasApp.tsx'))

function Site() {
  const [exploring, setExploring] = useState(explore)
  const [visitedBoth, setVisitedBoth] = useState(false)
  useEffect(() => {
    const update = () => {
      const next = usesExplorer(new URL(location.href))
      startTransition(() => {
        if (next !== explore) setVisitedBoth(true)
        setExploring(next)
      })
    }
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  const fallback = <div className="app-recovery" aria-busy="true">Seekscape</div>
  return <Suspense fallback={fallback}>
    {(visitedBoth || !exploring) && <div hidden={exploring}><Themes active={!exploring}/></div>}
    {(visitedBoth || exploring) && <div hidden={!exploring}><Explorer active={exploring}/></div>}
  </Suspense>
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppRecovery><CatalogProvider><Site /></CatalogProvider></AppRecovery>
  </React.StrictMode>,
)
