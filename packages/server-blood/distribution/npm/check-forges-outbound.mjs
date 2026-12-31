import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createOutboundHandles } = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/outbound-handles.js')));
let now = 500;
const out = [];
const handles = createOutboundHandles({
  now: () => now,
  async fetch(url, init) {
    out.push([url.href, init.method, init.body, init.redirect, init.signal instanceof AbortSignal]);
    if (url.pathname === '/offline') throw new Error('offline');
    assert.equal(init.headers.Authorization, 'Bearer fixture');
    return new Response('body', { status: 201, headers: { etag: 'etag', 'set-cookie': 'excluded' } });
  },
});
const input = { guestId: 'fixture', deadline: 1500, origin: 'https://forge.invalid', methods: ['GET'] };
assert.throws(() => handles.mint({ ...input, credential: { scheme: 'basic', token: 'fixture' } }),
  { code: 'SOURCE_CONTROL_USERNAME_REQUIRED' });
const grant = handles.mint({ ...input, credential: { header: 'Authorization', scheme: 'bearer', token: 'fixture' } });
assert.match(grant.handle, /^[A-Za-z0-9_-]{43}$/);
assert(Object.isFrozen(grant));
input.methods.push('POST');
const serve = body => handles.serve({ bearer: grant.handle, body });
out.push(await serve({ method: 'GET', path: '/items', query: { q: 'a b' } }));
out.push(await serve({ method: 'POST', path: '/items' }));
out.push(await serve({ method: 'GET', path: '//other.invalid' }));
out.push(await serve({ method: 'GET', path: '/offline' }));
assert.deepEqual(grant.outbound, [{ method: 'GET', status: 201 }, { method: 'GET', status: 0 }]);
out.push(grant.outbound);
now = 1500;
out.push(handles.refusal(grant.handle), handles.refusal(grant.handle));
now = 100;
const second = handles.mint(input);
const third = handles.mint({ ...input, guestId: 'other' });
handles.revokeGuest('fixture');
assert.equal(handles.refusal(third.handle), null);
third.revoke();
out.push(handles.refusal(second.handle), handles.refusal(third.handle));
console.log(JSON.stringify(out));
