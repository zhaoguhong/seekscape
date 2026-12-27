import { ArrowRight } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'

interface Props {
	language: Language
	hidden: number
	example?: ScenicArea
	empty: boolean
	expanded?: boolean
	trails: boolean
	scoped: boolean
	onToggle: () => void
}

export default function SearchDetailsNotice({
	language,
	hidden,
	example,
	empty,
	expanded,
	trails,
	scoped,
	onToggle,
}: Props) {
	if (!expanded && !hidden && (!trails || empty)) return null
	const count = hidden.toLocaleString(language)
	const message = expanded
		? t(language, 'matchesRevealed')
		: !hidden
			? ''
			: empty
				? t(language, trails ? 'trailMatches' : 'detailMatches', { count })
				: t(language, 'hiddenDetails', { count }) +
					(example ? (language === 'zh' ? ' 例如' : ' For example, ') + placeName(example, language) : '')
	return (
		<div className={`discovery-notice ${!scoped && !trails ? 'is-overview' : ''}`}>
			{trails && !empty && <span>{t(language, 'trailCaution')} </span>}
			<span>{message}</span>
			{(expanded || hidden > 0) && (
				<button type="button" className="text-button" onClick={onToggle}>
					{t(language, expanded ? 'hideMatches' : scoped ? 'revealMatches' : 'showAllDetails')}
					<ArrowRight size={13} />
				</button>
			)}
		</div>
	)
}
