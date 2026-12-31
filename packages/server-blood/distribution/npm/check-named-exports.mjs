import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCrockford } from '@openchamber/web/server/vendor/account-core/bytes.js';
import { isProxiedByEnv, withOutboundProxyFromEnv } from '@openchamber/web/server/lib/outbound-proxy.js';
import { isSquadSession, sessionOwnerId, sessionWalkLink } from '@openchamber/web/server/lib/session-lineage.js';
import { hasExactKeys } from '@openchamber/web/server/lib/shared/guards.js';
import { hasExactKeys as direct } from '@openchamber/web/server/lib/shared/object-guards.js';
import { requestFailureMessage } from '@openchamber/web/server/lib/quota/utils/index.js';
import { parseNodeProbe } from '@openchamber/web/server/lib/opencode/bundled-opencode-server.js';
import { parseMdContent } from '@openchamber/web/server/lib/opencode/markdown-files.js';
import { selectClientModels, selectModelsMetadataJson } from '@openchamber/web/server/lib/opencode/models-metadata.js';
import { BUN_OUTDATED } from '@openchamber/web/server/lib/nodes/errors.js';
import { createEnvironmentStore, SecretExistsError } from '@openchamber/web/server/lib/environment/store.js';
import { MAX_SECRET_VALUE_LENGTH, isSecretName, isSecretValue } from '@openchamber/web/server/lib/environment/variables.js';

assert.equal(readCrockford(' io-L '), '101');
const env = { HTTP_PROXY: 'http://localhost:8000', NO_PROXY: 'direct.invalid' };
assert(isProxiedByEnv(new URL('https://example.invalid'), env));
assert(!isProxiedByEnv(new URL('https://direct.invalid'), env));
await assert.rejects(withOutboundProxyFromEnv(async () => { throw new Error('test failure'); }), /test failure/);

const child = { id: 'child', metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool', parentID: 'owner' } } };
assert(isSquadSession(child));
assert.equal(sessionOwnerId(child), 'owner');
assert.equal(sessionWalkLink(child, 'other'), undefined);
assert.deepEqual(sessionWalkLink(child, 'child'), { id: 'owner', viaWorkflowLink: true });
assert(hasExactKeys(child, ['id'], ['metadata']));
assert(!direct(child, ['id']));
assert.equal(requestFailureMessage(new DOMException('', 'AbortError'), AbortSignal.abort()), 'Request timed out');
assert.deepEqual(parseNodeProbe('bun|function'), { version: null, float16Array: true });
assert.deepEqual(parseNodeProbe('22.0.0|undefined'), { version: '22.0.0', float16Array: false });
assert.deepEqual(parseMdContent('\ufeff---\r\nkey: value\r\n---\r\nBody', 'test.md'), { frontmatter: { key: 'value' }, body: 'Body' });
assert.equal(BUN_OUTDATED, 'bun_outdated');

const catalog = { first: { id: 'Alias', models: { a: {} } }, second: { models: { b: {}, c: {} } } };
const selection = { providers: [' alias '], models: ['b'] };
const partial = { '*partial*': true, first: catalog.first, second: { models: { b: {} } } };
assert.deepEqual(selectClientModels(catalog, selection), partial);
assert.deepEqual(JSON.parse(selectModelsMetadataJson(JSON.stringify(catalog), selection)), partial);
assert.deepEqual(JSON.parse(selectModelsMetadataJson('{}', selection)), { '*partial*': true });

assert.equal(MAX_SECRET_VALUE_LENGTH, 16_000);
assert(isSecretName('A'.repeat(64)));
assert(!isSecretName('A'.repeat(65)));
assert(isSecretValue('a'.repeat(MAX_SECRET_VALUE_LENGTH)));
assert(!isSecretValue('a'.repeat(MAX_SECRET_VALUE_LENGTH + 1)));
assert(!isSecretValue('a\0b'));
const directory = await mkdtemp(join(tmpdir(), 'oc-environment-consumer-'));
try {
  const store = createEnvironmentStore({ filePath: join(directory, 'env.json') });
  await store.updateUser({ secrets: { SAMPLE: 'first' } });
  await assert.rejects(store.updateUser({ onlyNewSecrets: true, secrets: { SAMPLE: 'second' } }), SecretExistsError);
  assert.equal(store.userSecrets().SAMPLE, 'first');
} finally {
  await rm(directory, { recursive: true, force: true });
}
