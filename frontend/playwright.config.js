import { defineConfig } from '@playwright/test'
import path from 'node:path'
const testId = Date.now().toString()
export default defineConfig({
  testDir: './e2e', workers: 1,
  use: { baseURL: 'http://127.0.0.1:5189', browserName: 'chromium', ...(process.platform === 'win32' ? { channel: 'msedge' } : {}), viewport: { width: 1440, height: 960 } },
  webServer: [
    { command: 'node ../backend/src/server.js', url: 'http://127.0.0.1:3199/api/health', reuseExistingServer: false,
      env: { AI_PROVIDER: process.env.ATLAS_LIVE_LOCAL === '1' ? 'local' : 'openai', LOCAL_AI_URL: 'http://127.0.0.1:11435/v1', PORT: '3199', NODE_ENV: 'test', COOKIE_SECURE: 'false', JWT_SECRET: 'browser-tests-only-secret-01234567890123456789', APP_ORIGIN: '', TRUSTED_PROXIES: '', OPENAI_API_KEY: '', DATABASE_FILE: path.resolve(`.e2e-data/${testId}.sqlite`), DATA_FILE: path.resolve('.e2e-data/no-legacy.json') } },
    { command: 'npm run dev -- --host 127.0.0.1 --port 5189 --strictPort', url: 'http://127.0.0.1:5189', reuseExistingServer: false,
      env: { API_PROXY_TARGET: 'http://127.0.0.1:3199' } },
  ],
})
