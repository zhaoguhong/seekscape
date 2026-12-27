import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { withWorldCounts } from '../src/lib/catalog-assembly.ts'
import { recorder } from './lib/provenance.mjs'

const hash = text => createHash('sha256').update(text).digest('hex')
const read = (name) => recorder.json(name)

export async function writeInventory() {
  const generatedAt = new Date().toISOString()
  const configuration = await read('data-records/sources.json')
  const pipeline = await read('data-records/pipeline.json')
  const metadata = withWorldCounts(await read('public/data/metadata.json'), (await read('public/data/world-places.json') ?? []).length)
  const audits = { osm: await read('public/data/data-audit.json'), expansion: await read('public/data/expansion-audit.json') }
  const downloads = await read('.cache/osm/downloads.json') ?? []
  const extraction = await read('.cache/additional/extraction.json')
  const oldResearch = await read('.cache/data-research-2026-10-04/sources.json')
  const overtureUrls = await read('.cache/additional/overture-urls.json') ?? []
  const events = []
  for (const file of await recorder.files(['data-records/history/*.json'])) events.push(await read(file.path))
  events.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
  const latestDownload = new Map(events.filter(e => e.type === 'acquisition' && ['network', 'network-range-query'].includes(e.mode) && e.status !== 'failed').map(e => [e.artifact.path, e]))
  const sourceFiles = new Map()
  const stepFiles = new Map(), usedBySteps = new Map()
  for (const step of pipeline.steps) {
    for (const [patterns, index] of [[step.outputs, stepFiles], [step.inputs, usedBySteps]]) {
      for (const file of await recorder.files(patterns)) {
        if (!index.has(file.path)) index.set(file.path, [])
        index.get(file.path).push(step.id)
      }
    }
  }
  for (const source of configuration.sources) {
    for (const file of await recorder.files([...source.rawPatterns, ...source.publishedPatterns])) {
      if (!sourceFiles.has(file.path)) sourceFiles.set(file.path, [])
      sourceFiles.get(file.path).push(source)
    }
  }
  const knownPublisherUrls = new Map()
  const base = await read('public/data/scenic-areas.json')
  for (const url of ['https://loreroutes.com/sitemap-index.xml', ...base.flatMap(p => [p.profile_url, p.guide_url])].filter(Boolean)) knownPublisherUrls.set(hash(url).slice(0, 16), url)
  for (const file of await recorder.files(['.cache/data/publisher-*.txt'])) {
    const text = await readFile(recorder.absolute(file.path), 'utf8')
    for (const match of text.matchAll(/<loc>(https:\/\/loreroutes\.com\/[^<]+)<\/loc>/g)) knownPublisherUrls.set(hash(match[1]).slice(0, 16), match[1])
  }
  const files = await recorder.files(['.cache/data/*', '.cache/osm/*', '.cache/additional/*', '.cache/data-research-*/*', '.cache/qa/*', 'scripts/data/*', 'public/data/**/*', 'data-snapshot/*.zst', 'data-snapshot/manifest.json', 'data-snapshot/static/*.{txt,json}'])
  const rows = []
  for (const file of files) {
    // Temporary downloads and extraction attempts are listed without admission.
    const name = file.path.split('/').at(-1)
    const snapshot = file.path.startsWith('data-snapshot/')
    const publishedInput = snapshot && name.endsWith('.zst')
      ? 'public/data/' + (name === 'osm-places.json.zst' ? 'osm-places.json.gz' : name.slice(0, -4))
      : null
    const staticCopy = file.path.startsWith('data-snapshot/static/')
    let sources = sourceFiles.get(staticCopy ? 'public/data/' + name : publishedInput ?? file.path) ?? []
    if (!sources.length && !snapshot && !file.path.startsWith('public/')) {
      const inferredIds = /^(geonames-|admin1Codes)/.test(name) ? ['geonames']
        : name === 'download-envelopes.json' ? ['openstreetmap','geoboundaries','wikidata']
        : name === 'extraction.json' && file.path.startsWith('.cache/additional/') ? ['geonames','overture']
        : /^overture-/.test(name) ? ['overture']
        : /^shijiazhuang-a-list/.test(name) ? ['official-a-shijiazhuang']
        : /^tibet-a-list/.test(name) ? ['official-a-tibet']
        : name === 'location-evidence.json' ? ['openstreetmap', 'wikivoyage']
        : name === 'coast-search-review.json' ? ['openstreetmap', 'geonames']
        : /^coordinate-followup(-audit)?\.json$/.test(name) ? ['openstreetmap', 'wikivoyage', 'taiwan-tourism', 'overture', 'nps-xizaikou', 'ligang-name']
        : name === 'location-review.json' ? ['openstreetmap', 'wikivoyage', 'overture', 'municipal-followup-references', 'review-wanfo', 'review-wuling', ...configuration.sources.filter(s => s.marker && s.id.startsWith('review-')).map(s => s.id)]
        : /^verified-trail-members/.test(name) ? ['openstreetmap']
        : /^selected-place-profiles/.test(name) ? ['wikidata']
        : /^coverage-matches/.test(name) ? ['wikidata','wikivoyage','taiwan-tourism','hk-afcd-trails','wikipedia','suzhou-place-facts','national-heritage-2019']
        : /^(?:suzhou-intro|suzhou-place-notes)/.test(name) ? ['suzhou-place-facts']
        : /^article-intro/.test(name) ? ['wikipedia']
        : /^national-heritage-intro/.test(name) ? ['national-heritage-2019']
        : /^(wikivoyage-|city-guide-|reviewed-city-places)/.test(name) ? ['wikivoyage']
        : /^fujian-/.test(name) ? ['official-a-fujian']
        : /^(zhejiang|liaoning|shandong)-a-scenic-areas/.test(name) ? [`official-a-${name.split('-')[0]}`]
        : name === 'liaoning.html' ? ['official-a-liaoning']
        : /^official-ratings\.json$|^rated-scenic-candidates/.test(name) ? configuration.sources.filter(s => s.id.startsWith('official-a-') && !['official-a-tibet','official-a-shijiazhuang'].includes(s.id)).map(s => s.id)
        : /rated-osm|-(?:rated|rated-signature)/.test(name) ? ['openstreetmap']
        : /^(assigned-additional|assignment-audit)/.test(name) && file.path.startsWith('.cache/additional/') ? ['geonames','overture']
        : /^(additional-rejected|rating-ambiguities|import-)/.test(name) && file.path.startsWith('.cache/additional/') ? ['geonames','overture','wikivoyage','openstreetmap']
        : /^admin-parents|^province-identities/.test(name) ? ['wikidata']
        : name === 'verified-place-links.json' ? ['wikipedia','openstreetmap']
        : file.path.startsWith('.cache/osm/') && name !== 'regions.json' ? ['openstreetmap'] : []
      sources = configuration.sources.filter(s => inferredIds.includes(s.id))
    }
    let role = file.path.startsWith('public/data/') ? /audit|metadata|SOURCES|LICENSE|deduplication/.test(name) ? 'published-report-or-license' : 'published-data'
      : file.path.startsWith('.cache/qa/') ? 'verification-artifact'
      : file.path.startsWith('scripts/data/') ? 'curated-rules-or-catalog'
      : file.path.includes('/data-research-') ? /\.xlsx$|^CN\.zip$/.test(name) ? 'original-download' : 'research-or-inspection'
      : file.path.startsWith('.cache/data/') ? name.startsWith('publisher-page-') ? 'extracted-link-cache' : 'source-response'
      : sources.length && /\.zip$|\.xlsx$|^(china|taiwan|zhejiang)\.osm\.pbf$/.test(name) ? 'original-download'
      : /^overture-(part-|address-review-)/.test(name) ? 'selected-remote-query-result'
      : /^overture-listing-review-/.test(name) ? 'source-response'
      : name === 'hk-afcd-trails-query.json' ? 'selected-remote-query-result'
      : /^hk-afcd-trails-(service|layer)\.json$/.test(name) ? 'source-response'
      : ['tibet-a-list.html','shijiazhuang-a-list.html'].includes(name) ? 'original-download'
      : /^(wikivoyage-(zh|en)-(zhejiang|(?:cities|points)-[a-f0-9]+)|geoboundaries-.*|admin-response-.*|wiki-links-response-.*)\.json$/.test(name) ? 'source-response'
      : 'derived-or-audit-cache'
    if (snapshot) role = 'source-distribution-snapshot'
    if (/\.partial$|\.part$|\.tmp/.test(name)) role = 'incomplete-file'
    if (/wikivoyage-(en|zh)-sample/.test(name)) role = 'research-sample'
    let requestUrl = null, requestEvidence = null
    const acquisition = latestDownload.get(file.path)
    const cacheMetadata = await read(`.cache/provenance/cache/${hash(file.path)}.json`)
    if (acquisition?.artifact.sha256 === file.sha256) { requestUrl = acquisition.request.url; requestEvidence = 'recorded-acquisition' }
    else if (cacheMetadata?.artifact.sha256 === file.sha256) { requestUrl = cacheMetadata.requestUrl ?? null; requestEvidence = 'cache-metadata' }
    const legacyOsm = downloads.find(d => file.path === `.cache/osm/${d.id}.osm.pbf` && d.bytes === file.bytes)
    if (legacyOsm) { requestUrl = legacyOsm.url; requestEvidence = 'legacy-download-manifest' }
    if (!requestUrl && /^overture-part-/.test(name)) { requestUrl = overtureUrls[Number(name.match(/-(\d+)\.json$/)?.[1])] ?? null; requestEvidence = requestUrl ? 'cached-object-list-and-part-index' : null }
    if (!requestUrl && /^publisher-(?:page-|html-)?[a-f0-9]{16}\./.test(name)) { requestUrl = knownPublisherUrls.get(name.match(/[a-f0-9]{16}/)[0]) ?? null; requestEvidence = requestUrl ? 'URL-hash-and-known-publisher-links' : null }
    if (!requestUrl && /(?:^|-)(CN|TW|HK|MO)\.zip$/.test(name) && sources.some(s => s.id === 'geonames')) { requestUrl = `https://download.geonames.org/export/dump/${name.slice(-6)}`; requestEvidence = 'fixed-download-name-and-import-script' }
    if (!requestUrl && sources.length === 1 && sources[0].downloadUrls.length === 1 && ['original-download', 'source-response'].includes(role)) { requestUrl = sources[0].downloadUrls[0]; requestEvidence = 'source-configuration-and-file-identity' }
    if (/taiwan-official\.zip$/.test(name)) { requestUrl = configuration.sources.find(s => s.id === 'taiwan-tourism').downloadUrls[0]; requestEvidence ??= 'fixed-download-name-and-import-script' }
    if (name === 'admin1CodesASCII.txt') { requestUrl = 'https://download.geonames.org/export/dump/admin1CodesASCII.txt'; requestEvidence = 'provider-file-name' }
    if (name === 'region-boundaries.json') { requestUrl = (await read(file.path)).metadata.gjDownloadURL; requestEvidence = 'embedded-source-metadata'; role = 'combined-api-and-geometry-cache' }
    if (name === 'zhejiang-nature-2026.html') { requestUrl = sources[0].downloadUrls[0]; requestEvidence = 'original-research-catalog'; role = 'research-only-source-page' }
    let downloadedAt = acquisition?.artifact.sha256 === file.sha256 ? acquisition.downloadedAt : cacheMetadata?.artifact.sha256 === file.sha256 ? cacheMetadata.downloadedAt : null
    let downloadTimeEvidence = downloadedAt ? acquisition?.downloadTimeEvidence ?? cacheMetadata.downloadTimeEvidence ?? 'recorded-network-response' : 'not-recorded'
    if (!downloadedAt && legacyOsm && file.modifiedAt <= legacyOsm.retrievedAt) { downloadedAt = legacyOsm.retrievedAt; downloadTimeEvidence = 'legacy-download-manifest-and-size/mtime-check' }
    const sourceVersion = acquisition?.sourceVersion ?? cacheMetadata?.sourceVersion ?? sources.map(source => source.version?.startsWith('metadata.') ? metadata[source.version.slice(9)] : source.version).filter(Boolean)
    const importedSource = sources.filter(source => metadata.sources.some(s => s.id === source.id)).map(source => source.id)
    const row = { ...file, role, sourceIds: sources.map(source => source.id), sourceUrls: sources.map(source => source.url), requestUrl, requestEvidence, downloadedAt, downloadTimeEvidence, lastLocalWriteAt: file.modifiedAt, sourceVersion, cleaningSteps: stepFiles.get(file.path) ?? [], usedByCleaningSteps: usedBySteps.get(file.path) ?? [], historyEventIds: events.filter(e => e.artifact?.path === file.path).map(e => e.id) }
    if (publishedInput) row.derivedFrom = publishedInput
    if (name.startsWith('overture-address-review-') && acquisition?.request?.method === 'PARQUET-RANGE-QUERY') {
      row.query = acquisition.request
    }
    if (name === 'hk-afcd-trails-query.json' && requestUrl) {
      const query = new URL(requestUrl)
      row.query = { serviceUrl: query.origin + query.pathname, parameters: Object.fromEntries(query.searchParams), signature: hash(requestUrl) }
    }
    const earlierObservation = oldResearch?.downloadedOfficialLists.find(entry => entry.sha256 === file.sha256)
    if (earlierObservation) row.historicalObservation = { availableBy: oldResearch.researchedAt, evidenceFile: '.cache/data-research-2026-10-04/sources.json', checksumMatches: true, note: 'This file was already present by the recorded research time; this is an upper bound, not an exact download timestamp.' }
    if (file.path === '.cache/osm/regions.json') { row.role = 'local-project-configuration'; row.derivedFrom = 'src/lib/regions.ts' }
    // Preserve the baseline responses and audit evidence without touching public/.
    if (['original-download','source-response','selected-remote-query-result','combined-api-and-geometry-cache','extracted-link-cache','curated-rules-or-catalog','research-only-source-page'].includes(role) || /audit\.json$|deduplication\.json$|ratings-catalog\.json$|rejected.*\.json$|ambiguities\.json$|inspection\.json$/.test(name)) row.storedPath = (await recorder.snapshot(file.path)).storedPath
    // Seed exact legacy OSM times for subsequent cache hits; no invented fetch.
    if (!cacheMetadata && legacyOsm && downloadedAt) {
      await recorder.atomic(`.cache/provenance/cache/${hash(file.path)}.json`, JSON.stringify({ requestKey: hash(JSON.stringify({ method: 'GET', url: requestUrl })), requestUrl, sourceId: 'openstreetmap', downloadedAt, downloadTimeEvidence, httpStatus: null, artifact: row, migratedFrom: '.cache/osm/downloads.json' }, null, 2))
    }
    if (role.startsWith('research')) row.importStatus = 'research-artifact-not-map-data'
    else if (role === 'original-download') row.importStatus = importedSource.length ? 'source-used-in-current-import; see published counts, not all raw rows admitted' : 'not-established'
    rows.push(row)
  }
  const processing = {
    timestampNote: 'metadata.retrievedAt and old extraction.retrievedAt describe processing/publication time, not a fetch time for every source.',
    latestPublicationProcessedAt: metadata.retrievedAt,
    latestAdditionalExtractionProcessedAt: extraction?.processedAt ?? extraction?.retrievedAt ?? null,
    originalResearchRecordedAt: oldResearch?.researchedAt ?? null,
    originalResearchFile: '.cache/data-research-2026-10-04/sources.json',
    originalResearchNote: 'Its statuses describe that earlier research moment. Current import status comes from metadata/audits; the historical document is retained unchanged.',
    osm: { source: 'public/data/data-audit.json', rawUniquePlaces: audits.osm.rawUniquePlaces, assignedPlaces: audits.osm.assignedPlaces, rejectedCount: audits.osm.rejectedCount, duplicateCount: audits.osm.duplicateCount, importedPlaces: audits.osm.importedOsmPlaces, rejectionReasons: audits.osm.rejectionReasons, duplicateReasons: audits.osm.duplicateReasons, reviewedAt: audits.osm.reviewedAt },
    expansion: { source: 'public/data/expansion-audit.json', addedBySource: audits.expansion.addedBySource, rejectedCount: audits.expansion.rejectedCount, rejectionReasons: audits.expansion.rejectionReasons, duplicateCount: audits.expansion.duplicateCount, officialRecords: audits.expansion.officialRecords, matchedRatings: audits.expansion.matchedRatings, unresolvedRatings: audits.expansion.unresolvedRatings, ratingPatches: audits.expansion.ratingPatches, reviewedAt: audits.expansion.reviewedAt },
    historicalLimitations: ['部分旧抓取时间及完整 API 请求参数当时没有记录；文件修改时间单独保留，不能改称抓取时间。', '已经被覆盖的旧版本与未留存的失败请求，无法仅凭现存缓存复原。', pipeline.steps.find(s => s.id === 'official-catalog-history').limitation],
  }
  const roleCounts = Object.fromEntries([...new Set(rows.map(r => r.role))].sort().map(role => [role, rows.filter(r => r.role === role).length]))
  const sources = configuration.sources.map(source => ({ ...source, ...metadata.sources.find(s => s.id === source.id), version: source.version?.startsWith('metadata.') ? metadata[source.version.slice(9)] : source.version ?? null, files: rows.filter(r => r.sourceIds.includes(source.id)).map(r => r.path) }))
  const value = { schemaVersion: 1, generatedAt, projectRoot: '.', timezone: 'Asia/Shanghai', timeFormat: 'UTC ISO 8601; local filesystem timestamps are observations only', currentTotalPlaces: metadata.totalCount, publishedSources: metadata.sources, sources, processing, roleCounts, fileCount: rows.length, bytesNote: 'Logical file sizes; duplicates/versions are separate paths, not browser RAM or measured physical disk use.', files: rows, history: { directory: 'data-records/history/', eventCount: events.length, acquisitionCount: events.filter(e => e.type === 'acquisition').length, networkAttempts: events.filter(e => e.type === 'acquisition' && ['network','network-range-query'].includes(e.mode)).length, reuseCount: events.filter(e => e.mode === 'cache-reuse').length, processingRuns: events.filter(e => e.type === 'processing-start').length } }
  await recorder.atomic('data-records/inventory.json', JSON.stringify(value, null, 2))
  const exact = rows.filter(r => r.downloadedAt).length
  const sourceRows = sources.map(source => {
    const raw = rows.filter(r => r.sourceIds.includes(source.id) && !r.path.startsWith('public/') && r.role !== 'source-distribution-snapshot')
    const dates = [...new Set(raw.map(r => r.downloadedAt).filter(Boolean))]
    return `| ${source.name} | ${source.version ?? source.snapshot ?? '各条记录/来源快照'} | ${raw.length} | ${dates.length ? dates.length === 1 ? dates[0] : [dates.toSorted()[0], dates.toSorted().at(-1)].join(' 至 ') + '（' + dates.length + ' 个时间）' : '旧抓取时间未完整记录；见文件修改时间与证据'} | ${source.cleaningSteps.join('、')} |`
  }).join('\n')
  const document = [
    '# 本地数据台账', '',
    `生成于 ${generatedAt}；当前网站 ${metadata.totalCount.toLocaleString('en-US')} 个地点。此命令只读本地数据并写台账，不请求外部数据。`, '',
    `- [完整逐文件记录](./inventory.json)：${rows.length} 个文件，包含相对路径、来源/下载地址、快照、字节数、SHA-256、清洗步骤和历史事件。`,
    '- [来源配置](./sources.json)、[清洗规则与输入输出](./pipeline.json)。',
    '- 追加的抓取与处理历史 `history/` 和每次处理的完整日志 `logs/` 仅在本机保留，不随 Git 分发；原始响应/审核表版本保存在 `.cache/provenance/snapshots/<SHA-256>/`。',
    '- 完整去重、排除、评级状态表的具体路径与哈希在台账中，审核摘要在 inventory.processing。', '',
    '## 时间的含义', '',
    `当前 ${exact} 个文件具有已留存的实际抓取时间证据；其余不编造时间。`,
    '`downloadedAt: null` 表示历史抓取时未记录。`lastLocalWriteAt` 只是文件修改时间，可能来自下载、复制或清洗。`metadata.retrievedAt` 与旧 extraction.retrievedAt 是处理/发布时间，不能表示全部来源刚刚重新抓取。来源的 snapshot/version 又是独立的名单截止日期或发布版本。所有机器时间使用 UTC；北京时间加 8 小时。', '',
    '## 来源与清洗', '',
    '| 来源 | 版本/截止日期 | 本地来源及缓存文件 | 已留存抓取时间（UTC） | 清洗步骤 ID |',
    '| --- | --- | ---: | --- | --- |', sourceRows, '',
    '原文件在 `.cache/data/`、`.cache/osm/`、`.cache/additional/` 与 `.cache/data-research-2026-10-04/`；网站产物在 `public/data/`。Overture 缓存是按类别/范围筛选后的远程查询结果，并非全球原始 Parquet 全量文件。研究页面/样本、未导入候选、QA 产物已分别标记，原始政府附件仅本地保留。', '',
    '## 后续复用与更新', '',
    '`npm run data:records` 重新盘点本地缓存；不会联网抓取。正常 `data:base/extra/links/osm/expand/sync` 优先复用匹配的缓存，取消旧的 24 小时自动失效。每次获取或复用均追加历史，不覆盖原抓取时间。数据处理同时记录开始/结束、命令、脚本与输入输出哈希、规则、成功/失败、日志与审核表版本。', '',
    '显式更新某类数据可运行 `npm run data:expand -- --refresh` 等；全部更新使用 `npm run data:sync -- --refresh`。发布版本号及官方名录更新仍需明确改配置/事实名录；刷新不会自动把历史名单变成今日名单。首次缺失缓存、请求参数变化或完整性检查失败时需要获取新数据。部分旧 API 缓存没有原请求参数，不能保证安全复用时会建立新的参数匹配缓存。', '',
    '原始缓存和版本保存在本机，未随网页发布。备份项目时应同时保留 `data-records/`、`.cache/data/`、`.cache/osm/`、`.cache/additional/`、`.cache/data-research-*/` 和 `.cache/provenance/`；这些原始缓存依旧被 .gitignore 忽略。', '',
    '## 历史记录的边界', '',
    ...processing.historicalLimitations.map(note => `- ${note}`), '',
    '本次补录只根据现存文件、OSM 下载清单、原研究记录和审核报告重建证据；未把补录时间伪装成旧数据的下载时间。当前历史目录从本次补齐起连续记录。', '',
  ].join('\n')
  await recorder.atomic('data-records/README.md', document)
  console.log(`Local provenance index: ${rows.length} files / ${sources.length} sources; ${exact} retained fetch timestamps; no network requests.`)
  return value
}

if (process.argv[1] && fileURLToPath(import.meta.url) === recorder.absolute(process.argv[1])) await writeInventory()
