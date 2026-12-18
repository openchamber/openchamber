import assert from 'node:assert/strict'
import { fixtureApi } from '../fixture-api.mjs'

const id = 'ses_fixture'
const title = 'NSH lab ab-1'
const field = { key: 'answer', title: 'Answer', type: 'text', description: '', options: [] }
const form = { id: 'form', sessionID: id, title: 'Question', fields: [field, field],
  metadata: { kind: 'fixture', tool: { messageID: 'message', id: 'tool' } } }
const session = { id, title, time: { created: 1 } }
const messages = [{ id: 'user', type: 'user', time: { created: 1 }, text: `fixture:question ${title}` }]
const fixture = new Map([[`/api/session/${id}`, session], [`/api/session/${id}/form`, [form]],
  [`/api/session/${id}/message`, messages]])
globalThis.fetch = async url => {
  const data = fixture.get(new URL(url).pathname)
  assert.notEqual(data, undefined)
  return Response.json({ data })
}
process.env.STAND = '1'
const api = await fixtureApi({ session, formId: form.id })
function reply(url, method = 'GET') {
  const result = {}
  const res = {
    setHeader() {},
    writeHead(status) { result.status = status; return this },
    end(body) { result.body = body },
  }
  api({ url, method, resume() {} }, res)
  return result
}
const plugin = reply('/api/plugin')
assert.equal(plugin.status, 200)
assert.deepEqual(JSON.parse(plugin.body).data, [])
assert.equal(reply('/api/provider').status, 200)
assert.equal(reply('/api/model').status, 200)
const location = reply('/api/debug/location')
assert.equal(reply('/api/debug/location/other').status, 403)
assert.equal(reply('/api/debug/location', 'POST').status, 403)
assert.equal(location.status, 200)
assert.deepEqual(JSON.parse(location.body), [])
console.log(JSON.stringify({ plugin: 0, locationStatus: location.status, provider: 200, model: 200,
  broaderDebugDenied: true, backendContacted: false }))
