import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

// The tests' viewer sits in Central time, so a time left in Eastern (what the server shows) or in
// the machine's own zone is caught.
process.env.TZ = 'America/Chicago'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    // Every deploy waits on these tests (vercel.json), and its machine is slower than ours
    testTimeout: 20_000,
    setupFiles: ['./src/__tests__/setup.ts'],
    // A .tsx test draws a screen and gets a browser (jsdom); a .ts test is rules or server code and gets
    // plain Node, which starts far faster. A .ts test that needs a browser: name it .tsx.
    projects: [
      {
        extends: true,
        test: { name: 'screens', environment: 'jsdom', include: ['src/**/*.{test,spec}.tsx'], setupFiles: ['./src/__tests__/setup-browser.ts'] },
      },
      { extends: true, test: { name: 'rules', environment: 'node', include: ['src/**/*.{test,spec}.ts'] } },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/lib/squares/**/*.ts'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
