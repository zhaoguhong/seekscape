import { recorder } from './lib/provenance.mjs'

const mode = process.argv[2]
const argumentsForScript = process.argv.slice(3)
const modes = {
  pack: [],
  world: ['world-landmarks', 'theme-atlas'],
  review: ['destination-review', 'theme-atlas', 'coverage-audit'],
  sync: ['base-5a', 'base-coordinate-review', 'extra-places', 'publisher-links', 'osm-pipeline', 'expansion-pipeline', 'theme-landmarks', 'destination-review', 'theme-atlas', 'coverage-audit'],
  coverage: ['coverage-import','destination-review','theme-atlas','coverage-audit'],
  themes: ['theme-atlas'], landmarks: ['theme-landmarks'],
  extra: ['extra-places', 'theme-landmarks', 'destination-review', 'theme-atlas'],
  links: ['publisher-links', 'destination-review', 'theme-atlas'],
  osm: ['osm-pipeline', 'destination-review', 'theme-atlas'],
  expand: ['expansion-pipeline', 'destination-review', 'theme-atlas'],
  base: ['base-5a', 'base-coordinate-review', 'destination-review', 'theme-atlas'],
}
if (!modes[mode]) throw new Error(`Unknown data mode: ${mode}`)
const steps = mode === 'base' && argumentsForScript.includes('--review-coordinates')
  ? ['base-coordinate-review', 'destination-review', 'theme-atlas']
  : mode === 'review' && argumentsForScript.some(arg => arg === '--sources' || arg === '--refresh')
    ? ['destination-review-evidence', ...modes.review]
    : modes[mode]
const definitions = await recorder.json('data-records/pipeline.json')
if (mode !== 'pack') {
  const { restoreSnapshot } = await import('./data-snapshot.mjs')
  await restoreSnapshot({ keepEdits: true })
}
try {
  for (const id of steps) {
    const step = definitions.steps.find(step => step.id === id)
    await recorder.runStep(id, process.execPath, ['--use-env-proxy', step.script, ...argumentsForScript])
  }
  await recorder.runStep('snapshot-pack', process.execPath, ['scripts/data-snapshot.mjs', 'pack'])
} finally {
  // Refresh the local index after both successful and failed imports.
  if (mode !== 'pack') {
    const { writeInventory } = await import('./record-data.mjs')
    await writeInventory()
  }
}
