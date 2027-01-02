import type { Scene } from '../types.ts';
import { get, post, sh } from './steps.ts';
import { cancel, coords, execute, fetchPlan, origin, pullPlan, pushPlan, readOp, wrongSha } from './network-plans.ts';
import { coordsIn, look, pushSide, syncPlan, wt } from './network-worktrees.ts';

export const networkWorktreeScenes: Scene[] = [
  {
    id: 'net_linked_worktree',
    repo: 'net_http_diverged',
    steps: [
      sh('git worktree add -q -b side wt && cd wt && echo side > side.txt && git add side.txt && git commit -qm side'),
      ...coordsIn(wt),
      fetchPlan({ directory: wt }), execute(), readOp(),
      pushPlan({ directory: wt, sourceRef: 'refs/heads/side', destinationRef: 'refs/heads/side', configureUpstream: true }), execute(), readOp(),
      pullPlan({ directory: wt, destinationRef: 'refs/heads/side' }), execute(), readOp(),
      syncPlan(wt, 'side'), execute(), readOp(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/main' }, { directory: wt }),
      sh('cd wt && git log --oneline --decorate -4; git status --porcelain; git config --list --local | grep branch'),
    ],
  },
  {
    id: 'net_detached_head',
    repo: 'net_http_updated',
    steps: [
      sh('git checkout -q --detach'),
      ...coords(), fetchPlan(), execute(), pushPlan(), execute(), pullPlan(), syncPlan(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_more_settings',
    repo: 'net_http_diverged',
    steps: [
      sh('git config core.quotepath false; git config core.autocrlf input; git config http.postBuffer 1048576; git config pull.rebase false; git config remote.origin.prune true; git config remote.origin.tagOpt --tags; git config user.useConfigOnly true; git config commit.gpgsign false'),
      ...coords(), fetchPlan(), execute(), pullPlan(), execute(), readOp(), pushPlan(), execute(), look,
    ],
  },
  {
    id: 'net_push_address',
    repo: 'net_http_updated',
    steps: [
      sh('git config remote.origin.pushurl "$(git remote get-url origin | sed s/127.0.0.1/localhost/)"; echo more > more.txt; git add more.txt; git commit -qm more'),
      ...coords({ purl: 'remotes.0.push.displayUrl', pfp: 'remotes.0.push.fingerprint' }),
      fetchPlan(), execute(), pushPlan(), pushPlan({ remote: pushSide, destinationRef: 'refs/heads/more' }), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_rewritten_address',
    repo: 'net_http_updated',
    steps: [
      sh('url=$(git remote get-url origin); git config "url.${url%remote.git}.insteadOf" short:; git remote set-url origin short:remote.git'),
      ...coords(), fetchPlan(), execute(), readOp(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/feature' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_password_helper',
    repo: 'net_http_auth',
    steps: [
      sh('git config credential.helper \'!f() { test "$1" = get && printf "username=parity\\npassword=secret\\n"; }; f\''),
      ...coords(), fetchPlan(), execute(), readOp(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(),
      post('/api/git/refresh-remote-ref', { ref: 'origin/main' }, { directory: '{{repo}}' }), look,
    ],
  },
  {
    id: 'net_push_hook',
    repo: 'net_http_updated',
    steps: [
      sh('printf "#!/bin/sh\\necho remote: error: hook said no >&2\\nexit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'),
      ...coords(), pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(),
      sh('printf "#!/bin/sh\\necho plain words >&2\\nexit 1\\n" > .git/hooks/pre-push'),
      pushPlan({ destinationRef: 'refs/heads/more' }), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_sync_own_commits',
    repo: 'net_http_diverged',
    steps: [
      sh('git config user.name Parity; git config user.email parity@example.invalid; printf "#!/bin/sh\\necho ran >> ../hook.txt\\n" > .git/hooks/post-rewrite; chmod +x .git/hooks/post-rewrite'),
      ...coords(), syncPlan(), execute(), readOp(), execute(), look, sh('git ls-remote origin; ls ..'),
    ],
  },
  {
    id: 'net_sync_without_name',
    repo: 'net_http_diverged',
    steps: [
      sh('git config --unset user.name; git config --unset user.email; git config user.useConfigOnly true'),
      ...coords(), syncPlan(), execute(), readOp(), look,
    ],
  },
  {
    id: 'net_sync_dirty',
    repo: 'net_http_dirty',
    steps: [...coords(), syncPlan(), execute(), readOp(), look],
  },
  {
    id: 'net_sync_lease',
    repo: 'net_http_diverged',
    steps: [...coords(), syncPlan('{{repo}}', 'main', { forceWithLease: { expectedRemoteSha: wrongSha } }), execute(), readOp(), look],
  },
  {
    id: 'net_sync_push_refused',
    repo: 'net_http_diverged',
    steps: [
      sh('printf "#!/bin/sh\\nexit 1\\n" > .git/hooks/pre-push; chmod +x .git/hooks/pre-push'),
      ...coords(), syncPlan(), execute(), readOp(), cancel(), look,
    ],
  },
  {
    id: 'net_sync_cancel_planned',
    repo: 'net_http_ff',
    steps: [...coords(), syncPlan(), cancel(), readOp(), execute(), cancel()],
  },
  {
    id: 'net_sync_cancel_running',
    repo: 'net_http_slow',
    steps: [
      ...coords(), syncPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.5'), cancel(), { join: 'run' }, readOp(),
    ],
  },
  {
    id: 'net_execute_together',
    repo: 'net_http_slow',
    steps: [
      ...coords(), fetchPlan(),
      { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 0.3'), readOp(), execute(), { join: 'run' }, readOp(),
    ],
  },
  {
    id: 'net_extra_remotes',
    repo: 'net_http_plain',
    steps: [
      sh('git remote add disk /tmp/none; git remote add file file:///tmp/none; git remote add host git@Example.invalid:Team/App.git; git remote add deep ssh://git@example.invalid:2222/team/app; git remote add port https://example.invalid:443/team/app/; git remote add query "https://example.invalid/team/app?x=1#y"'),
      ...coords(), fetchPlan(), execute(),
    ],
  },
];
