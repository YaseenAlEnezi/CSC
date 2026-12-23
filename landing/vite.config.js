import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative addresses, so the built folder works at any path of any web server.
export default defineConfig({
  base: './',
  plugins: [react()],
  // The 3D library is one large file. It loads after the text.
  build: { chunkSizeWarningLimit: 600 },
})
