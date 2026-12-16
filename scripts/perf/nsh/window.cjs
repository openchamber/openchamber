const { app, BrowserWindow, ipcMain, protocol, screen, session } = require('electron')
const { readFile } = require('node:fs/promises')
const { join, resolve } = require('node:path')
const { Socket } = require('node:net')
const { createInterface } = require('node:readline')

const channel = new Socket({ fd: 3, readable: true, writable: true })
const profile = process.env.OPENCHAMBER_DESKTOP_USER_DATA_DIR
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.setAppLogsPath(join(profile, 'logs'))
app.setPath('crashDumps', join(profile, 'dumps'))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
protocol.registerSchemesAsPrivileged([{ scheme: 'openchamber-ui', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }])
const types = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', wasm: 'application/wasm', webp: 'image/webp' }
let win
let blocked = 0
let events = 0
let eventBytes = 0
let reads = 0
let nodesRead = 0
const allowed = (request, port) => {
  const url = new URL(request.url)
  if (url.protocol === 'openchamber-ui:') return url.host === 'app'
  if (url.host !== `127.0.0.1:${port}`) return false
  const path = url.pathname
  if (url.protocol === 'ws:') return /^\/api\/(?:global\/event|openchamber\/events|ui)\/ws$/.test(path)
  if (url.protocol !== 'http:') return false
  if (request.method === 'OPTIONS') return true
  if (request.method === 'GET' && path === '/auth/session') return true
  if (request.method === 'GET' && ['/api/session-folders', '/api/fs/home', '/api/openchamber/session-index/children'].includes(path)) return true
  if (request.method === 'GET') return /^\/(?:health|auth\/status|api\/(?:api\/)?(?:health|global|session|sessions|project|projects|config|settings|provider|agent|command|permission|question|event|vcs|path|bootstrap|worktree|location|openchamber\/(?:nodes|sessions|events|settings|bootstrap|session-folders|session-tabs|projects|status|session-drafts)|runtime|version|themes|workflows|pr-watch|extension-waits|auth))(?:\/|$)/.test(path)
  if (request.method !== 'POST') return false
  if (/^\/(?:auth\/(?:url-token|ws-token)|api\/(?:auth\/(?:url-token|ws-token)|global\/event\/ws-token|sessions\/[^/]+\/view))$/.test(path)) return true
  if (path !== '/api/openchamber/control') return false
  const action = JSON.parse(Buffer.concat(request.uploadData.map(part => part.bytes)).toString()).action
  if (!['lead.overview', 'lead.poolDetails', 'lead.readBrief'].includes(action)) return false
  reads++
  return true
}

