import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/change-request-worktree.js')));
const out = [];
const project = { id: 'p', owner: 'org', name: 'app' };
const remote = (name, displayUrl) => ({ name, fetch: { displayUrl, fingerprint: name }, push: { displayUrl } });
const remotes = [remote('upstream', 'https://forge.invalid:9000/org/app'), remote('origin', 'git@forge.invalid:org/app'),
  remote('other', 'ssh://git@secondary.invalid:2222/org/app')];
const providers = ['forge', 'secondary'].map(id => ({ id, label: id.toUpperCase(), instance: { defaultInstances: [] } }));
let bound = [];
let current;
const options = {
  readBinding: async () => ({ revision: 3, repository: { repositoryId: 'repo', remotes }, binding: { providers: bound } }),
  providers: {
    list: () => providers,
    implementation: async id => ({ auth: {
      listInstances: async () => [`${id}.invalid`],
      ownsHost(input) {
        out.push(input);
        return input.knownInstances.includes(input.host) ? `https://${input.host}` : null;
      },
    } }),
  },
  readCurrentAccountId: async identity => { out.push(identity); return 'account'; },
  readChangeRequestHead: async ({ context }) => {
    current = context;
    return { project, headSha: 'sha', headOwner: 'Example', headBranch: 'feature' };
  },
};
const read = api.createReadContexts(options);
const source = api.createChangeRequestWorktreeSource(options);
const contexts = await read('/project');
assert.deepEqual(contexts.map(c => c.primaryRemote), ['origin', 'other']);
out.push(contexts);
const result = await source({ directory: '/project', number: 42 });
assert.equal(result.sourceRequest.context, current);
assert.equal(result.sourceRequest.project, project);
out.push(result);
bound = contexts.map(c => ({ ...c, readiness: 'ready', endpoint: { fingerprint: 'changed' } }));
await assert.rejects(source({ directory: '/project', number: 42 }), error => {
  out.push(error.message, error.code, error.status);
  return error.status === 409;
});
bound[0].readiness = 'account-unavailable';
bound[1].endpoint.fingerprint = 'other';
out.push(await read('/project'));
console.log(JSON.stringify(out));
