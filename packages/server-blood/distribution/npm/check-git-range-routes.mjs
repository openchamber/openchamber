import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { registerGitRangeRoutes } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/range-routes.js')));
const handlers = new Map();
const add = (path, handler) => handlers.set(path.slice('/api/git/'.length), handler);
const trace = [];
const api = {
  getRangeDiff: (...args) => args,
  getRangeFiles: (...args) => args,
  getRangeFileVersions: (...args) => args,
  getBranchBase: (...args) => args,
  getBlame() { throw Object.assign(new Error('missing'), { code: 'path_not_found' }); },
  async refreshRemoteRef(directory, ref, { fetchBranch, force }) {
    const updated = await fetchBranch(directory, { remote: 'origin', branch: 'main', fullRef: 'refs/remotes/origin/main' });
    return { ref, force, updated };
  },
};
registerGitRangeRoutes({ get: add, post: add }, async () => api, {
  async getSourceControlBinding() {
    return {
      revision: 3, binding: { remotes: [{ name: 'origin', mode: 'system' }] },
      repository: { repositoryId: 'repo', configRevision: 'rev', remotes: [
        { name: 'origin', fetch: { displayUrl: 'https://example.invalid/repo', fingerprint: 'hash' } },
      ] },
    };
  },
  networkOperations: {
    async plan(input) { trace.push(input); return { operationId: 'planned' }; },
    async execute(id) { assert.equal(id, 'planned'); return { state: 'succeeded' }; },
  },
});
assert.equal(handlers.size, 7);
async function request(path, query, body) {
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(value) { trace.push([this.code, value]); },
  };
  await handlers.get(path)({ query, body }, res);
  return res.code;
}
for (const path of handlers.keys()) assert.equal(await request(path, {}), 400);
const query = { directory: [' ', ' repo '], path: 'file', base: 'a', head: 'b', branch: ' main ', includeWorkingTree: 'true' };
assert.equal(await request('blame', query), 404);
assert.equal(await request('range-diff', query), 400);
await request('range-diff', { ...query, directory: 'repo', context: '0' });
for (const path of ['branch-base', 'range-files', 'range-file-versions']) await request(path, query);
await request('refresh-remote-ref', query, { ref: 'origin/main', force: true });
assert.equal(trace.at(-1)[1].updated, true);
console.log(JSON.stringify(trace));
