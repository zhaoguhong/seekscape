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
  plugins: [react(), tailwindcss(), startupAssets(directory)],
  define: {
    // Development requests revalidate instead of holding a startup-time version.
    'import.meta.env.VITE_DATA_VERSION': JSON.stringify(version),
  },
  }
})
