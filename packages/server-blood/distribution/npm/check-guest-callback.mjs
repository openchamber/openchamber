import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = name => require.resolve(`@openchamber/web/server/lib/guests/${name}.js`);
const oracle = name => resolve(reference, 'lib/guests', `${name}.js`);

async function exercise(root) {
  const { createGuestFrameGrants } = await import(pathToFileURL(root('frame-grants')).href);
  let time = 0;
  let serial = 0;
  const { mint, use } = createGuestFrameGrants({
    now: () => time, randomGrant: () => String(++serial).padStart(32, '0'),
  });
  const first = mint('guest');
  time = first.expiresAt - 1;
  assert.equal(use(first.grant), 'guest');
  time++;
  assert.equal(use(first.grant), 'guest');
  time += 12 * 60 * 60 * 1000;
  assert.equal(use(first.grant), null);
  const oldest = mint('oldest');
  for (let i = 0; i < 512; i++) mint(`guest-${i}`);
  assert.equal(use(oldest.grant), null);

  const { hostCallbackUrl, setHostCallbackRoute, stopHostCallbackListener } = await import(
    pathToFileURL(root('host-callback')).href
  );
  const calls = [];
  const route = {
    refusal(value) {
      assert.equal(this, route);
      calls.push('refusal');
      return value === 'test' ? null : { status: 409, body: { refused: true } };
    },
    async serve({ body }) {
      assert.equal(this, route);
      calls.push('serve');
      return { status: 201, body };
    },
  };
  const release = setHostCallbackRoute('/test', { ...route });
  const stop = setHostCallbackRoute('/test', route);
  release();
  const [url, again] = await Promise.all([hostCallbackUrl(), hostCallbackUrl()]);
  assert.equal(url, again);
  const results = [];
  async function send(body, headers = {}) {
    const response = await fetch(`${url}/test`, { method: 'POST', headers: { authorization: 'Bearer test', ...headers }, body });
    results.push([response.status, response.headers.get('cache-control'), await response.json()]);
  }
  try {
    await send('{"text":"é"}');
    await send('invalid');
    await send('{}', { origin: 'https://example.invalid' });
    await send('{}', { authorization: 'Bearer denied' });
    await send(' '.repeat(6_200_001));
    stop();
    await send('{}');
    assert.deepEqual(results.map(([status]) => status), [201, 400, 403, 409, 413, 404]);
    return { calls, results };
  } finally {
    await stopHostCallbackListener();
  }
}
assert.deepEqual(await exercise(installed), await exercise(oracle));
console.log('Frame expiry, capacity, callback ownership, HTTP body bounds and shutdown match');
