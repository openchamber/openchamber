import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const ssh = await load('git/ssh-host-alias');
const review = await load('source-control/review-position');
const home = await mkdtemp(join(tmpdir(), 'git-alias-'));
const seen = [];
try {
  const configFile = join(home, 'ssh_config');
  await writeFile(configFile, 'Host test-alias\n  HostName Example.invalid\n');
  const resolveName = ssh.createSshHostResolver({ configFile });
  assert.equal(await ssh.sshHostNameOf('test-alias', 'git', resolveName), 'example.invalid');
  const remote = { hostname: 'example.invalid' };
  const cached = ssh.createSshHostResolver({ read: (host, user) => { seen.push([host, user]); return remote; } });
  const matches = await Promise.all([cached('A', 'git'), cached('a', 'git')]);
  assert.equal(seen.length, 1);
  assert.equal(matches[0], remote);
  assert.equal(matches[1], remote);
  const url = { displayUrl: 'git@a:repo' };
  const keep = { fetch: url, push: { displayUrl: 'other@a:repo' } };
  const enriched = await ssh.withSshHostNames({ remotes: [keep, { fetch: url, push: url }] }, async () => remote.hostname);
  assert.equal(enriched.remotes[0], keep);
  seen.push(enriched.remotes[1], [...await ssh.sshRemoteUrlsReaching(['git@a:repo', 'ssh://git@A/repo', 'https://a/repo'],
    remote.hostname, async (host, name, user) => host === 'a' && name === remote.hostname && user === 'git')]);
  const error = new Error('marker');
  const fail = msg => { seen.push(msg); throw error; };
  const routes = review.reviewDraftEntries({ commentText: (body, required) => { assert.equal(required, true); return body; }, fail });
  const context = { target: { headSha: 'test', number: 2 } };
  const input = { path: 'test', line: 5, side: 'new', startLine: 3, body: 'ok', commentId: 7 };
  for (const route of Object.values(routes)) seen.push(route.kind, route.normalize(input, context));
  assert.throws(() => review.reviewCommentPosition({ ...input, startLine: 5 }, fail), e => e === error);
  const patch = '@@ -1,2 +3,2 @@\n-removed\n+added\n same\n';
  for (const [side, line] of [['old', 1], ['new', 3], ['new', 4], ['new', 5]]) seen.push(review.pairedDiffLine(patch, side, line));
  console.log(JSON.stringify(seen));
} finally {
  await rm(home, { recursive: true, force: true });
}
