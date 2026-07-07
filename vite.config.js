import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/upload':  'http://localhost:8000',
      '/photos':  'http://localhost:8000',
      '/latest':  'http://localhost:8000',
      '/media':   'http://localhost:8000',
    }
  }
})