import { useEffect, type RefObject } from 'react'
import { MOBILE_LAYOUT_QUERY } from '../lib/map-layout.ts'

export function useVisibleViewport(container: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport
    const resize = () => {
      const element = container.current
      if (!element) return
      if (viewport?.scale === 1 && window.matchMedia(MOBILE_LAYOUT_QUERY).matches) {
        element.style.setProperty('--visible-height', Math.min(viewport.height, window.innerHeight) + 'px')
      } else element.style.removeProperty('--visible-height')
    }
    resize()
    viewport?.addEventListener('resize', resize)
    window.addEventListener('resize', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      window.removeEventListener('resize', resize)
    }
  }, [container])
}
