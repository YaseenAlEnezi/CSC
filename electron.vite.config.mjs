import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

// The built page gets a strict policy. The dev server needs inline scripts and a
// websocket for hot reload, so it gets a looser one.
function contentSecurityPolicy() {
  return {
    name: 'csc-csp',
    transformIndexHtml(html, context) {
      const dev = Boolean(context.server)
      const policy = [
        "default-src 'none'",
        `script-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data:",
        `connect-src ${dev ? "'self' ws:" : "'none'"}`,
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ')
      return html.replace('%CSP%', policy)
    },
  }
}

export default defineConfig({
  main: {
    // The bridge is its own program: the one an AI app starts to reach CSC.
    build: { rollupOptions: { input: { index: 'src/main/index.js', bridge: 'src/mcp/bridge.js' } } },
  },
  preload: {
    build: {
      // A sandboxed preload cannot be ESM.
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy()],
  },
})
