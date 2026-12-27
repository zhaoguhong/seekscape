import { readCatalogInputs } from './lib/startup-assets.ts'
import { coastalCandidate } from '../src/lib/beaches.ts'
import { hasVerifiedPosition } from '../src/lib/geo.ts'

const { places } = await readCatalogInputs('public/data')
const rows = places
	.filter((area) => !area.country_codes?.length && coastalCandidate(area))
	.map((area) => ({
		slug: area.slug,
		name: area.name_zh,
		position: [area.longitude, area.latitude],
		reason: area.duplicate_of ? 'duplicate' : !hasVerifiedPosition(area) ? 'unverified' : undefined,
		duplicateOf: area.duplicate_of,
	}))
	.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
process.stdout.write(JSON.stringify(rows))
