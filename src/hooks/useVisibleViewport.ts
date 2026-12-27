import { useLayoutEffect, useState, type RefObject } from 'react'
import { MOBILE_LAYOUT_QUERY } from '../lib/map-layout.ts'

export function useVisibleViewport(container: RefObject<HTMLDivElement | null>) {
  const [short, setShort] = useState(false)
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const resize = () => {
      const element = container.current
      if (!element) return
      const mobile = window.matchMedia(MOBILE_LAYOUT_QUERY).matches
      const height = viewport?.scale === 1 ? Math.min(viewport.height, window.innerHeight) : window.innerHeight
      if (viewport?.scale === 1 && mobile) {
        element.style.setProperty('--visible-height', height + 'px')
      } else element.style.removeProperty('--visible-height')
      setShort(mobile && height <= 500)
    }
    resize()
    viewport?.addEventListener('resize', resize)
    window.addEventListener('resize', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      window.removeEventListener('resize', resize)
    }
  }, [container])
  return short
}
