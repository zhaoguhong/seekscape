import { ArrowUpRight } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'
import { relatedReading } from '../lib/related-reading.ts'
import './RelatedReading.css'

interface Props {
	slug?: string
	themeId?: string
	language: Language
}

export default function RelatedReading({ slug, themeId, language }: Props) {
	const links = relatedReading({ slug, themeId })
	if (!links.length) return null
	const label = language === 'zh' ? '延伸阅读' : 'Further reading'
	const Heading = slug === undefined ? 'h2' : 'h3'
	return (
		<nav className="related-reading" aria-label={label}>
			<Heading>{label}</Heading>
			{links.map(({ site, path, title }) => (
				<a
					key={site.origin + path}
					href={site.origin + path}
					hrefLang="zh-CN"
					target="_blank"
					rel="noopener noreferrer"
				>
					<span>
						<small>{site[language]}</small>
						{title[language]}
					</span>
					<ArrowUpRight size={15} aria-hidden="true" />
				</a>
			))}
		</nav>
	)
}
