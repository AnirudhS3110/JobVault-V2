import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: {
    // This repo lives in a OneDrive folder, which turns node_modules into cloud-file reparse points.
    preserveSymlinks: true,
  },
  define: {
    __JOBVAULT_URL__: JSON.stringify('http://localhost:5173'),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
