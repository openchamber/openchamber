import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve(process.argv[2], 'lib/gitea/index.js'));
const api = require('./references.js');
const calls = [];
const target = { number: 12, html_url: 'https://forge.invalid/pulls/12#overview', repository: { full_name: 'org/app' } };
const client = {
  async page(path, query, options) {
    calls.push([path, query, options]);
    if (path.endsWith('/commits')) return { items: [{ sha: 'a' }, null, { sha: 'b' }], hasMore: true };
    if (options.page === 4) throw new Error('partial');
    if (options.page === 1) return {
      items: [{ type: 'issue_ref', ref_issue: target, created_at: '2026-03-01' }], hasMore: true, total: 210,
    };
    return { items: [
      { type: 'comment_ref', ref_issue: target, ref_comment: { created_at: '2025-03-01', user: { login: 'test' } } },
      { type: 'issue_ref', ref_issue: { number: 11, html_url: 'other' } },
    ] };
  },
};
const base = { issue: 10 };
const result = await api.withIssueReferences(client, '/repo', base, 10);
assert.notEqual(result, base);
assert.equal(result.references.length, 2);
assert.equal(result.references[1].author.login, 'test');
assert.equal(result.references[1].kind, 'pull');
const commits = await api.readTimelineCommits(client, '/repo', 12);
assert.deepEqual(commits.items.map(item => item.sha), ['b', 'a']);
assert.equal(commits.complete, false);
console.log(JSON.stringify({ result, commits, calls }));