async function boot({ port, token, storage, dist, machines, bounds }) {
  if (!app.isPackaged || win) throw new Error()
  await app.whenReady()
  app.setActivationPolicy('prohibited')
  const origin = `http://127.0.0.1:${port}`
  const config = { localOrigin: origin, apiBaseUrl: origin, localServerStarted: true, clientToken: token,
    requestHeaders: {}, runtimeKey: '', explicitRuntime: false, relayHostId: '',
    bootOutcome: { target: 'local', status: 'ok', localAvailable: true }, serverService: true }
  const browser = session.defaultSession
  browser.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
  browser.setPermissionCheckHandler(() => false)
  browser.on('will-download', event => event.preventDefault())
  browser.webRequest.onBeforeRequest((details, answer) => {
    let cancel = true
    try { cancel = !allowed(details, port) } catch {}
    if (cancel) blocked++
    answer({ cancel })
  })
  protocol.handle('openchamber-ui', async request => {
    const path = new URL(request.url).pathname
    if (path === '/seed') return new Response('<!doctype html><title>NSH</title>', { headers: { 'Content-Type': 'text/html' } })
    const file = resolve(dist, `.${path === '/' ? '/index.html' : path}`)
    if (!file.startsWith(`${dist}/`)) return new Response('', { status: 403 })
    try {
      return new Response(await readFile(file), { headers: { 'Content-Type': types[file.split('.').at(-1)] || 'application/octet-stream' } })
    } catch { return new Response('', { status: 404 }) }
  })
  ipcMain.on('openchamber:read-runtime-config', event => { event.returnValue = config })
  ipcMain.on('openchamber:take-boot-session-status', event => { event.returnValue = null })
  ipcMain.on('openchamber:take-safe-start', event => { event.returnValue = false })
  ipcMain.handle('openchamber:invoke', () => null)
  win = new BrowserWindow({ width: bounds?.width || 1280, height: bounds?.height || 820, show: false, focusable: false, webPreferences: {
    backgroundThrottling: false,
    preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
    additionalArguments: [`--openchamber-local-origin=${origin}`, `--openchamber-api-base-url=${origin}`,
      `--openchamber-home=${process.env.HOME}`, '--openchamber-tray-enabled=0'],
  } })
  win.setContentProtection(true)
  const wc = win.webContents
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  wc.on('will-attach-webview', event => event.preventDefault())
  await win.loadURL('openchamber-ui://app/seed')
  await wc.executeJavaScript(`for(const [k,v] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(k,v);localStorage.setItem('openchamber_sync_perf','1')`)
  wc.debugger.attach('1.3')
  const nodes = machines.map(({ id, name }) => ({ id, name, serverId: id, source: 'desktop', routes: [], auto: false,
    addedAt: new Date(0).toISOString(), lastSeenAt: null, last: null, reach: 'unreachable', route: null,
    error: null, slots: null, projects: null, checkedAt: null }))
  await wc.debugger.sendCommand('Page.enable')
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `{
    window.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ = ${JSON.stringify(config.bootOutcome)};
    const original = window.fetch;
    window.fetch = function(input, init) {
      const url = new URL(input.url ?? input, location.href);
      if(url.origin === ${JSON.stringify(origin)} && url.pathname === '/api/openchamber/nodes' && (init?.method ?? input.method ?? 'GET') === 'GET'){
        window.__nshNodesRead = true;
        return Promise.resolve(Response.json(${JSON.stringify({ nodes })}));
      }
      const response = original.call(this,input,init)
      if (url.origin === ${JSON.stringify(origin)} && url.pathname === '/api/openchamber/session-index/children') {
        response.then(r => r.ok ? r.clone().json() : null).then(body => {
          if (body?.children) window.__nshChildren = body.children
        }).catch(()=>{})
      }
      return response
    }
    const socket = window.WebSocket;
    window.WebSocket = class extends socket {
      constructor(...args) { super(...args); if(!this.url.includes('/global/event/ws'))return; this.addEventListener('message',event=>{
        window.__nshFrames=(window.__nshFrames||0)+1;
        window.__nshBytes=(window.__nshBytes||0)+(event.data.byteLength??event.data.size??new TextEncoder().encode(event.data).length)
      }) }
    }
  }` })
  await win.loadURL('openchamber-ui://app/')
  await command('focus')
  const display = screen.getDisplayMatching(win.getBounds())
  return { renderer: wc.getOSProcessId(), packaged: app.isPackaged, hz: display.displayFrequency, scale: display.scaleFactor, size: win.getContentSize() }
}

async function command(method, params) {
  if (method === 'boot') return boot(params)
  if (method === 'focus') {
    return win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
  }
  if (method === 'counts') {
    ;[events, eventBytes, nodesRead] = await win.webContents.executeJavaScript('[window.__nshFrames||0,window.__nshBytes||0,!!window.__nshNodesRead]')
    return { blocked, reads, events, eventBytes, nodesRead, focused: win.isFocused() }
  }
  return win.webContents.debugger.sendCommand(method, params)
}
channel.on('close', () => app.exit())
channel.on('end', () => app.exit())
createInterface({ input: channel }).on('line', async line => {
  const { id, method, params } = JSON.parse(line)
  try {
    const result = await command(method, params)
    channel.write(`${JSON.stringify({ id, result })}\n`)
  } catch (error) {
    const line = error.stack?.match(/window\.cjs:(\d+)/)?.[1]
    channel.write(`${JSON.stringify({ id, error: true, line, errno: error.errno })}\n`)
  }
})
