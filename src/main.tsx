import React, { lazy, startTransition, Suspense, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { CatalogProvider } from './hooks/useCatalog.tsx'
import AppRecovery from './components/AppRecovery.tsx'
import { datasetRequest } from './lib/datasets.ts'
import { readExplorerEntry } from './lib/navigation.ts'
import { lookupShard } from './lib/local-catalog.ts'
import { readFavorites, normalizeSearch } from './lib/scenic.ts'
import { usesExplorer } from './lib/themes.ts'
import { initializeAppearance } from './lib/appearance.ts'
import './index.css'
import './appearance.css'

initializeAppearance()

const entryUrl = new URL(location.href)
const explore = usesExplorer(entryUrl)
function preloadDataset(file: string) {
  const preload = document.createElement('link')
  preload.rel = 'preload'
  preload.as = 'fetch'
  preload.crossOrigin = 'anonymous'
  preload.href = datasetRequest(file + ('DecompressionStream' in window ? '.gz' : ''))[0]
  document.head.appendChild(preload)
}
const params = entryUrl.searchParams
let savedDirectory = false
if (params.get('view') === 'saved') {
  try { savedDirectory = readFavorites(localStorage).size > 0 } catch { /* Storage may be disabled. */ }
}
const nearbyEntry = explore && !!readExplorerEntry(entryUrl, history.state).nearbyView
const localBrowse = nearbyEntry || params.has('place') || savedDirectory || (params.get('view') !== 'saved' && (params.has('region') || params.has('city')))
const searchKey = normalizeSearch(params.get('q') ?? '')
const file = !explore ? 'theme-directory.json' : localBrowse ? 'local/v2/directory.json' :
  searchKey && params.get('view') !== 'saved' ? 'local/v2/names-' + lookupShard(searchKey) + '.json' : 'catalog-seed.json'
preloadDataset(file)
if (file.startsWith('local/v2/names-')) preloadDataset('local/v2/directory.json')
const directId = params.get('place')
if (explore && directId && !params.has('region') && !params.has('city')) {
  preloadDataset('local/v2/ids-' + lookupShard(directId) + '.json')
}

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
