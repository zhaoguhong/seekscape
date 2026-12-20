import { access, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { REGIONS } from '../src/lib/regions.ts'
import { recorder } from './lib/provenance.mjs'
import { spawn } from 'node:child_process'

const root = fileURLToPath(new URL('../', import.meta.url))
const python = fileURLToPath(new URL('../.cache/import-env/bin/python', import.meta.url))
async function run(command, args) {
  await new Promise((resolve, reject) => {
    const process = spawn(command, args, { cwd: root, stdio: 'inherit' })
    process.on('error', reject)
    process.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)))
  })
}
try { await access(python) } catch {
  await run('python3', ['-m', 'venv', '.cache/import-env'])
  await run(python, ['-m', 'pip', 'install', '-r', 'scripts/requirements-import.txt'])
}
await recorder.runStep('osm-download', process.execPath, ['--use-env-proxy', 'scripts/download-osm.mjs', ...process.argv.slice(2)])
await writeFile(new URL('../.cache/osm/regions.json', import.meta.url), JSON.stringify(REGIONS))
try { await access(new URL('../.cache/osm/region-boundaries.json', import.meta.url)) } catch {
  const metadataFile = await recorder.acquire({ sourceId: 'geoboundaries', path: '.cache/osm/geoboundaries-api.json', url: 'https://www.geoboundaries.org/api/current/gbOpen/CHN/ADM1/', validate: bytes => JSON.parse(bytes) })
  const metadata = JSON.parse(metadataFile.bytes)
  const geometryFile = await recorder.acquire({ sourceId: 'geoboundaries', path: '.cache/osm/geoboundaries-geometry.json', url: metadata.gjDownloadURL, sourceVersion: metadata.boundaryID, timeout: 60000, validate: bytes => JSON.parse(bytes) })
  await recorder.atomic('.cache/osm/region-boundaries.json', JSON.stringify({ metadata, ...JSON.parse(geometryFile.bytes) }))
}
await recorder.runStep('osm-extraction', python, ['scripts/extract-osm.py', 'zhejiang', 'china', 'taiwan'])
await recorder.runStep('osm-pavilions', python, ['scripts/extract-pavilions.py'])
await recorder.runStep('admin-parents', process.execPath, ['--use-env-proxy', 'scripts/verify-admin-parents.mjs', ...process.argv.slice(2)])
await recorder.runStep('osm-assignment', python, ['scripts/assign-osm.py'])
await recorder.runStep('zhejiang-links', process.execPath, ['--use-env-proxy', 'scripts/verify-zhejiang-links.mjs', ...process.argv.slice(2)])
await recorder.runStep('osm-import', process.execPath, ['scripts/import-osm.mjs'])
await recorder.runStep('osm-subarea-evidence', python, ['scripts/osm_subareas.py'])
await recorder.runStep('osm-subarea-apply', process.execPath, ['scripts/apply-osm-subareas.mjs'])
