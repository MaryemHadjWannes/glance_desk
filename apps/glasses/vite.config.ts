import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

/**
 * Dev only: the APP_TOKEN from apps/api/.dev.vars, added by the dev server's proxy to requests
 * that come from this computer (the browser tab and the simulator). The token never enters the
 * bundle, and a phone on the network still has to paste it in My workspace.
 */
function devToken(): string {
  try {
    const vars = readFileSync(fileURLToPath(new URL('../api/.dev.vars', import.meta.url)), 'utf8')
    return (
      /^APP_TOKEN=(.*)$/m
        .exec(vars)?.[1]
        ?.trim()
        .replace(/^["']|["']$/g, '') ?? ''
    )
  } catch {
    return ''
  }
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export default defineConfig(({ command }) => {
  const token = command === 'serve' ? devToken() : ''
  return {
    envPrefix: ['VITE_API_URL', 'VITE_LOCAL_DEMO'],
    server: {
      host: true,
      port: 5173,
      // Dev only: the API runs locally on :8787 (npm run dev:api).
      proxy: {
        '/api': {
          target: 'http://localhost:8787',
          configure: proxy => {
            if (!token) return
            proxy.on('proxyReq', (proxyReq, req) => {
              const local = LOOPBACK.has(req.socket.remoteAddress ?? '')
              if (local && !req.headers['x-app-token']) proxyReq.setHeader('x-app-token', token)
            })
          },
        },
      },
    },
    build: { target: 'es2022' },
  }
})
