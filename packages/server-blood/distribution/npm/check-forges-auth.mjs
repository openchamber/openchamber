import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(resolve(process.argv[2], 'lib/gitlab/index.js'));
const auth = require('./device-flow.js');
const { GitLabRequestError } = require('./network.js');
const { getGlabTokenResult } = require('./glab-credential.js');
const { createGtCli } = require('../gitea/gt-cli.js');
const origin = 'https://gitlab.example';
const out = [];
const request = (status, payload) => async (url, init) => {
  out.push([url, init.method, init.body?.toString(), init.redirect]);
  return Response.json(url.endsWith('/version') ? { version: '17' } : payload, { status: url.endsWith('/version') ? 200 : status });
};
const options = { origin, clientId: 'offline', deviceCode: 'test', refreshToken: 'fixture' };
out.push(auth.defaultGitLabClientId('https://gitlab.com'));
for (const [status, payload] of [[404, {}], [401, { error: 'invalid_client' }], [200, {}], [429, {}]]) {
  try { out.push(await auth.probeGitLabAuth({ ...options, fetch: request(status, payload) })); }
  catch (error) {
    assert(error instanceof GitLabRequestError);
    out.push([error.kind, error.status, error.message]);
  }
}
const device = { device_code: 'test', user_code: 'offline', verification_uri: origin, interval: 3, expires_in: 60 };
assert.equal(await auth.startGitLabDeviceFlow({ ...options, fetch: async () => ({ status: 200, ok: true, json: async () => device }) }), device);
for (const [status, payload] of [[400, { error: 'slow_down' }], [401, { error: 'denied' }],
  [200, { access_token: 'fixture', refresh_token: 'next', expires_in: 60, scope: 'api' }]]) {
  out.push(await auth.exchangeGitLabDeviceCode({ ...options, fetch: request(status, payload) }));
  try { out.push(await auth.refreshGitLabAccessToken({ ...options, fetch: request(status, payload) })); }
  catch (error) {
    assert(error instanceof GitLabRequestError);
    out.push([error.kind, error.message, error.status]);
  }
}
for (const value of ['Token: test', 'Token found in keyring: ***', 'not authenticated with glab']) {
  out.push(await getGlabTokenResult(origin, { execFile: async (name, args, opts) => {
    out.push([name, args, opts.timeout, opts.windowsHide]);
    return args[0] === 'config' ? '' : { stderr: value };
  } }));
}
let now = 0;
let calls = 0;
const cli = createGtCli({
  now: () => now,
  execFile: async (name, args) => {
    out.push([name, args]);
    if (args[0] === 'auth') throw { code: 4, stderr: 'no active account on host' };
    if (++calls === 1) throw { code: 'ENOENT' };
    return { stdout: 'config\tfile\nhosts\tfixture.yml\n' };
  },
  readFile: async file => {
    assert.equal(file, 'fixture.yml');
    return 'hosts:\n  forge.example:\n    user: user\n  other.example:\n    user: bot\n    users:\n      bot:\n        auth_method: ssh\n';
  },
});
assert(Object.isFrozen(cli));
out.push(await cli.listInstances(), await cli.listInstances());
now = 60000;
out.push(await cli.listInstances(), await cli.listInstances(), await cli.tokenResult(origin));
assert.equal(calls, 2);
console.log(JSON.stringify(out));
