import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// While developing, /api goes to the file server on this computer.
// changeOrigin and strictPort: signing in names this address, so the server must see it as it is.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:4100', changeOrigin: false } } },
})
