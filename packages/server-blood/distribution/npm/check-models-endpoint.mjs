import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = mkdtempSync(join(tmpdir(), 'endpoint-check-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), OPENCHAMBER_DATA_DIR: join(home, 'oc') });
const op = name => import(pathToFileURL(resolve(process.argv[2], 'lib/opencode', name + '.js')).href);
const { changeMachineProviderEndpoint, machineProviderConfigPaths, endpointEdit, isMachineEndpointChanging } = await op('machine-provider-endpoint');
const { removeMachineProvider } = await op('machine-provider-removal');
const { configureOpenCodeCredentials } = await op('auth');
const { machineProviderLabels } = await op('machine-provider-labels');
const { removeProviderConfig } = await op('providers');
const file = (await op('websearch-config')).setWarmingEnabled(true).path;
const providerID = 'local';
const original = { name: 'Local', settings: { baseURL: 'https://old.invalid' }, models: { chat: { name: 'Chat', limit: { output: 100 } } } };
const save = () => writeFileSync(file, JSON.stringify({ providers: { local: original } }));
save();
const read = () => JSON.parse(readFileSync(file, 'utf8')).providers.local;
const events = [];
const client = {
  project: { list: async input => { assert.deepEqual(input, { archived: true }); return []; } },
  config: { get: async () => [{ type: 'document', path: file, info: { providers: { local: original } } }] },
  provider: { get: async () => ({ data: read() }) },
  integration: { list: async () => ({ data: [{ id: 'local', methods: [{ type: 'key' }], connections: [{ type: 'credential', id: 'first' }] }] }),
    connect: { key: async input => events.push(input) } },
  credential: { remove: async input => events.push(input) },
};
assert.ok((await machineProviderConfigPaths(client, [], null)).has(file));
const edit = endpointEdit.parse({ providerID, baseURL: 'https://new.invalid', key: 'dummy', attempt: randomUUID(), version: machineProviderLabels(providerID, null).version });
const change = () => changeMachineProviderEndpoint(edit, null, client, []);
const changing = change();
assert.equal(isMachineEndpointChanging(providerID), true);
assert.equal(await change(), 'changed');
assert.equal(await changing, 'saved');
assert.equal(isMachineEndpointChanging(providerID), false);
assert.equal(await change(), 'changed');
assert.deepEqual(events, [{ credentialID: 'first' }, { integrationID: 'local', key: 'dummy' }]);
assert.equal(read().settings.baseURL, edit.baseURL);
assert.equal(read().models.chat.limit.output, 100);
save();
client.credential.remove = async () => { throw new Error('offline'); };
assert.equal(await change(), 'interrupted');
assert.deepEqual(read(), original);
const remove = () => removeMachineProvider(providerID, null, () => removeProviderConfig(providerID, null), async () => new Set([file]));
assert.equal((await remove()).status, 503);
const list = async () => [{ integrationID: providerID, id: 'first' }, { integrationID: 'other', id: 'second' }];
configureOpenCodeCredentials({ list, remove: async () => { throw new Error('failed'); } });
assert.equal((await remove()).status, 409);
assert.deepEqual(read(), original);
const removed = [];
configureOpenCodeCredentials({ list, remove: async id => removed.push(id) });
assert.equal(await remove(), null);
assert.deepEqual(removed, ['first']);
assert.equal(machineProviderLabels(providerID, null), null);
console.log('endpoint changes, credential ordering, failed cleanup restoration and removal passed');
