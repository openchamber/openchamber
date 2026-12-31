import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/tunnels', `${name}.js`))
  : `@openchamber/web/server/lib/tunnels/${name}.js`);
const { TunnelServiceError } = await load('types');
const output = [];
for (const name of ['Ngrok', 'Tailscale']) {
  const id = name.toLowerCase();
  const api = await load(`providers/${id}`);
  const provider = api[`create${name}TunnelProvider`]();
  assert.equal(provider.capabilities, api[`${id}TunnelProviderCapabilities`]);
  await assert.rejects(provider.start({ mode: 'invalid' }), error =>
    error instanceof TunnelServiceError && error.code === (id === 'ngrok' ? 'mode_unsupported' : 'startup_failed'));
  const { modes } = await provider.diagnose();
  assert.ok(modes.length && modes.every(mode => !mode.ready && mode.summary.failures === 1));
  if (id === 'tailscale') assert.equal(provider.capabilities.modes[0].httpsPorts, provider.capabilities.modes[1].httpsPorts);
  output.push([provider.capabilities, modes]);
}
console.log(JSON.stringify(output));
