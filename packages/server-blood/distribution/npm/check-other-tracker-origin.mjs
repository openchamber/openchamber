import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const api = await import(pathToFileURL(resolve(root, 'lib/trackers/session-origin.js')));
  const hosts = ['localhost', 'host', 'host.lan.', 'example.com', 'foo.localhost', 'home.home.arpa',
    '127.1', '0x7f000001', '100.63.0.1', '100.64.0.1', '100.127.0.1', '100.128.0.1', '172.31.255.255',
    '172.32.0.1', '169.254.1.1', '[::1]', '[::]', '[::ffff:8.8.8.8]', '[2001:db8::1]', '[fe80::a]', '[fc00::1]'];
  const cases = [...hosts.map(host => `https://${host}`), 'https://user@example.com', 'https://example.com/a',
    'http://example.com?query', 'https://example.com#fragment', 'not a URL', ' https://EXAMPLE.COM:443/ '];
  const origins = cases.map(value => [api.readSessionOrigin(value), api.isPublicSessionOrigin(value),
    api.buildSessionOpenUrl(' a/b ', value), api.buildSessionStatusComment({ kind: 'bad', sessionUrl: value })]);
  const url = 'https://host.example.net';
  const tunnel = () => ({ url, provider: 'tailscale', mode: 'serve' });
  const resolver = api.createServerPublicOriginResolver({ env: {}, getActiveTunnel: tunnel,
    readSettings: async () => ({ publicOrigin: 'https://stored.example' }) });
  const effective = await api.resolveEffectiveSessionOrigin(url, resolver, tunnel);
  assert.equal(effective, 'https://stored.example');
  assert.equal(await api.resolveEffectiveSessionOrigin(url, async () => url, tunnel), '');
  assert.equal(await api.resolveEffectiveSessionOrigin('http://localhost', async () => { throw new Error(); }), 'http://localhost');
  return origins;
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Public origins, private hosts, tailnet-only exclusion, fallback and tracker comments match');
