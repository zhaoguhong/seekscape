import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { copyFile, glob, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { finished } from 'node:stream/promises'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const digest = value => createHash('sha256').update(value).digest('hex')
const localPath = path => path instanceof URL ? fileURLToPath(path) : path

// Immutable event files avoid concurrent Python/Node writers overwriting a log.
export function createRecorder(root = ROOT) {
  const absolute = path => resolve(root, localPath(path))
  const relativePath = path => relative(root, absolute(path)).replaceAll('\\', '/')
  const sidecar = (kind, path) => absolute(`.cache/provenance/${kind}/${digest(relativePath(path))}.json`)
  async function json(path) { try { return JSON.parse(await readFile(absolute(path), 'utf8')) } catch (error) { if (error.code === 'ENOENT') return null; throw error } }
  async function atomic(path, bytes) {
    path = absolute(path)
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${randomUUID()}.tmp`
    await writeFile(temporary, bytes)
    await rename(temporary, path)
  }
  async function artifact(path) {
    path = absolute(path)
    let info
    try { info = await stat(path, { bigint: true }) } catch (error) { if (error.code === 'ENOENT') return { path: relativePath(path), missing: true }; throw error }
    if (!info.isFile()) return { path: relativePath(path), directory: true }
    const identity = { bytes: Number(info.size), mtimeNs: String(info.mtimeNs), ctimeNs: String(info.ctimeNs) }
    const fingerprint = sidecar('fingerprints', path)
    let cached = await json(fingerprint)
    if (!cached || Object.keys(identity).some(key => cached[key] !== identity[key])) {
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(path)) hash.update(chunk)
      cached = { ...identity, sha256: hash.digest('hex') }
      await atomic(fingerprint, JSON.stringify(cached))
    }
    return { path: relativePath(path), ...identity, sha256: cached.sha256, modifiedAt: new Date(Number(info.mtimeMs)).toISOString() }
  }
  async function snapshot(path) {
    const file = await artifact(path)
    if (file.missing) return file
    const storedPath = `.cache/provenance/snapshots/${file.sha256}/${absolute(path).split('/').at(-1)}`
    await mkdir(dirname(absolute(storedPath)), { recursive: true })
    try { await stat(absolute(storedPath)) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      // Reflink where supported; an independent copy elsewhere. Hard links
      // would let an importer writing in place corrupt a historical version.
      await copyFile(absolute(path), absolute(storedPath), constants.COPYFILE_FICLONE)
    }
    return { ...file, storedPath }
  }
  async function event(entry) {
    const recordedAt = new Date().toISOString()
    const id = `${recordedAt.replaceAll(':', '-')}-${randomUUID()}`
    const source = entry.sourceId ? (await json('data-records/sources.json'))?.sources.find(source => source.id === entry.sourceId) : null
    const sourceContext = source ? { source: { id: source.id, name: source.name, url: source.url, license: source.license, configuredVersion: source.version ?? null } } : {}
    const value = { schemaVersion: 1, id, recordedAt, ...sourceContext, ...entry }
    await atomic(`data-records/history/${id}.json`, JSON.stringify(value, null, 2))
    return value
  }
  async function reuse(path, context = {}) {
    const file = await artifact(path)
    const metadata = await json(sidecar('cache', path))
    return event({ type: 'acquisition', mode: 'cache-reuse', status: 'success', ...context, downloadedAt: metadata?.downloadedAt ?? null, downloadTimeEvidence: metadata?.downloadTimeEvidence ?? (metadata?.downloadedAt ? 'recorded-network-response' : 'unrecorded-legacy-cache'), artifact: file })
  }
  async function completedDownload(path, { url, sourceId, startedAt, sourceVersion = null, httpStatus = 200, responseHeaders = {} }) {
    const request = { method: 'GET', url }
    const downloadedAt = new Date().toISOString()
    const file = await snapshot(path)
    const entry = await event({ type: 'acquisition', mode: 'network', status: 'success', sourceId, sourceVersion, request, startedAt, finishedAt: downloadedAt, downloadedAt, downloadTimeEvidence: 'recorded-network-response', httpStatus, responseHeaders, artifact: file })
    await atomic(sidecar('cache', path), JSON.stringify({ requestKey: digest(JSON.stringify(request)), requestUrl: url, sourceId, sourceVersion, downloadedAt, httpStatus, artifact: file, eventId: entry.id }, null, 2))
    return entry
  }
  async function validFileCache(path, url, minimumBytes = 1) {
    const file = await artifact(path)
    if (file.missing || file.bytes < minimumBytes) return false
    const metadata = await json(sidecar('cache', path))
    return !metadata || metadata.requestKey === digest(JSON.stringify({ method: 'GET', url })) && metadata.artifact.sha256 === file.sha256
  }
  async function acquire({ path, url, sourceId, refresh = false, timeout = 45_000, headers = {}, validate = () => {}, allowHttpErrors = false, sourceVersion = null, fetcher = fetch, minimumBytes = 1 }) {
    path = absolute(path)
    const request = { method: 'GET', url }
    const metadataPath = sidecar('cache', path)
    const requestKey = digest(JSON.stringify(request))
    if (!refresh) {
      try {
        const bytes = await readFile(path)
        if (bytes.length < minimumBytes) throw new Error('Incomplete cache file')
        const metadata = await json(metadataPath)
        const file = await artifact(path)
        if (metadata && (metadata.requestKey !== requestKey || metadata.artifact.sha256 !== file.sha256)) throw new Error('Cache request or checksum changed')
        validate(bytes)
        await reuse(path, { sourceId, sourceVersion, request })
        return { bytes, status: metadata?.httpStatus ?? 200, cacheHit: true, downloadedAt: metadata?.downloadedAt ?? null }
      } catch (error) {
        if (error.code !== 'ENOENT') await event({ type: 'cache-validation', status: 'invalid', sourceId, request, cachePath: relativePath(path), reason: error.message })
      }
    }
    // Preserve the old bytes before replacing a cache, including legacy files.
    const previous = await snapshot(path)
    const startedAt = new Date().toISOString()
    let response
    try {
      response = await fetcher(url, { headers, signal: AbortSignal.timeout(timeout) })
      if (!response.ok && !allowHttpErrors) throw new Error(`HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length < minimumBytes) throw new Error('Incomplete response')
      validate(bytes)
      await atomic(path, bytes)
      const downloadedAt = new Date().toISOString()
      const file = await snapshot(path)
      const entry = await event({ type: 'acquisition', mode: 'network', status: response.ok ? 'success' : 'http-error', sourceId, sourceVersion, request, startedAt, downloadedAt, finishedAt: downloadedAt, downloadTimeEvidence: 'recorded-network-response', httpStatus: response.status, responseHeaders: { etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified'), contentLength: response.headers.get('content-length') }, artifact: file, ...(previous.missing ? {} : { previousArtifact: previous }) })
      await atomic(metadataPath, JSON.stringify({ requestKey, requestUrl: url, sourceId, sourceVersion, downloadedAt, httpStatus: response.status, artifact: file, eventId: entry.id }, null, 2))
      return { bytes, status: response.status, cacheHit: false, downloadedAt }
    } catch (error) {
      await event({ type: 'acquisition', mode: 'network', status: 'failed', sourceId, sourceVersion, request, startedAt, finishedAt: new Date().toISOString(), httpStatus: response?.status ?? null, cachePath: relativePath(path), error: error.message })
      throw error
    }
  }
  async function files(patterns = []) {
    const paths = new Set()
    for (const pattern of patterns) for await (const path of glob(pattern, { cwd: root })) paths.add(path)
    return (await Promise.all([...paths].sort().map(artifact))).filter(file => !file.directory)
  }
  async function runStep(id, command, args = []) {
    const definitions = await json('data-records/pipeline.json')
    const step = definitions.steps.find(step => step.id === id)
    if (!step) throw new Error(`Unknown provenance step: ${id}`)
    const runId = randomUUID()
    const startedAt = new Date().toISOString()
    const inputs = await files(step.inputs)
    const code = await Promise.all((await files(step.code)).map(file => snapshot(file.path)))
    const logPath = `data-records/logs/${startedAt.replaceAll(':', '-')}-${id}-${runId}.log`
    await mkdir(dirname(absolute(logPath)), { recursive: true })
    await event({ type: 'processing-start', runId, stepId: id, startedAt, command: [command, ...args], inputs, code, rules: step.rules, logPath })
    const log = createWriteStream(absolute(logPath))
    let failure = null
    try {
      await new Promise((resolvePromise, reject) => {
        const child = spawn(command, args, { cwd: root, env: process.env, stdio: ['inherit', 'pipe', 'pipe'] })
        for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) stream.on('data', bytes => { log.write(bytes); target.write(bytes) })
        child.on('error', reject)
        child.on('close', (code, signal) => code === 0 ? resolvePromise() : reject(new Error(`Step ${id} exited ${code ?? signal}`)))
      })
    } catch (error) { failure = error }
    log.end()
    await finished(log)
    const outputs = await files(step.outputs)
    // Keep small audit/quarantine outputs by content, even after the next import.
    const reports = await files(step.reports)
    const reportVersions = await Promise.all(reports.map(file => snapshot(file.path)))
    await event({ type: 'processing-end', runId, stepId: id, startedAt, finishedAt: new Date().toISOString(), status: failure ? 'failed' : 'success', outputs, reports: reportVersions, log: await artifact(logPath), ...(failure ? { error: failure.message } : {}) })
    if (failure) throw failure
  }
  return { absolute, relativePath, json, atomic, artifact, snapshot, event, reuse, acquire, completedDownload, validFileCache, files, runStep }
}

export const recorder = createRecorder()
