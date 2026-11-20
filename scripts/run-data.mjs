import { recorder } from './lib/provenance.mjs'

const mode = process.argv[2]
const argumentsForScript = process.argv.slice(3)
const modes = {
  pack: [],
  sync: ['base-5a', 'base-coordinate-review', 'extra-places', 'publisher-links', 'osm-pipeline', 'expansion-pipeline', 'theme-landmarks', 'theme-atlas', 'coverage-audit'],
  coverage: ['coverage-import','theme-atlas','coverage-audit'],
  themes: ['theme-atlas'], landmarks: ['theme-landmarks'], extra: ['extra-places', 'theme-landmarks'], links: ['publisher-links'], osm: ['osm-pipeline'], expand: ['expansion-pipeline'],
  base: ['base-5a', 'base-coordinate-review', 'theme-atlas'],
}
if (!modes[mode]) throw new Error(`Unknown data mode: ${mode}`)
const steps = mode === 'base' && argumentsForScript.includes('--review-coordinates')
  ? ['base-coordinate-review', 'theme-atlas']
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
