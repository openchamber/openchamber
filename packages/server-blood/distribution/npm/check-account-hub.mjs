import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/client-auth', `${name}.js`))
  : `@openchamber/web/server/lib/client-auth/${name}.js`);
const hub = await load('hub-clients');
const pairing = await load('pairing-candidates');
const seen = [];
const refuse = kind => { seen.push(kind); return kind === 'desktop'; };
const hubServerId = 'client-test-00001';
const client = hub.resolveClientCreation({ clientKind: ' hub ', hubServerId }, refuse);
assert.deepEqual(client, { ok: true, clientKind: 'hub', dedupeKey: `hub:${hubServerId}` });
assert.equal(hub.hubServerIdOf(client), hubServerId);
assert.equal(hub.hubStandingOf({ client, hubServerId }), 'allowed');
assert.equal(hub.hubStandingOf({ client: { ...client, agentsOff: true }, hubServerId }), 'agents_off');
assert.equal(hub.resolveClientCreation({ clientKind: 'browser', dedupeKey: client.dedupeKey }, refuse).status, 400);
assert.equal(hub.resolveClientCreation({ clientKind: 'desktop' }, refuse).status, 403);
assert.equal(hub.isClientKindAllowed('hub', client.dedupeKey, refuse), true);
assert.deepEqual(seen, ['hub', 'browser', 'desktop', 'hub']);
assert.equal(pairing.normalizeCandidateUrl(' https://localhost/path/?secret=fixture#test '), 'https://localhost/path');
assert.equal(pairing.isLocalOnlyCandidateSet([{ type: 'lan' }]), true);
assert.equal(pairing.isLocalOnlyCandidateSet([]), false);
