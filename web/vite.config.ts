import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 开发时把 /api 与 /avatars 代理到 FastAPI（python -m arknights_web）
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/avatars': 'http://127.0.0.1:8000',
    },
  },
})
