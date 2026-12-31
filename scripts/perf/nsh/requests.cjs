module.exports = function allowed(request, port, onControlRead) {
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
  onControlRead()
  return true
}
