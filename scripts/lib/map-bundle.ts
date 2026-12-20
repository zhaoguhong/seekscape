import { fileURLToPath } from 'node:url'
import { build, normalizePath, type Plugin } from 'vite'

// Compile the renderer and worker together so a dependency shared by both is
// shipped once. The package's prebuilt ESM files are already monolithic.
const prefix = '\0seekscape:maplibre-'
const renderer = prefix + 'renderer'
const worker = prefix + 'gl-worker'
const workerImport = 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
const packageRoot = new URL('./src/', import.meta.resolve('maplibre-gl/package.json'))
const entry = (path: string) => normalizePath(fileURLToPath(new URL(path, packageRoot)))

// Each factory is a closed function containing only the installed library.
// WebKit's temporary cache can fetch the same URL separately as a script
// and a Worker. Pass the compiled factories to the worker without a fetch.
function run(factories: Record<string, (exports: object, require: (id: string) => object) => void>, entry: string) {
  const cache: Record<string, object> = {}
  function load(id: string): object {
    if (!cache[id]) {
      cache[id] = {}
      factories[id](cache[id], load)
    }
    return cache[id]
  }
  return load(entry)
}

async function mapModules() {
  const entryId = '\0seekscape-renderer'
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'warn',
    // MapLibre's typed array subclasses declare views populated by the base constructor.
    oxc: { typescript: { removeClassFieldsWithoutInitializer: true }, assumptions: { setPublicClassFields: true } },
    plugins: [{
      name: 'maplibre-entry',
      resolveId(id) { if (id === entryId) return id },
      load(id) {
        if (id === entryId) return 'export {Map, Marker, LngLatBounds, setWorkerUrl} from ' + JSON.stringify(entry('index.ts'))
      },
    }],
    build: {
      write: false, minify: true,
      rolldownOptions: {
        input: { renderer: entryId, worker: entry('source/worker.ts') },
        preserveEntrySignatures: 'allow-extension',
        // The application sets an explicit worker URL before creating any map.
        transform: { define: { 'import.meta.url': 'location.href' } },
        output: {
          format: 'cjs', exports: 'named', entryFileNames: '[name].js', chunkFileNames: '[name].js',
          codeSplitting: { groups: [
            { name: 'style', test: /@maplibre[/\\]maplibre-gl-style-spec/, includeDependenciesRecursively: false },
            { name: 'shaders', test: /[/\\]shaders[/\\]glsl[/\\]/, includeDependenciesRecursively: false },
          ] },
        },
      },
    },
  })
  if (!('output' in result)) throw Error('Unexpected MapLibre build output')
  const modules = new Map<string, string>()
  const chunks = new Map(result.output.map(item => [item.fileName, item]))
  function bundle(name: string) {
    const seen = new Set<string>()
    const imports: string[] = []
    const factories: string[] = []
    function add(file: string) {
      if (seen.has(file)) return
      seen.add(file)
      const chunk = chunks.get(file)
      if (chunk?.type !== 'chunk' || chunk.dynamicImports.length) throw Error('Unexpected MapLibre import: ' + file)
      const id = prefix + 'factory-' + file
      modules.set(id, 'export default function(exports,require){\n' + chunk.code + '\n}')
      const key = 'f' + seen.size
      imports.push('import ' + key + ' from ' + JSON.stringify(id))
      factories.push(JSON.stringify('./' + file) + ':' + key)
      chunk.imports.forEach(add)
    }
    add(name + '.js')
    return imports.join('\n') + '\nconst factories={' + factories.join(',') + '}\nconst run=' + run.toString() + '\n'
  }
  modules.set(renderer, bundle('renderer') + 'export const {Map,Marker,LngLatBounds,setWorkerUrl}=run(factories,"./renderer.js")')
  modules.set(worker, bundle('worker') + `
    const sources=Object.entries(factories).map(([key,fn])=>JSON.stringify(key)+':('+fn.toString()+')')
    export default URL.createObjectURL(new Blob(['('+run.toString()+')({',sources.join(','),'}, "./worker.js")'],{type:'text/javascript'}))
  `)
  return modules
}

export function mapBundle(): Plugin {
  let modules: ReturnType<typeof mapModules> | undefined
  return {
    name: 'seekscape-map', enforce: 'pre', apply: 'build',
    resolveId(source) {
      if (source === 'maplibre-gl') return renderer
      if (source === workerImport) return worker
      if (source.startsWith(prefix)) return source
    },
    async load(id) {
      if (id.startsWith(prefix)) return (await (modules ??= mapModules())).get(id)
    },
  }
}

export const mapGroups = ['renderer', 'gl-worker', 'style', 'shaders', 'shared'].map(name => ({
  name: 'maplibre-' + name,
  test: (id: string) => id.startsWith(prefix) && (name === 'shared' || id === prefix + name ||
    id === prefix + 'factory-' + (name === 'gl-worker' ? 'worker' : name) + '.js'),
  includeDependenciesRecursively: false,
}))
