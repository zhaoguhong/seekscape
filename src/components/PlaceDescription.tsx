import { ArrowUpRight } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'
import type { ScenicArea } from '../lib/scenic.ts'

export default function PlaceDescription({
	area,
	language,
	descriptionLanguage = language,
}: {
	area: ScenicArea
	language: Language
	descriptionLanguage?: Language
}) {
	const source = area.description_sources?.[descriptionLanguage]
	const licenseUrl =
		source?.license_url ||
		(source?.license === 'CC BY-SA 4.0' ? 'https://creativecommons.org/licenses/by-sa/4.0/' : undefined)
	return (
		<p className="place-description" lang={descriptionLanguage}>
			{area[`description_${descriptionLanguage}`]}
			{source && (
				<>
					{' '}
					<a className="rating-source-link" href={source.url} target="_blank" rel="noreferrer">
						{source.provider}
						{source.source_language &&
							source.source_language !== language &&
							(language === 'zh' ? '（英文来源）' : ' (Chinese source)')}
						<ArrowUpRight size={13} />
					</a>
					{source.translation_by && (
						<>
							{' '}
							· {language === 'zh' ? '译写' : 'Translated by'} {source.translation_by}
						</>
					)}
					{source.license && (
						<>
							{' '}
							·{' '}
							{licenseUrl ? (
								<a className="rating-source-link" href={licenseUrl} target="_blank" rel="noreferrer">
									{source.license}
								</a>
							) : (
								source.license
							)}
						</>
					)}
				</>
			)}
		</p>
	)
}
