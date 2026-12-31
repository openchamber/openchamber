import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)));
  const { createServiceHostApi } = await load('service-host-api');
  const { hostCallbackUrl, stopHostCallbackListener } = await load('host-callback');
  const guest = { id: 'guest', service: { entry: 'index.js', runtime: 'host' }, sessionControl: { content: true },
    providerAccounts: true, capabilityGrants: ['service', 'sessionControl', 'transcript', 'providerAccounts'] };
  const trace = [];
  let live = true;
  let now = 100;
  const api = createServiceHostApi({
    guestIdOfToken: key => live && key === 'fixture' ? guest.id : null,
    now: () => now, listGuests: async () => [guest], setConfigurationNote: (id, message) => trace.push([id, message]),
    control: {
      resolveSessionDirectory: async () => '/repo',
      execute: async (...args) => {
        trace.push(args);
        return { messages: [{ text: 'original' }, { text: 'attached', attached: true }] };
      },
    },
    providerAccounts: { list: async () => { live = false; return []; } },
  });
  const call = (method, input) => api.serve({ bearer: 'fixture', body: { method, input } });
  const release = api.register();
  try {
    const url = await hostCallbackUrl();
    const response = await fetch(`${url}/service/call`, { method: 'POST', headers: { authorization: 'Bearer fixture' },
      body: JSON.stringify({ method: 'sessions.retry', input: { sessionId: 'session' } }) });
    assert.equal(response.status, 200);
    assert.equal(trace[1][1].prompt, 'original');
    const status = () => call('status.set', { needsConfiguration: null });
    for (let i = 0; i < 30; i++) assert.equal((await status()).status, 200);
    assert.equal((await status()).status, 429);
    now += 60000;
    assert.equal((await status()).status, 200);
    const denied = await call('sessions.answerPermission', { sessionId: 'session', requestId: 'a', decision: 'allow' });
    assert.equal(denied.status, 403);
    assert.match(denied.body.error.message, /sessionAnswers/);
    assert.equal((await call('providerAccounts.list', {})).status, 401);
    assert.equal(api.refusal('fixture').status, 401);
    return { trace, denied, reply: await response.json() };
  } finally { release(); await stopHostCallbackListener(); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Real guest host callback, retry selection, sliding rate limits, extra approval and mid-call revocation match');
