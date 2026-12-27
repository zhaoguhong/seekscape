import { ChevronRight, ListPlus } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'
import { placeName } from '../lib/scenic.ts'
import { followsInPlace } from '../lib/site-navigation.ts'
import type { Theme, ThemeAtlas, ThemeHit, ThemeText } from '../lib/themes.ts'

interface Props {
	hit: ThemeHit
	atlas: ThemeAtlas
	language: Language
	text?: ThemeText
	onPick?: (theme: Theme, ids: string[]) => void
	scope: string
	shown: boolean
	navigate: (id: string, slug?: string) => void
}
export default function ThemeResult({ hit, atlas, language, text, scope, shown, navigate, onPick }: Props) {
	const { theme, members } = hit
	const zh = language === 'zh'
	const selected = members[0]
	const url = (id?: string) =>
		import.meta.env.BASE_URL +
		'themes/' +
		theme.id +
		'/?' +
		new URLSearchParams(id ? { lang: language, member: id } : { lang: language })
	const summary =
		(selected && hit.kind === 'text' && text?.[selected]?.[zh ? 0 : 1]) ||
		(shown && !selected ? theme.description[language] : undefined)
	const total = theme.members.length
	const count =
		selected && members.length < total
			? zh
				? `${members.length}/${total} 处`
				: `${members.length} of ${total}`
			: total + (zh ? '处' : ' places')
	return (
		<>
			<a
				href={url(selected)}
				data-theme={theme.id}
				aria-current={shown ? 'true' : undefined}
				onClick={(e) => {
					if (followsInPlace(e)) {
						e.preventDefault()
						navigate(theme.id, selected)
					}
				}}
			>
				<span className="atlas-card-body">
					<strong>{theme.name[language]}</strong>
					{selected && (
						<span className="atlas-match">
							{scope} · {hit.guide && <>{hit.guide[language]} · </>}
							{placeName(atlas.places[selected], language)}
						</span>
					)}
					{summary && <span className={selected ? 'atlas-excerpt' : 'atlas-synopsis'}>{summary}</span>}
					{!selected && (
						<span className="atlas-sample">
							{scope} ·{' '}
							{theme.members
								.slice(0, 2)
								.map((id) => placeName(atlas.places[id], language))
								.join(' · ')}
						</span>
					)}
				</span>
				<span className="atlas-card-count">
					{count}
					<ChevronRight size={15} />
				</span>
			</a>
			{members.length > 1 && (
				<div className="atlas-more-matches">
					<span>{zh ? '同一主题' : 'Also in this theme'}</span>
					{members.slice(1).map((id) => (
						<a
							key={id}
							data-theme-member={id}
							href={url(id)}
							onClick={(e) => {
								if (followsInPlace(e)) {
									e.preventDefault()
									navigate(theme.id, id)
								}
							}}
						>
							{placeName(atlas.places[id], language)}
							<ChevronRight size={13} />
						</a>
					))}
					{onPick && (
						<button data-theme-pick={theme.id} onClick={() => onPick(theme, members)}>
							<ListPlus size={15} aria-hidden="true" />
							{zh ? '挑选这 ' + members.length + ' 处' : 'Pick these ' + members.length}
						</button>
					)}
				</div>
			)}
		</>
	)
}
