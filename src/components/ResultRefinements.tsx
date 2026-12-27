import { useMemo } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Language } from '../lib/i18n.ts'
import type { ScenicArea } from '../lib/place-types.ts'
import { resultRefinements, type Refinement, type ResultScope } from '../lib/result-refinements.ts'
import './ResultRefinements.css'

interface Props extends ResultScope {
	limit?: number
	places: ScenicArea[]
	language: Language
	onChange: (field: Refinement, value: string) => void
}

export default function ResultRefinements({
	places,
	language,
	onChange,
	limit,
	province,
	city,
	district,
	category,
	grade,
}: Props) {
	const facets = useMemo(
		() => resultRefinements(places, { province, city, district, category, grade }, language),
		[places, language, province, city, district, category, grade],
	)
	if (!facets.length) return null
	return (
		<div
			className="result-refinements"
			role="group"
			aria-label={language === 'zh' ? '缩小结果范围' : 'Narrow these results'}
		>
			{facets.slice(0, limit).map(({ name, field, options }) => (
				<label key={field}>
					<span>{name}</span>
					<ChevronDown aria-hidden="true" size={13} />
					<select
						value=""
						data-refine={field}
						aria-label={name}
						onChange={(event) => onChange(field, event.target.value)}
					>
						<option value="">{name}</option>
						{options.map((row) => (
							<option value={row.value} key={row.value}>
								{row.label} · {row.count.toLocaleString(language)}
							</option>
						))}
					</select>
				</label>
			))}
		</div>
	)
}
