import { Bookmark, Compass, Info, Layers, Mountain, Moon, Sun } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'

import { toggleAppearance, useAppearance } from '../lib/appearance.ts'
import './SiteHeader.css'

import { followsInPlace, followSiteLink, switchSiteView, type SiteView } from '../lib/site-navigation.ts'
interface HeaderProps {
  language: Language
  view: SiteView
  toggleLanguage: () => void
  onAbout?: () => void
}

export default function SiteHeader({ language, view, toggleLanguage, onAbout }: HeaderProps) {
  const zh = language === 'zh'
  const nav = [
    { key: 'themes', label: zh ? '主题地图' : 'Themes', Icon: Layers },
    { key: 'explore', label: zh ? '自由探索' : 'Explore', Icon: Compass },
    { key: 'saved', label: zh ? '想去' : 'Saved', Icon: Bookmark },
  ] as const
  const dark = useAppearance() === 'dark'
  const appearanceLabel = dark ? (zh ? '切换到亮色模式' : 'Switch to light mode') : (zh ? '切换到暗色模式' : 'Switch to dark mode')
  return <header className="app-header site-header">
    <a className="brand" onClick={followSiteLink} href={`?lang=${language}`} aria-label={t(language, 'home')}>
      <span className="brand-mark"><Mountain size={20} strokeWidth={1.7}/><span/></span>
      <span className="brand-copy"><strong>{zh ? '寻境' : 'Seekscape'}</strong></span>
    </a>
    <nav className="main-nav" aria-label={t(language, 'navigation')}>
      {nav.map(({ key, label, Icon }) => <a key={key} className={`nav-button${key === view ? ' active' : ''}`}
        aria-current={key === view ? 'page' : undefined} href={key === 'themes' ? `?lang=${language}` : `?view=${key}&lang=${language}`}
        onClick={e => {
          if (followsInPlace(e)) {
            e.preventDefault()
            switchSiteView(key, language)
          }
        }}><Icon size={15}/><span>{label}</span></a>)}
    </nav>
    <div className="header-actions">
      <button type="button" className="appearance-toggle" onClick={toggleAppearance} aria-label={appearanceLabel} title={appearanceLabel}>
        {dark ? <Sun size={18} aria-hidden="true"/> : <Moon size={18} aria-hidden="true"/>}
      </button>
      <button className="language-button" onClick={toggleLanguage} aria-label={(zh ? 'EN · ' : '中文 · ') + t(language, 'language')} title={t(language, 'language')}>{zh ? 'EN' : '中文'}</button>
      {onAbout && <button className="about-button" onClick={onAbout} aria-label={t(language, 'about')} title={t(language, 'about')}><Info size={16}/></button>}
    </div>
  </header>
}
