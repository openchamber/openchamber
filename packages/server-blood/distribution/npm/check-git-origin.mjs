import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = resolve(process.argv[2], 'build/server/lib/source-control/ssh-url.js');
const api = await import(pathToFileURL(file));
const results = [];
for (const value of ['git@Host.', 'host:00022', 'host:65535', 'host:65536', 'git@[::1]:42',
  'ssh://git@host:2222/', 'ssh://host:0', 'ssh://host/a', 'ssh://u:p@host', '[abc]', '', null]) {
  results.push(api.parseSshUrl(value));
  try { results.push(api.normalizeSshUrl(value, { label: 'GitLab' })); } catch (error) { results.push(error.message); }
}
const knownSshHosts = [{ instance: 'https://one', sshUrl: 'git@host:2222' }];
assert.equal(api.ownedSshInstance({ host: 'HOST.', sshPort: 2222, knownSshHosts }), 'https://one');
assert.equal(api.ownedSshInstance({ host: 'HOST.', sshPort: 2222, port: 443, knownSshHosts }), null);
console.log(JSON.stringify(results));
