import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/nodes/policy.js';
const installed = await import(pathToFileURL(require.resolve(`@openchamber/web/server/${path}`)));
const upstream = await import(pathToFileURL(resolve(reference, path)));
const sets = ['HOST_ONLY_ROUTES', 'READ_ONLY_ROUTES', 'REFUSED_ACROSS_BOUNDARY_ROUTES', 'LOCAL_DESKTOP_ROUTES'];
for (const key of sets) {
  assert(Object.isFrozen(installed[key]));
  assert.deepEqual(installed[key], upstream[key]);
}
const paths = [...sets.flatMap(key => upstream[key].map(item => item.slice(5) + '/child')),
  'openchamber/node/agent-action', 'openchamber/node/workflow-agent', 'openchamber/node/update-install',
  'config/plugins/file/test/enabled', 'config/plugins/file/test', 'config/mcp/abc', 'config', 'provider/desk/source',
  'browser-control/uploads/test', 'provider/desk/disabled', 'provider/desk/auth', 'provider/create/machine',
  'routing/token', 'integration/provider/connect/key', 'credential/key', 'credential/key/activate',
  'quota/test', 'quota/credentials', 'quota/test/gift-reset/use', 'quota/test/limit-resets', 'quota/test/limit-reset/use'];
const checks = ['classifyNodeRoute', 'machineReadPath', 'isMachineSignInRoute', 'isClassifierWrite', 'marksHubRoute',
  'isQuotaGiftReset', 'isQuotaLimitReset', 'machineUpdatePath', 'isPluginContentWrite', 'isMachineProviderSetup', 'isProviderToggle'];
try {
  for (const mode of ['0', '1']) {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = mode;
    for (const item of paths) {
      for (const method of ['GET', 'POST', 'DELETE', 'PUT', 'HEAD', 'PATCH']) {
        for (const check of checks) {
          const args = [method, `/api/${item}`];
          assert.deepEqual(installed[check](...args), upstream[check](...args), `${mode} ${check} ${args}`);
        }
      }
    }
    const refusal = installed.squadArtifactRefusal('lead.poolDetails', { artifactId: 'item' });
    assert.deepEqual(refusal, upstream.squadArtifactRefusal('lead.poolDetails', { artifactId: 'item' }));
    assert.equal(refusal?.status, mode === '1' ? 403 : undefined);
    assert.equal(installed.squadArtifactRefusal('lead.poolDetails', {}), null);
    assert.equal(installed.classifyNodeRoute('POST', '/api/openchamber/node/outbox'), installed.INTERNAL_NODE_REFUSAL);
  }
} finally { delete process.env.OPENCHAMBER_ENTERPRISE_MODE; }
console.log('Route families, internal refusal identity and enterprise attachment policy match');
