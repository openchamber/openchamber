import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
const api = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/cloudflare-tunnel.js'))
  : '@openchamber/web/server/lib/cloudflare-tunnel.js');
const dir = await mkdtemp(path.join(tmpdir(), 'tunnel-process-'));
const previous = process.env.PATH;
const temp = process.env.TMPDIR;
try {
  const configPath = path.join(dir, 'config.yaml');
  await writeFile(configPath, 'ingress:\n  - hostname: "*.test"\n  - hostname: "https://Local.test/path"\n');
  assert.equal(api.inspectManagedLocalCloudflareConfig({ configPath }).resolvedHostname, 'local.test');
  assert.equal(api.normalizeCloudflareTunnelHostname(' * '), null);
  const command = path.join(dir, 'cloudflared');
  await writeFile(command, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('fixture'); process.exit(); }
if (process.env.CF_TELEMETRY_DISABLE !== '1') process.exit(2);
const file = args.indexOf('--token-file');
if (file >= 0 && ((fs.statSync(args[file+1]).mode & 0o777) !== 0o600 || fs.readFileSync(args[file+1], 'utf8') !== 'fixture')) process.exit(3);
process.on('SIGINT', () => { fs.appendFileSync(process.env.TMPDIR + '/interrupts', 'i'); process.exit(); });
console.log(args.includes('--url') ? 'https://fixture.trycloudflare.com' : 'Registered tunnel connection');
setInterval(() => {}, 1000);
`, { mode: 0o700 });
  process.env.PATH = dir;
  process.env.TMPDIR = dir;
  const result = [];
  for (const start of [
    () => api.startCloudflareManagedLocalTunnel({ configPath }),
    () => api.startCloudflareManagedRemoteTunnel({ token: 'fixture', hostname: 'Remote.test' }),
    () => api.startCloudflareQuickTunnel({ originUrl: 'http://127.0.0.1' }),
  ]) {
    const child = await start();
    result.push([child.mode, child.getPublicUrl()]);
    child.stop();
  }
  for (let i = 0; i < 100; i++) {
    if ((await readFile(path.join(dir, 'interrupts'), 'utf8').catch(() => '')).length === 3 &&
      !(await readdir(dir)).some(name => name.startsWith('openchamber-cf-'))) break;
    await sleep(20);
  }
  assert.equal(await readFile(path.join(dir, 'interrupts'), 'utf8'), 'iii');
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('openchamber-cf-')), []);
  await writeFile(configPath, 'ingress: [');
  assert.match(api.inspectManagedLocalCloudflareConfig({ configPath }).error, /invalid/);
  console.log(JSON.stringify(result));
} finally {
  process.env.PATH = previous;
  if (temp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = temp;
  await rm(dir, { recursive: true, force: true });
}
