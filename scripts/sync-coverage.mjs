import { recorder } from './lib/provenance.mjs'

const python = '.cache/import-env/bin/python'
const refresh = process.argv.includes('--refresh') ? ['--refresh'] : []
export async function importCoverage() {
  await recorder.runStep('trail-member-review',python,['scripts/verify-trail-members.py'])
  await recorder.runStep('hk-trails-extraction',process.execPath,['--use-env-proxy','scripts/extract-hk-trails.mjs',...refresh])
  await recorder.runStep('city-guide-extraction',python,['scripts/extract-city-guides.py',...refresh])
  await recorder.runStep('shijiazhuang-ratings-extraction',python,['scripts/extract-shijiazhuang-ratings.py',...refresh])
  await recorder.runStep('tibet-ratings-extraction',python,['scripts/extract-tibet-ratings.py',...refresh])
  await recorder.runStep('place-profile-extraction',process.execPath,['--use-env-proxy','scripts/extract-place-profiles.mjs',...refresh])
  await recorder.runStep('ordinary-profiles',python,['scripts/extract-suzhou-profiles.py',...refresh])
  await recorder.runStep('article-profiles',python,['scripts/extract-article-profiles.py',...refresh])
  await recorder.runStep('heritage-2013-extraction',python,['scripts/extract-heritage-register.py',...refresh])
  await recorder.runStep('national-heritage-profiles',python,['scripts/extract-national-heritage-profiles.py',...refresh])
  await recorder.runStep('additional-import',process.execPath,['--use-env-proxy','scripts/import-additional.mjs'])
}
if (import.meta.main) await importCoverage()
