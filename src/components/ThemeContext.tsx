import { useEffect, useState } from 'react'
import { loadDataset } from '../lib/datasets.ts'
import { followSiteLink } from '../lib/site-navigation.ts'
import type { ThemeMembership, ThemeMemberNote } from '../lib/themes.ts'
import { t, type Language } from '../lib/i18n.ts'

let membershipRequest: Promise<ThemeMembership[]> | undefined
function loadMemberships() {
  membershipRequest ??= loadDataset<ThemeMembership[]>('theme-memberships.json').catch(error => {
    membershipRequest = undefined
    throw error
  })
  return membershipRequest
}

export default function ThemeContext({ id, slug, language, description }: {
  id?: string; slug: string; language: Language; description?: string
}) {
  // Wait for membership resolution before calling a place undocumented.
  const [context, setContext] = useState<{ primary: ThemeMembership; themes: ThemeMembership[]; note: ThemeMemberNote } | null>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const themes = (await loadMemberships()).filter(theme => theme.members.includes(slug))
      if (controller.signal.aborted) return
      if (!themes.length) { setContext(null); return }
      const primary = themes.find(theme => theme.id === id) ?? themes[0]
      const notes = await loadDataset<Record<string, ThemeMemberNote>>('theme-notes/' + primary.id + '.json', controller.signal)
      if (!notes[slug]) throw Error('Missing theme member note')
      if (!controller.signal.aborted) setContext({ primary, themes, note: notes[slug] })
    }
    setFailed(false)
    setContext(undefined)
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [id, slug, attempt])
  if (failed) return <button className="text-button" onClick={() => setAttempt(n => n + 1)}>{language === 'zh' ? '重新加载相关主题' : 'Retry related themes'}</button>
  if (context === undefined) return null
  if (context === null) return description ? null : <p className="detail-note">{t(language, 'missingVisitorSummary')}</p>
  const { primary, themes, note } = context
  const text = language === 'en' ? note.description_en : note.description_zh
  return <section className="theme-context">
    <small>{primary.name[language]} · {primary.members.indexOf(slug) + 1}</small>
    {text && text !== description && <>
      <h3>{language === 'en' ? note.name_en : note.name_zh}</h3>
      <p>{text}</p>
    </>}
    <div className="theme-context-links">
      {themes.map(theme => <a className="text-button" key={theme.id} onClick={followSiteLink}
        href={'?' + new URLSearchParams({ theme: theme.id, member: slug, lang: language })}>{theme.name[language]} →</a>)}
      {primary.source && <a className="text-button" href={primary.source} target="_blank" rel="noreferrer">{language === 'zh' ? '主题参考资料' : 'Theme reference'} ↗</a>}
    </div>
  </section>
}
