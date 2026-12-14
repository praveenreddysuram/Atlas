import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiProxy = {
  '/api': {
    target: process.env.API_PROXY_TARGET || 'http://localhost:3001',
    // Preserve the browser-facing host so the API can validate Origin.
    changeOrigin: false,
  },
}

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
})
