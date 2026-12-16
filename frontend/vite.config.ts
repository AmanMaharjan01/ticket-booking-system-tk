/// <reference types="vitest/config" />
import path from 'node:path';

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: { port: 5173 },
  build: {
    rolldownOptions: {
      output: {
        // Vendor code changes rarely: keep it in separate chunks so browsers (and the CDN)
        // keep it cached across app deploys. Pages are split separately via lazy routes.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
            },
            // Not a catch-all node_modules group: that would pull lazily-imported libs
            // (e.g. MSW, only used in mock mode) into the eagerly loaded chunk.
          ],
        },
      },
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          css: false,
          // First visit to a lazy route compiles its chunk on demand; allow for cold starts.
          testTimeout: 15_000,
          // Serve the mocked API from the test page's own origin: cross-origin calls with
          // custom headers would make jsdom send CORS preflights, which only real
          // browsers + servers need to negotiate.
          environmentOptions: { jsdom: { url: 'http://localhost:3000' } },
          env: { VITE_API_BASE_URL: 'http://localhost:3000/api', VITE_ENABLE_MOCKS: 'false' },
        },
      },
      {
        extends: true,
        plugins: [
          // Runs every story as a test (render + play function + a11y checks) in real Chromium.
          storybookTest({ configDir: path.join(import.meta.dirname, '.storybook') }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.stories.tsx', 'src/test/**', 'src/mocks/**', 'src/main.tsx'],
    },
  },
});
