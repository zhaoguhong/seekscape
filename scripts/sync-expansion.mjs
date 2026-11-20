import { importCoverage } from './sync-coverage.mjs'
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { recorder } from './lib/provenance.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const python=fileURLToPath(new URL('../.cache/import-env/bin/python',import.meta.url))
const refresh=process.argv.includes('--refresh')?['--refresh']:[]
async function run(command,args) {
  await new Promise((resolve,reject)=>{
    const child=spawn(command,args,{cwd:root,stdio:'inherit'})
    child.on('error',reject)
    child.on('exit',code=>code===0?resolve():reject(new Error(`${command} exited ${code}`)))
  })
}
try {await access(new URL('../.cache/osm/china.osm.pbf',import.meta.url))} catch {throw new Error('Run npm run data:osm first to cache the OSM extract and administrative polygons.')}
await run(python,['-m','pip','install','-r','scripts/requirements-import.txt'])
await recorder.runStep('additional-extraction',python,['scripts/extract-additional.py',...refresh])
await recorder.runStep('rated-osm-extraction',python,['scripts/extract-rated-osm.py'])
await recorder.runStep('wikivoyage-extraction',python,['scripts/extract-wikivoyage.py',...refresh])
await recorder.runStep('additional-assignment',python,['scripts/assign-additional.py'])
await importCoverage()
