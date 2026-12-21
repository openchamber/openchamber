import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { reservePort } from '../../scripts/perf/cdp.mjs'

const repo = resolve(import.meta.dirname, '../..')
const ui = join(repo, 'packages/ui')

export async function serve(scene, scratch) {
  const root = join(scratch, 'site')
  mkdirSync(root)
  process.chdir(root)
  symlinkSync(join(ui, 'node_modules'), join(root, 'node_modules'), 'dir')
  copyFileSync(join(import.meta.dirname, 'mount.jsx'), join(root, 'mount.jsx'))
  writeFileSync(join(root, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <link rel="icon" href="data:,"><title>React lab</title></head>
    <body><div id="root"></div><script type="module" src="/mount.jsx"></script></body></html>`)
  const [{ createServer }, { default: react }] = await Promise.all([import('vite'), import('@vitejs/plugin-react')])
  const port = await reservePort()
  const url = `http://127.0.0.1:${port}`
  const key = randomUUID()
  const nonce = randomUUID()
  const server = await createServer({
    root, configFile: false, publicDir: false, envFile: false, logLevel: 'silent',
    html: { cspNonce: nonce },
    cacheDir: join(root, '.vite'),
    css: { postcss: repo },
    resolve: {
      alias: { '@scene': scene, '@': join(ui, 'src'), '@openchamber/ui': join(ui, 'src'), '@openchamber/sdk': join(repo, 'packages/sdk/src') },
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: { entries: ['mount.jsx'] },
    plugins: [
      react({ exclude: [/node_modules/, /\/\.vite\//] }),
      {
        name: 'private-lab',
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.headers.host !== `127.0.0.1:${port}` || req.headers['x-react-lab'] !== key) {
              return res.writeHead(403).end()
            }
            next()
          })
        },
      },
    ],
    server: {
      host: '127.0.0.1', port, strictPort: true, cors: false,
      fs: { allow: [root, scene, join(ui, 'src'), join(repo, 'packages/sdk/src'), join(repo, 'node_modules')] },
      headers: {
        'Content-Security-Policy': `default-src 'none'; script-src 'self' 'nonce-${nonce}'; connect-src 'self' ws://127.0.0.1:${port}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  })
  try {
    await server.listen()
    return { url, key, server }
  } catch (error) {
    await server.close()
    throw error
  }
}
