import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Development only: the download on the "Get the extension" page is the file that `npm run package` makes in
// extension/. The live site has its own, built for its own address (Dockerfile).
const extensionDownload: Plugin = {
  name: 'extension-download',
  configureServer(server) {
    server.middlewares.use('/downloads/jobvault-extension.zip', (_request, response) => {
      readFile(fileURLToPath(new URL('../extension/jobvault-extension.zip', import.meta.url))).then(
        (file) => response.setHeader('Content-Type', 'application/zip').end(file),
        () => {
          response.statusCode = 404
          response.end('There is no download yet. Run "npm run package" in extension/.')
        },
      )
    })
  },
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // API_PROXY_TARGET has no VITE_ prefix on purpose: it is read here only and never reaches the bundle.
  const env = loadEnv(mode, process.cwd(), '')
  const apiProxy = {
    '/api': { target: env.API_PROXY_TARGET || 'http://localhost:5000' },
  }

  return {
    devtools: {
      // Remove this `apply` property to enable devtools for build as well
      apply: 'serve',
    },
    plugins: [react(), tailwindcss(), extensionDownload],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            // React and the router are most of the first download and change least between releases. A chunk of their
            // own keeps the rest of the entry under 500 kB and stays cached across deploys (docs/DECISIONS.md V2).
            groups: [{ name: 'framework', test: /node_modules[\\/](?:react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ }],
          },
        },
      },
    },
    resolve: {
      // This repo lives in a OneDrive folder, which turns node_modules into cloud-file reparse points. Without this,
      // Vite 8 cannot resolve any bare import ("react", "cn", ...) even though Node can. Harmless on a normal disk.
      preserveSymlinks: true,
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      // The backend redirects to CLIENT_URL (default http://localhost:5173) after sign-in,
      // so the dev server must never silently move to another port.
      port: 5173,
      strictPort: true,
      proxy: apiProxy,
    },
    preview: { proxy: apiProxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
  }
})
