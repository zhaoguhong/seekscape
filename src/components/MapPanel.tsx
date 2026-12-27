import { Component, lazy, Suspense, type ComponentProps } from 'react'
import { Compass, RotateCcw, WifiOff } from 'lucide-react'
import { t } from '../lib/i18n.ts'
import MapSketch from './MapSketch.tsx'
import './MapPanel.css'

const TravelMap = lazy(() => import('./TravelMap.tsx'))

// A failed module import is cached for the life of the document. Keep results
// and saved places mounted, and leave a full reload to the user. TravelMap
// itself can retry a failed style request without reloading the page.
export default class MapPanel extends Component<ComponentProps<typeof TravelMap>> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }

  render() {
    const { language } = this.props
    const { failed } = this.state
    const fallback = <section className="map-section" aria-label={t(language, 'mapLabel')} data-map-status={failed ? 'error' : 'loading'}>
      {failed && <MapSketch {...this.props}/>}
      <div className="map-status" role="status">
        {failed ? <WifiOff size={28} /> : <Compass size={28} className="loading-compass" />}
        <strong>{t(language, failed ? 'mapModuleError' : 'mapLoading')}</strong>
        <p>{t(language, failed ? 'mapErrorBody' : 'mapLoadingBody')}</p>
        {failed && <button type="button" className="text-button" onClick={() => window.location.reload()}>
          <RotateCcw size={15} />{t(language, 'reloadPage')}
        </button>}
      </div>
    </section>
    if (failed) return fallback
    return <Suspense fallback={fallback}><TravelMap {...this.props} /></Suspense>
  }
}
