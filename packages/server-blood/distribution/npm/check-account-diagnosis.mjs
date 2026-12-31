import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/tunnels', `${name}.js`))
  : `@openchamber/web/server/lib/tunnels/${name}.js`);
const { createCloudflareTunnelProvider, cloudflareTunnelProviderCapabilities } = await load('providers/cloudflare');
const { TunnelServiceError } = await load('types');
const provider = createCloudflareTunnelProvider();
assert.equal(provider.capabilities, cloudflareTunnelProviderCapabilities);
await assert.rejects(provider.start({ mode: 'quick' }), TunnelServiceError);
const results = [];
for (const options of [{}, { token: 'bad input', tokenProvided: true }, { hostnameProvided: true, hostname: 'EXAMPLE.test' }]) {
  const { modes } = await provider.diagnose({ mode: ' Managed-Remote ', hasSavedManagedRemoteProfile: true, ...options });
  assert.equal(modes.length, 1);
  assert.equal(modes[0].blockers.length, results.length === 0 ? 0 : results.length === 1 ? 2 : 1);
  results.push(modes[0]);
}
console.log(JSON.stringify([provider.capabilities, results]));
