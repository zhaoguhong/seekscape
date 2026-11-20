import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'

export default function PanelEdge({ hidden, controls, language, onToggle }: {
  hidden: boolean; controls: string; language: Language; onToggle: () => void
}) {
  const label = language === 'zh' ? (hidden ? '展开侧栏' : '收起侧栏') : (hidden ? 'Show sidebar' : 'Hide sidebar')
  const Icon = hidden ? ChevronRight : ChevronLeft
  return <div className="panel-edge"><button type="button" aria-controls={controls} aria-expanded={!hidden}
    title={label} aria-label={label} onClick={onToggle}><Icon size={17} aria-hidden="true"/></button></div>
}
