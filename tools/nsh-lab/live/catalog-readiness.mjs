import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const paths = new Map([['/api/plugin', 'plugin'], ['/api/provider', 'provider'], ['/api/model', 'model']])
const limit = 12
const budgetMs = 22000
const waiters = []
let opening = 0
let pageNumber = 0

export async function admitCatalogPage() {
  if (opening < limit) opening++
  else await new Promise(resolve => waiters.push(resolve))
  let held = true
  return () => {
    if (!held) return
    held = false
    const next = waiters.shift()
    if (next) next()
    else opening--
  }
}

function scopePart(header, query) {
  if (Array.isArray(header) || query.length > 1) throw Error('ambiguous catalog scope')
  const value = header === undefined ? null : decodeURIComponent(header)
  if (value !== null && query.length && value !== query[0]) throw Error('conflicting catalog scope')
  return value ?? query[0] ?? null
}

export function requestScope(req, url) {
  return {
    directory: scopePart(req.headers['x-opencode-directory'], url.searchParams.getAll('directory')),
    workspace: scopePart(req.headers['x-opencode-workspace'], url.searchParams.getAll('workspace')),
  }
}

function sameScope(a, b) {
  return a.directory === b.directory && a.workspace === b.workspace
}

export function catalogEvidence({ clock = () => performance.now(), record = () => {} } = {}) {
  let epoch
  let generation = 0
  return {
    begin(requiredScopes) {
      if (!requiredScopes.length) throw Error('catalog readiness requires an explicit scope')
      const clients = new Map(requiredScopes.map(scope => [JSON.stringify(scope), { scope, routes: new Map() }]))
      const current = epoch = { generation: ++generation, expires: Infinity, clients }
      const ready = () => {
        const now = clock()
        return epoch === current && now < current.expires && [...clients.values()].every(client =>
          [...paths.values()].every(route => {
            const mark = client.routes.get(route)
            return mark?.ready && now < mark.expires
          }))
      }
      return {
        ready,
        async wait(errors, queueMs) {
          const start = clock()
          current.expires = start + budgetMs
          while (!errors.length && clock() < current.expires && !ready()) await delay(40)
          const ok = !errors.length && ready()
          record({ event: ok ? 'ready' : 'refused', generation: current.generation, queueMs, ms: clock() - start })
          if (!ok) current.expires = -Infinity
          return ok
        },
      }
    },
    track(req, res) {
      const current = epoch
      if (!current || req.method !== 'GET') return
      const url = new URL(req.url, 'http://localhost')
      const route = paths.get(url.pathname)
      if (!route) return
      // The catalog loader asks for both kinds. Other consumers also call /api/model.
      if (route === 'model' && url.searchParams.getAll('types').sort().join(',') !== 'chat,image') {
        record({ event: 'other-query', generation: current.generation, route })
        return
      }
      let scope
      try { scope = requestScope(req, url) } catch { return }
      const client = current.clients.get(JSON.stringify(scope))
      if (!client) {
        record({ event: 'other-scope', generation: current.generation, route })
        return
      }
      if (route === 'plugin') client.routes.clear()
      if (route !== 'plugin' && !client.routes.get('plugin')?.ready) return
      const started = clock()
      const mark = { ready: false, expires: started + budgetMs }
      client.routes.set(route, mark)
      let bytes = 0
      const chunks = []
      const capture = (value, encoding) => {
        if (value == null || value instanceof Function) return
        if (!Buffer.isBuffer(value) && value !== String(value)) return
        const chunk = Buffer.from(value, Buffer.isEncoding(encoding) ? encoding : undefined)
        bytes += chunk.length
        if (bytes <= 65536) chunks.push(chunk)
      }
      const write = res.write
      const end = res.end
      res.write = function (value, encoding, ...rest) {
        capture(value, encoding)
        return write.call(this, value, encoding, ...rest)
      }
      res.end = function (value, encoding, ...rest) {
        capture(value, encoding)
        return end.call(this, value, encoding, ...rest)
      }
      res.once('close', () => {
        let count = null
        let matches = false
        const status = res.headersSent ? res.statusCode : null
        if (res.writableFinished && status >= 200 && status < 300 && bytes <= 65536) {
          try {
            const { location, data } = JSON.parse(Buffer.concat(chunks))
            count = Array.isArray(data) ? data.length : null
            const workspace = location?.workspace ?? location?.workspaceID ?? null
            matches = (location?.workspace === undefined || location.workspaceID === undefined ||
              location.workspace === location.workspaceID) && sameScope({ directory: location?.directory, workspace }, scope)
          } catch {}
        }
        const now = clock()
        const fresh = epoch === current && now < current.expires && now < mark.expires &&
          client.routes.get(route) === mark
        mark.ready = fresh && matches && count > 0
        record({ event: 'response', generation: current.generation, route, status, count, matches, fresh,
          ms: clock() - started })
      })
    },
  }
}

export function siteCatalog() {
  const page = ++pageNumber
  return catalogEvidence({
    record: entry => appendFileSync(join(process.env.NSH_LAB_RUN, 'catalog-readiness.jsonl'),
      JSON.stringify({ page, monoMs: Number(process.hrtime.bigint() / 1000000n), ...entry }) + '\n'),
  })
}
