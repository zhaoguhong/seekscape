import React, { lazy, startTransition, Suspense, useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { CatalogProvider } from './hooks/useCatalog.tsx'
import AppRecovery from './components/AppRecovery.tsx'
import { datasetRequest } from './lib/datasets.ts'
import { readExplorerEntry } from './lib/navigation.ts'
import { lookupShard } from './lib/local-catalog.ts'
import { readFavorites } from './lib/favorites.ts'
import { normalizeSearch } from './lib/search-normalize.ts'
import { usesExplorer } from './lib/themes.ts'
import { initializeAppearance } from './lib/appearance.ts'
import { initializePreferences } from './lib/visit-preferences.ts'
import { initializeNavigation, subscribeNavigation } from './lib/site-navigation.ts'
import './index.css'
import './appearance.css'

// Static theme pages provide crawler metadata. Resume the same shareable
// query route used by existing bookmarks and the in-app navigation.
const landing = new URL(location.href)
const themePath = landing.pathname.slice(import.meta.env.BASE_URL.length).match(/^themes\/([a-z0-9-]+)\/(?:index\.html)?$/)
if (themePath) {
  landing.pathname = import.meta.env.BASE_URL
  landing.searchParams.set('theme', themePath[1])
  history.replaceState(history.state, '', landing)
}
initializePreferences()
initializeNavigation()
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
    return subscribeNavigation(update)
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
