import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { dataVersion } from './scripts/lib/data-version.ts'
import { startupAssets } from './scripts/lib/startup-assets.ts'

export default defineConfig(async ({ command }) => {
  const directory = fileURLToPath(new URL('./public/data/', import.meta.url))
  const version = command === 'build' ? await dataVersion(directory) : ''
  return {
    plugins: [react(), tailwindcss(), startupAssets(directory, version)],
    server: {
      fs: {
        // A custom deny list replaces Vite's defaults. Keep them alongside local-only files.
        deny: [
          '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
          '**/{.local,.cache,.ssh,.venv}/**', '**/data-records/{history,logs}/**',
          '.netrc', 'id_rsa', 'id_ed25519', '*.{ppk,jks,keystore,har}',
          'seekscape-{backup,original}-*.json', 'seekscape-*.{geojson,gpx,kml}',
        ],
      },
    },
    define: {
      // Development requests revalidate instead of holding a startup-time version.
      'import.meta.env.VITE_DATA_VERSION': JSON.stringify(version),
    },
  }
})
