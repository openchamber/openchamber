import type { Json, Scene, Step } from '../types.ts';
import { get, post, sh } from './steps.ts';
import { cancel, coords, execute, fetchPlan, origin, readOp, wrongSha } from './network-plans.ts';
import { look, wt } from './network-worktrees.ts';
import { cloneWith, lookCloned } from './network-clone-scenes.ts';

const LAB_ACCOUNT = 'occred:v1:gitlab:a237ff4c-c197-4a22-a2f3-63923711e6da:r1';
const saveLogin = `origin=http://127.0.0.1:$(cat /p/http-remote.port); umask 077; cat > /p/data/source-control-auth.json <<LOGIN
{"version":2,"providers":{"gitlab":{"instances":{"$origin":{"activeCredentialId":"${LAB_ACCOUNT}","credentials":[{"credentialId":"${LAB_ACCOUNT}","revision":1,"providerUserId":"$origin#41","token":"parity-token-0001","user":{"id":41,"login":"parity","name":"Parity","email":"parity@example.invalid"},"source":"pat","scope":"","status":"valid"}],"cliDisabled":false,"cliActive":false}}}}}
LOGIN`;
const saveBinding = `/usr/bin/node - <<'BIND'
const fs = require('fs');
const file = '/p/data/source-control-bindings.json';
const text = (value) => Buffer.from(value).toString('base64url');
const origin = new URL('{{url}}').origin;
const store = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { version: 2, repositories: {} };
const end = { displayUrl: '{{url}}', fingerprint: '{{fp}}' };
const credentialId = ['ocgit:v2:https:gitlab', text(origin), text('${LAB_ACCOUNT}'), 1, text(origin + '#41')].join(':');
store.repositories['{{rid}}'] = { revision: 1, binding: { providers: [], auxiliary: [], state: 'bound', configRevision: '{{cfg}}',
  remotes: [{ name: 'REMOTE', fetch: end, push: end, mode: 'managed', readiness: 'ready', credentialId }], repositoryId: '{{rid}}', revision: 1 } };
fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\\n', { mode: 0o600 });
BIND`;
const lab = (remote = 'origin'): Step[] => [
  ...coords(),
  sh(saveLogin),
  sh(saveBinding.replace('REMOTE', remote)),
];
const labPlan = (operation: string, extra: Record<string, Json>): Step => post('/api/git/network-operations', {
  operation, directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed', ...extra,
}, {}, { keep: { id: 'operationId' } });
const labFetch = labPlan('fetch', { sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' });
const labPull = labPlan('pull', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main' });
const labPush = (extra: Record<string, Json> = {}): Step => labPlan('push', { sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', ...extra });
const labSync = post('/api/git/network-operations', {
  operation: 'sync', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}',
  fetch: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main', transportMode: 'managed' },
  pull: { destinationRef: 'refs/heads/main' },
  push: { remote: origin, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'managed' },
}, {}, { keep: { id: 'operationId' } });
const saveFork = (revision = 1, folder = '{{repo}}') => sh(`/usr/bin/node - <<'FORK'
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const git = (...args) => execFileSync('git', ['-C', '${folder}', ...args], { encoding: 'utf8' }).trim();
const gitDirectory = fs.realpathSync(git('rev-parse', '--absolute-git-dir'));
const stat = fs.statSync(gitDirectory);
const worktreeId = 'worktree_' + crypto.createHash('sha256').update(['{{rid}}', gitDirectory, stat.dev, stat.ino].join(String.fromCharCode(0))).digest('base64url');
const provenance = { kind: 'contributor-fork', remoteName: 'origin', endpointFingerprint: '{{fp}}', sourceSha: git('rev-parse', 'HEAD'), sourceRef: 'refs/heads/main',
  sourceProjectId: 'project-source', targetProjectId: 'project-target', provider: 'gitlab', instance: new URL('{{url}}').origin, accountId: '${LAB_ACCOUNT}',
  bindingRevision: 1, primaryRemote: 'origin', projectId: 'project-one', setupCommand: '' };
const record = { worktreeId, repositoryId: '{{rid}}', revision: ${revision}, gitDirectory, provenance };
fs.writeFileSync('/p/data/git-contributor-provenance.json', JSON.stringify({ version: 1, records: [record] }, null, 2) + String.fromCharCode(10), { mode: 0o600 });
FORK`);
const forgetFork = sh('rm -f /p/data/git-contributor-provenance.json');
const pick = (destinationRef = 'refs/heads/topic', directory = '{{repo}}'): Step => post('/api/git/contributor-destinations', {
  directory, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', provenanceRevision: 1, remote: origin,
  sourceRef: 'refs/heads/main', destinationRef, transportMode: 'managed',
}, {}, { keep: { pick: 'selectionId' } });
const ahead = sh('echo mine > mine.txt; git add mine.txt; git commit -qm mine');
const behind = sh('git clone -q "{{root}}/remote.git" "{{root}}/other" && cd "{{root}}/other" && echo theirs > theirs.txt && git add theirs.txt && git commit -qm theirs && git push -q origin HEAD:main; cd "{{root}}" && rm -rf other');
const pointer = sh('printf "version https://git-lfs.github.com/spec/v1\\noid sha256:%064d\\nsize 12\\n" 7 > big.bin; git add big.bin; git commit -qm pointer');
const labScene = (id: string, ...steps: Step[]): Scene => ({ id: `net_lab_${id}`, repo: 'net_http_auth', steps: [...lab(), ...steps, look] });

export const networkLabScenes: Scene[] = [
  labScene('fetch', behind, labFetch, execute(), readOp()),
  labScene('fetch_whole', behind, labPlan('fetch', { fetchScope: 'remote' }), execute()),
  labScene('pull', ahead, behind, labPull, execute(), readOp()),
  labScene('pull_conflict', sh('echo a > same.txt; git add same.txt; git commit -qm a'), sh('git clone -q "{{root}}/remote.git" "{{root}}/other" && cd "{{root}}/other" && echo b > same.txt && git add same.txt && git commit -qm b && git push -q origin HEAD:main; cd "{{root}}" && rm -rf other'), labPull, execute()),
  labScene('push', ahead, labPush(), execute(), readOp()),
  labScene('push_upstream', sh('git checkout -qb topic'), ahead, labPlan('push', { sourceRef: 'refs/heads/topic', destinationRef: 'refs/heads/topic', configureUpstream: true }), execute(), sh('git config --list --local | sort')),
  labScene('push_behind', ahead, behind, labPush(), execute()),
  labScene('push_lease', ahead, behind, labPush({ forceWithLease: { expectedRemoteSha: wrongSha } }), execute()),
  labScene('push_pointer', pointer, labPush(), execute(), readOp()),
  labScene('push_pointer_gone', pointer, sh('git rm -q big.bin; git commit -qm gone'), labPush(), execute()),
  labScene('delete', sh('git push -q "{{root}}/remote.git" HEAD:refs/heads/extra'), labPlan('delete-remote-branch', { destinationRef: 'refs/heads/extra' }), execute(), labPlan('delete-remote-branch', { destinationRef: 'refs/heads/main' }), execute()),
  labScene('sync', ahead, behind, labSync, execute(), readOp()),
  labScene('sync_pointer', pointer, labSync, execute(), readOp()),
  labScene('rewrites', sh('git config url.http://127.0.0.1:1/.insteadOf http://nowhere/'), labFetch, execute()),
  labScene('hooks', ahead, sh('printf "#!/bin/sh\\necho ran >> hook.log; exit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'), labPush(), execute(), sh('cat hook.log 2>&1')),
  labScene('forgotten', labFetch, sh('rm /p/data/source-control-auth.json'), execute(), labFetch),
  labScene('mode', fetchPlan({ bindingRevision: 1 }), labPlan('fetch', { transportMode: 'anonymous', sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' })),
  labScene('worktree', behind, sh('git worktree add -q wt -b side'),
    post('/api/git/network-operations', { operation: 'fetch', directory: wt, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed', sourceRef: 'refs/heads/main', destinationRef: 'refs/remotes/origin/main' }, {}, { keep: { id: 'operationId' } }), execute()),
  labScene('refresh', behind, post('/api/git/remote-refresh', { directory: '{{repo}}' }), post('/api/git/fetch', {}, { directory: '{{repo}}' }), post('/api/git/push', {}, { directory: '{{repo}}' })),
  labScene('clone', cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'managed', credentialAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT } }), sh('true')),
  labScene('clone_run', { ...cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'managed', credentialAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT }, providerAccount: { provider: 'gitlab', instance: '{{url_origin}}', accountId: LAB_ACCOUNT } }), keep: { id: 'operationId' } }, execute(), readOp(), lookCloned),
  labScene('unused_login', labFetch, sh('sleep 0.1'), cancel(), execute()),
];

const forkScene = (id: string, ...steps: Step[]): Scene => labScene(`fork_${id}`, ahead, saveFork(), ...steps, forgetFork);
const forkPush = (extra: Record<string, Json> = {}): Step => labPush({ destinationRef: 'refs/heads/topic', destinationSelectionId: '{{pick}}', ...extra });

export const networkForkScenes: Scene[] = [
  forkScene('offers', get('/api/git/contributor-destinations', { directory: '{{repo}}' })),
  forkScene('push', pick(), forkPush(), execute(), readOp(), forkPush()),
  forkScene('push_elsewhere', pick(), forkPush({ destinationRef: 'refs/heads/other' }), forkPush({ destinationSelectionId: 'git_destination_none' }), forkPush({ destinationSelectionId: 5 }), forkPush()),
  forkScene('push_moved', pick(), ahead, sh('echo more >> mine.txt; git commit -qam more'), forkPush()),
  forkScene('pick_wrong', pick('refs/remotes/origin/topic'), pick('refs/tags/one'), labPush(), labPlan('push', { transportMode: 'system', sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic' })),
  forkScene('fetch', behind, labFetch, execute(), readOp()),
  forkScene('pull', behind, labPull, execute()),
  forkScene('changed', pick(), forkPush(), saveFork(2), execute()),
  forkScene('forgotten', pick(), forkPush(), forgetFork, execute()),
  labScene('fork_worktree', sh('git worktree add -q wt -b side'), saveFork(1, '{{repo}}/wt'), pick('refs/heads/topic', wt),
    post('/api/git/network-operations', { operation: 'push', directory: wt, repositoryId: '{{rid}}', bindingRevision: 1, configRevision: '{{cfg}}', remote: origin, transportMode: 'managed',
      sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/topic', destinationSelectionId: '{{pick}}' }, {}, { keep: { id: 'operationId' } }), execute(), forgetFork),
];
