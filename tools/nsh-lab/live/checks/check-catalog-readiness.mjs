import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { admitCatalogPage, catalogEvidence } from '../catalog-readiness.mjs'

const wanted = { directory: '/lab/project', workspace: 'wanted' }
const other = { directory: '/lab/other', workspace: 'other' }
const secondWorkspace = { ...wanted, workspace: 'second' }
let clock = 0
const records = []
const tracker = catalogEvidence({ clock: () => clock, record: row => records.push(row) })
function request(route, scope = wanted, query = '', catalog = true) {
  const response = new EventEmitter()
  response.write = () => true
  response.end = () => {}
  if (route === 'model' && catalog) query += `${query ? '&' : '?'}types=chat&types=image`
  tracker.track({ method: 'GET', url: `/api/${route}${query}`, headers: {
    'x-opencode-directory': encodeURIComponent(scope.directory),
    'x-opencode-workspace': scope.workspace,
  } }, response)
  return ({ status = 200, location = scope, data = [{}], aborted = false } = {}) => {
    response.statusCode = status
    response.headersSent = !aborted
    response.writableFinished = !aborted
    if (!aborted) response.end(JSON.stringify({ location, data }))
    response.emit('close')
  }
}

const gate = tracker.begin([wanted])
request('plugin')()
for (const scope of [other, secondWorkspace]) {
  request('provider', scope)()
  request('model', scope)()
}
assert.equal(gate.ready(), false)
request('provider')({ location: other })
request('model')({ location: secondWorkspace })
assert.equal(gate.ready(), false)
request('provider', wanted, '?directory=%2Flab%2Fother')()
request('model', wanted, '?workspace=other')()
assert.equal(gate.ready(), false)
const oldProvider = request('provider')
request('plugin')()
request('model')()
oldProvider()
assert.equal(gate.ready(), false)
request('provider')()
assert.equal(gate.ready(), true)
request('model', wanted, '', false)({ location: other })
assert.equal(gate.ready(), true)

const previous = request('model')
const fresh = tracker.begin([wanted, secondWorkspace])
request('plugin')()
request('provider')()
previous()
assert.equal(fresh.ready(), false)
request('model')()
assert.equal(fresh.ready(), false)
request('plugin', secondWorkspace)()
request('model', secondWorkspace)()
request('provider', secondWorkspace)()
assert.equal(fresh.ready(), true)

for (const invalid of [{ data: [] }, { status: 503 }, { aborted: true }]) {
  const gate = tracker.begin([wanted])
  request('plugin')(invalid)
  request('provider')()
  request('model')()
  assert.equal(gate.ready(), false)
}
const expired = tracker.begin([wanted])
const delayed = request('plugin')
clock += 22001
delayed()
request('provider')()
request('model')()
assert.equal(expired.ready(), false)
assert.ok(records.some(row => row.event === 'response' && !row.fresh))

const releases = await Promise.all(Array.from({ length: 12 }, admitCatalogPage))
let admitted = false
const queued = admitCatalogPage().then(release => { admitted = true; return release })
await Promise.resolve()
assert.equal(admitted, false)
releases[0]()
const release = await queued
assert.equal(admitted, true)
release()
for (const dispose of releases) dispose()
console.log(JSON.stringify({ wrongDirectory: true, wrongWorkspace: true, conflictingScope: true,
  swappedResponseLocation: true, staleRound: true, staleGeneration: true, expiredResponse: true,
  allRequiredScopes: true, emptyHttpErrorAbort: true, maxConcurrentOpening: 12 }))
