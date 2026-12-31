import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/guests/grant-scope.js';
async function exercise(source) {
  const { guestGrantScope, effectiveGrants, sameCredentialTarget } = await import(pathToFileURL(source).href);
  const urls = { origin: 'https://tasks.example.org', identifier: 'number', item: ['/view?id={id}', '/task/{id}'] };
  const stored = guestGrantScope({
    service: { provides: ['tracker', 'quota'], permissions: { exec: ['z', 'a', 'z'], sockets: [{ id: 'one' }] } },
    tracker: { instances: { kind: 'user' }, auth: {}, urls }, quota: { providers: ['same', 'same'] },
    sessionEvents: { events: ['a'], content: true }, sessionControl: { content: false },
    inlineWidgets: [{ name: 'Tracker', args: ['id', 'url'], triggers: { urls } }],
    links: { action: 'open', urls }, origins: ['https://a.example.org'], waits: [{ id: 'ready' }],
  });
  stored.apiOrigin = 'https://example.org';
  stored.oauth = { authorizeUrl: '/auth', tokenUrl: '/token' };
  const granted = ['service', 'transcript', 'sessionControl', 'network', 'origins', 'wake', 'links', 'inlineWidgets', 'prompt'];
  const current = structuredClone(stored);
  assert.deepEqual(effectiveGrants(granted, stored, current), granted);
  assert(sameCredentialTarget(stored, current));
  current.service.tracker.urls.pop();
  current.inlineWidgets[0].args.reverse();
  current.oauth.tokenUrl = '/other';
  assert(!sameCredentialTarget(stored, current));
  const partial = effectiveGrants(granted, stored, current);
  assert.deepEqual(partial, ['transcript', 'sessionControl', 'origins', 'wake', 'links', 'prompt']);
  current.service.sessionControl.content = true;
  const changed = effectiveGrants(granted, stored, current);
  assert.deepEqual(changed, ['origins', 'wake', 'links', 'prompt']);
  return { stored, partial, changed, fresh: effectiveGrants(granted, undefined, current) };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Independent widget, service, session control and network grant invalidation match');
