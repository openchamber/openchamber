import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const file = 'lib/workflows/webhooks/providers.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
const secret = randomBytes(32).toString('base64');
const body = Buffer.from('{"id":"é","type":"issue","action":"create","webhookTimestamp":2000000}');
const sign = (key, prefix, encoding) => createHmac('sha256', key).update(prefix).update(body).digest(encoding);
const signature = sign(secret, '', 'hex');
const headers = {
  'x-github-event': 'ping', 'x-hub-signature-256': `sha256=${signature}`, 'x-gitlab-token': secret,
  'linear-signature': signature, 'sentry-hook-signature': signature, 'sentry-hook-timestamp': '2000',
  'stripe-signature': `t=2000,v1=${sign(secret, '2000.', 'hex')}`,
  'webhook-id': 'test', 'webhook-timestamp': '2000',
  'webhook-signature': `v1,${sign(Buffer.from(secret, 'base64'), 'test.2000.', 'base64')}`,
};
async function exercise(source) {
  const hooks = await import(pathToFileURL(source).href);
  const delivery = { headers, body, receivedAt: 2000000 };
  const parsed = hooks.parseJsonBody(delivery);
  assert.equal(hooks.scriptBody(delivery, parsed), parsed);
  const visible = hooks.scriptHeaders(headers);
  assert(!Object.keys(visible).some(key => /token|signature/.test(key)));
  const providers = hooks.WEBHOOK_PROVIDERS.map(provider => {
    const facts = hooks.deliveryFacts(provider, delivery, parsed, 'Webhook-ID');
    const verify = now => hooks.verifyDelivery(provider, secret, delivery, parsed, now);
    assert.equal(verify(2300000), null);
    return { facts, expired: verify(2300001), selected: hooks.matchesEvents(['issue.create'], facts) };
  });
  return { providers, visible: Object.keys(visible) };
}
assert.deepEqual(await exercise(installed), await exercise(resolve(reference, file)));
console.log('Webhook delivery facts, supported signatures, timestamp limits and script header filtering match');
