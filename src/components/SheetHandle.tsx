import { useRef } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'

export type SheetSize = 'peek' | 'default' | 'full'

export default function SheetHandle({ size, onChange, language, controls }: {
  size: SheetSize; onChange: (size: SheetSize) => void; language: Language; controls: string
}) {
  const drag = useRef<{ y: number; height: number } | null>(null)
  const moved = useRef(false)
  const handle = useRef<HTMLButtonElement>(null)
  const next = size === 'default' ? 'full' : 'default'
  const label = language === 'zh' ? { peek: '展开面板', default: '全屏阅读', full: '缩小面板' } : { peek: 'Open panel', default: 'Expand to full screen', full: 'Reduce panel' }
  return <div className="sheet-grabber">
    {size === 'default' && <button type="button" className="sheet-hide" aria-controls={controls}
      onClick={() => { onChange('peek'); handle.current?.focus() }}>
      <ChevronDown size={14}/>{language === 'zh' ? '收起' : 'Hide'}
    </button>}
    <button ref={handle} type="button" className="sheet-resize" aria-controls={controls} aria-expanded={size !== 'peek'}
      onKeyDown={event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        onChange(event.key === 'ArrowUp' ? size === 'peek' ? 'default' : 'full' : size === 'full' ? 'default' : 'peek')
      }}
      onPointerDown={e => {
        drag.current = { y: e.clientY, height: e.currentTarget.closest('aside')!.offsetHeight }
        moved.current = false
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={e => {
        if (!drag.current) return
        const delta = drag.current.y - e.clientY
        if (Math.abs(delta) < 8 && !moved.current) return
        moved.current = true
        const layout = e.currentTarget.closest('main')!
        layout.style.setProperty('--drag-height', Math.max(34, Math.min(layout.clientHeight, drag.current.height + delta)) + 'px')
      }} onPointerUp={e => {
        const start = drag.current
        drag.current = null
        const layout = e.currentTarget.closest('main')!
        layout.style.removeProperty('--drag-height')
        if (!start || Math.abs(e.clientY - start.y) < 22) return
        moved.current = true
        const height = start.height + start.y - e.clientY
        if (e.clientY < start.y) onChange(size === 'peek' && height < layout.clientHeight * .78 ? 'default' : 'full')
        else onChange(size === 'full' && height > layout.clientHeight * .18 ? 'default' : 'peek')
      }} onPointerCancel={e => { drag.current = null; e.currentTarget.closest('main')?.style.removeProperty('--drag-height') }}
      onClick={() => { if (!moved.current) onChange(next); moved.current = false }}>
      <span aria-hidden="true"/>{size === 'full' ? <ChevronDown size={14}/> : <ChevronUp size={14}/>} {label[size]}
    </button>
  </div>
}
