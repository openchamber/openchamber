import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = mkdtempSync(join(tmpdir(), 'provider-check-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), OPENCHAMBER_DATA_DIR: join(home, 'oc') });
const op = name => import(pathToFileURL(resolve(process.argv[2], 'lib/opencode', name + '.js')).href);
const { createMachineProvider, machineProviderCreate, RolledBackProviderCreation, RemovedProviderCreation } = await op('machine-provider-create');
const { configureOpenCodeCredentials } = await op('auth');
const { machineProviderLabels } = await op('machine-provider-labels');
const { removeProviderConfig } = await op('providers');
const providerID = 'test-fixture';
const baseURL = 'https://fixture.invalid';
const body = machineProviderCreate.parse({ providerID, attempt: randomUUID(), key: 'dummy', hasCredential: true, scope: 'user', config: {
  name: 'Local', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL }, models: { chat: { name: 'Chat' } },
} });
assert.equal(machineProviderCreate.safeParse({ ...body, key: '{env:NO}' }).success, false);
const accounts = [];
configureOpenCodeCredentials({ list: async () => accounts });
const cause = new Error('test failure');
const client = { integration: { list: async () => ({ data: [] }), connect: { key: async () => { throw cause; } } } };
const create = () => createMachineProvider(body, client, null);
const first = create();
assert.equal(await create(), false);
await assert.rejects(first, error => error instanceof RolledBackProviderCreation && error.cause === cause);
assert.equal(machineProviderLabels(providerID, null), null);
await assert.rejects(create(), RemovedProviderCreation);
body.attempt = randomUUID();
let calls = 0;
client.integration.connect.key = async input => {
  assert.deepEqual(input, { integrationID: providerID, key: 'dummy' });
  if (++calls === 1) throw new Error('integration not found');
  accounts.push({ id: 'cred_fixture', integrationID: providerID, active: true, value: { type: 'key', key: input.key } });
};
assert.equal(await create(), true);
assert.equal(await create(), true);
assert.equal(calls, 2);
assert.equal(await createMachineProvider({ ...body, key: 'other' }, client, null), false);
assert.equal(removeProviderConfig(providerID, null), true);
accounts.length = 0;
await assert.rejects(create(), RemovedProviderCreation);
console.log('provider creation, concurrency, retry, receipt identity and rollback passed');
