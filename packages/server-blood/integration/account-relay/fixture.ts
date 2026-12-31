import '../../profile-guard.mjs';
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { startIssuer } from '../account-devices/issuer.ts';
import { pagesRelay } from './relay.ts';

export function startFixture() {
  assert.ok(Object.values(networkInterfaces()).flat().every(address => address?.internal), 'Use run.sh');
  const owner = startIssuer({ peer: { id: 'guest', email: 'guest@example.invalid' } });
  const guest = owner.peer;
  const pages = pagesRelay(req => owner.authorize(req) ?? guest.authorize(req),
    id => [owner, guest].some(a => a.account.id === id && a.delivery && a.enrolled()));
  const relay = Bun.serve({
    hostname: '127.0.0.1', port: 443,
    tls: { key: Bun.file('/tmp/opencode/relay-key'), cert: Bun.file('/etc/ssl/certs/ca-certificates.crt') },
    fetch: pages.fetch,
    error() {
      owner.failures.push('relay_contract');
      return Response.json({ error: 'relay_contract' }, { status: 500 });
    },
  });
  return { owner, guest, calls: pages.calls, async stop() {
    await Promise.all([relay.stop(true), owner.stop()]);
    assert.deepEqual([...owner.failures, ...guest.failures], []);
  } };
}
