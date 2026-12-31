import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/nodes/preview-domain.js';
async function exercise(file) {
  const { createDomainPreviews, previewDomainOf } = await import(pathToFileURL(file));
  const trace = [];
  const app = createServer((req, res) => {
    trace.push([req.url, req.headers.cookie, req.headers.authorization, req.headers.forwarded, req.headers['x-openchamber-test']]);
    res.writeHead(200, {
      'set-cookie': ['app=value; Path=/; Domain=preview.example; SameSite=Lax', '__Host-oc-preview=ignored'],
      'clear-site-data': '"*"', 'service-worker-allowed': '/',
    }).end('preview response');
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  let domain = 'https://preview.example';
  const previews = createDomainPreviews({ open: async (id, port) => { trace.push([id, port]); return app.address().port; } }, async () => domain);
  try {
    assert.equal(previewDomainOf('https://localhost'), null);
    assert.equal(await previews.open('desk', 1234, 'hub.preview.example'), null);
    const url = new URL(await previews.open('desk', 1234, 'hub.example.org'));
    const call = (path, headers = {}) => new Promise((resolve, reject) => {
      get({ host: '127.0.0.1', port: 49642, path, headers: { host: url.host, ...headers } }, res => {
        let body = '';
        res.setEncoding('utf8').on('data', chunk => { body += chunk; });
        res.once('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        res.once('error', reject);
      }).once('error', reject);
    });
    const ticket = await call(`${url.pathname}?to=/app`);
    assert.equal(ticket.status, 303);
    assert.equal(ticket.headers.location, `${url.origin}/app`);
    assert.equal((await call(url.pathname)).status, 404);
    const cookie = `${ticket.headers['set-cookie'][0].split(';')[0]}; app=test`;
    const result = await call('/app?q=1', { cookie, authorization: 'local', forwarded: 'test', 'x-openchamber-test': 'local' });
    assert.equal(result.body, 'preview response');
    assert.deepEqual(trace, [['desk', 1234], ['/app?q=1', 'app=test', undefined, undefined, undefined]]);
    assert.equal(result.headers['clear-site-data'], undefined);
    assert.equal(result.headers['service-worker-allowed'], undefined);
    assert.deepEqual(result.headers['set-cookie'], ['app=value; Path=/; Secure; SameSite=None; Partitioned']);
    assert.equal((await call('/app', { cookie, 'service-worker': 'script' })).status, 403);
    domain = 'https://other.example';
    assert.equal((await call('/app', { cookie })).status, 404);
    return trace;
  } finally { previews.close(); app.close(); }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Real loopback preview, one-time launch, scoped cookies, response policy and domain change match');
