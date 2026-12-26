#!/usr/bin/env node
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { DEFAULT_APP_URL, createManifest, validateAppUrl } from '../src/manifest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const appUrl = validateAppUrl(process.env.JOBVAULT_URL?.trim() || DEFAULT_APP_URL)

async function buildEntries() {
  await rm(dist, { recursive: true, force: true })
  await mkdir(dist, { recursive: true })

  // Panel: React page with a module script.
  await build({
    root: join(root, 'src/panel'),
    configFile: false,
    logLevel: 'warn',
    plugins: [react()],
    resolve: { preserveSymlinks: true },
    define: { __JOBVAULT_URL__: JSON.stringify(appUrl) },
    build: {
      outDir: dist,
      emptyOutDir: false,
      rollupOptions: { input: join(root, 'src/panel/panel.html') },
    },
  })

  // Background service worker: one ES module.
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    resolve: { preserveSymlinks: true },
    define: { __JOBVAULT_URL__: JSON.stringify(appUrl) },
    publicDir: false,
    build: {
      outDir: dist,
      emptyOutDir: false,
      copyPublicDir: false,
      rollupOptions: {
        input: join(root, 'src/background/background.ts'),
        output: { format: 'es', entryFileNames: 'background.js' },
      },
    },
  })

  // Content scripts: single classic scripts without imports.
  for (const [entry, name] of [
    ['src/content/feed.ts', 'feed.js'],
    ['src/content/web.ts', 'web.js'],
    ['src/page/page-ids.ts', 'page-ids.js'],
  ] as const) {
    await build({
      root,
      configFile: false,
      logLevel: 'warn',
      resolve: { preserveSymlinks: true },
      define: { __JOBVAULT_URL__: JSON.stringify(appUrl) },
      publicDir: false,
      build: {
        outDir: dist,
        emptyOutDir: false,
        copyPublicDir: false,
        rollupOptions: {
          input: join(root, entry),
          output: { format: 'iife', entryFileNames: name },
        },
      },
    })
  }
}

async function verifyClassicScripts() {
  for (const name of ['feed.js', 'page-ids.js', 'web.js']) {
    const source = await readFile(join(dist, name), 'utf8')
    if (/\b(?:import|export)\s+(?:[\w{*'"`]|\()/.test(source)) {
      throw new Error(`${name} must be a single classic script without imports or exports`)
    }
  }
}

async function writeStaticFiles() {
  await writeFile(join(dist, 'manifest.json'), JSON.stringify(createManifest(appUrl), null, 2) + '\n')
  await cp(join(root, 'public'), dist, { recursive: true })
  await cp(join(root, 'THIRD_PARTY_NOTICES.md'), join(dist, 'THIRD_PARTY_NOTICES.md'))
}

async function zipDist() {
  const files: Record<string, Uint8Array> = {}
  const walk = async (dir: string, prefix: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      const name = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(full, name)
      else files[name] = new Uint8Array(await readFile(full))
    }
  }
  await walk(dist, '')
  const zipped = zipSync(files, { level: 6 })
  const output = join(root, 'jobvault-extension.zip')
  await writeFile(output, zipped)
  console.log(`Wrote ${output}`)
}

await buildEntries()
await verifyClassicScripts()
await writeStaticFiles()
console.log(`Built extension for ${appUrl} into ${dist}`)
if (process.argv.includes('--zip')) await zipDist()
