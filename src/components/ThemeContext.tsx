import { useEffect, useState } from 'react'
import { loadDataset } from '../lib/datasets.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import type { ThemeAtlas } from '../lib/themes.ts'
import { t, type Language } from '../lib/i18n.ts'

export default function ThemeContext({ id, slug, language }: { id: string; slug: string; language: Language }) {
  const [context, setContext] = useState<{ title: Record<Language, string>; place: ScenicArea; index: number }>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const [atlas, notes] = await Promise.all([
        loadDataset<ThemeAtlas>('theme-directory.json', controller.signal),
        loadDataset<Record<string, Partial<ScenicArea>>>(`theme-notes/${id}.json`, controller.signal),
      ])
      const theme = atlas.themes.find(item => item.id === id && item.members.includes(slug))
      if (theme && notes[slug] && !controller.signal.aborted) {
        setContext({ title: theme.name, place: { ...atlas.places[slug], ...notes[slug] }, index: theme.members.indexOf(slug) + 1 })
      }
    }
    setFailed(false)
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [id, slug, attempt])
  if (failed) return <button onClick={() => setAttempt(n => n + 1)}>{t(language, 'dataErrorTitle')} · {t(language, 'retry')}</button>
  if (!context) return null
  return <section className="theme-context">
    <small>{context.title[language]} · {context.index}</small>
    <h3>{placeName(context.place, language)}</h3>
    <p>{context.place[language === 'zh' ? 'description_zh' : 'description_en']}</p>
  </section>
}
