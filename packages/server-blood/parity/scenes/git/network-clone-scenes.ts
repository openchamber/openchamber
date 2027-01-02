import type { Json, Scene, Step } from '../types.ts';
import { post, sh } from './steps.ts';
import { cancel, coords, execute, origin, pullPlan, readOp } from './network-plans.ts';
import { look, syncPlan } from './network-worktrees.ts';

const clone = (extra: Record<string, Json> = {}): Step => post('/api/git/network-operations', {
  operation: 'clone', remoteUrl: '{{url}}', destinationPath: '{{root}}/cloned', transportMode: 'system', unverifiedConfirmed: true, ...extra,
}, {}, { keep: { id: 'operationId' } });
export const cloneWith = (body: Record<string, Json>): Step => post('/api/git/network-operations', { operation: 'clone', ...body });
const hydrate = (): Step => post('/api/git/network-operations', {
  operation: 'checkout-hydration', directory: '{{repo}}', repositoryId: '{{rid}}', bindingRevision: 0, configRevision: '{{cfg}}', remote: origin,
}, {}, { keep: { id: 'operationId' } });
export const lookCloned = sh('ls -A "{{root}}"; cd "{{root}}/cloned" && git status --porcelain -b && git config --list --local | sort && find . -name "*.txt" -not -path "*/.git/*" | sort && cat .git/HEAD');
const lookModules = sh('git submodule status --recursive; git status --porcelain; find . -name "*.txt" -not -path "*/.git/*" | sort; cat parts/outer/.git 2>/dev/null; git config --list --local | sort');

export const networkCloneScenes: Scene[] = [
  { id: 'net_modules_operation', repo: 'net_http_modules', steps: [...coords(), hydrate(), execute(), readOp(), lookModules, hydrate(), execute(), lookModules] },
  { id: 'net_modules_whole', repo: 'net_http_modules_whole', steps: [...coords(), hydrate(), execute(), readOp(), lookModules, hydrate(), execute(), cancel()] },
  {
    id: 'net_modules_taken', repo: 'net_http_modules_whole',
    steps: [sh('mkdir -p parts/outer; echo mine > parts/outer/mine.txt'), ...coords(), hydrate(), execute(), readOp(), sh('ls -A parts/outer; cat parts/outer/mine.txt')],
  },
  {
    id: 'net_modules_empty_folder', repo: 'net_http_modules_whole',
    steps: [sh('mkdir -p parts/outer'), ...coords(), hydrate(), execute(), lookModules],
  },
  {
    id: 'net_modules_unsafe', repo: 'net_ssh_plain',
    steps: [
      sh('printf "[submodule \\"x\\"]\\\\n\\\\tpath = x\\\\n\\\\turl = ext::sh\\\\n" > .gitmodules; git add .gitmodules; git update-index --add --cacheinfo 160000,$(git rev-parse HEAD),x; git commit -qm x'),
      ...coords(), hydrate(), execute(), readOp(),
    ],
  },
  {
    id: 'net_modules_undeclared', repo: 'net_ssh_plain',
    steps: [sh('git update-index --add --cacheinfo 160000,$(git rev-parse HEAD),x; git commit -qm x'), ...coords(), hydrate(), execute(), readOp()],
  },
  {
    id: 'net_modules_changed', repo: 'net_http_modules_whole',
    steps: [...coords(), hydrate(), sh('echo x > x.txt; git add x.txt; git commit -qm x'), execute(), readOp()],
  },
  { id: 'net_pointer_operation', repo: 'net_http_pointer', steps: [...coords(), hydrate(), execute(), readOp(), sh('git status --porcelain; cat big.bin')] },
  {
    id: 'net_pointer_pull', repo: 'net_http_pointer',
    steps: [sh('git reset -q --hard HEAD~1; git update-ref refs/remotes/origin/main HEAD'), ...coords(), pullPlan(), execute(), readOp(),
      sh('git reset -q --hard HEAD~1; git update-ref refs/remotes/origin/main HEAD'), ...coords(), syncPlan(), execute(), readOp(), look],
  },
  { id: 'net_clone_modules', repo: 'net_http_modules', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  { id: 'net_clone_modules_whole', repo: 'net_http_modules_whole', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  { id: 'net_clone_pointer', repo: 'net_http_pointer', steps: [...coords(), clone(), execute(), readOp(), lookCloned] },
  {
    id: 'net_clone_refused', repo: 'net_http_plain',
    steps: [
      ...coords(), clone({ unverifiedConfirmed: false }), clone({ transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: '{{url}}', destinationPath: '{{root}}/c', transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: 'file:///tmp/x', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: '/tmp/x', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: 'http://example.invalid/a/b.git', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
      cloneWith({ remoteUrl: 'git@example.invalid:a/b.git', destinationPath: '{{root}}/c', transportMode: 'managed' }),
      cloneWith({ remoteUrl: 'https://example.invalid/a/b.git', destinationPath: '{{root}}/c', transportMode: 'managed' }),
      cloneWith({ remoteUrl: 'https://github.com/a/b', destinationPath: '{{root}}/c', transportMode: 'managed', credentialAccount: { provider: 'github', instance: 'https://github.com', accountId: 'none' } }),
      clone({ destinationPath: '{{repo}}' }), clone({ destinationPath: '' }), clone({ destinationPath: 'relative-clone' }), clone({ remoteUrl: '' }),
      clone({ gitIdentityId: 'missing' }), clone({ gitIdentityId: '' }), clone({ extra: true }), clone({ auxiliaryGrants: 'x' }), clone({ auxiliaryGrants: [] }),
      cloneWith({ remoteUrl: 'https://gitlab.com/a/b', destinationPath: '{{root}}/c', transportMode: 'anonymous' }),
      cloneWith({ remoteUrl: 'https://example.invalid/a/b', destinationPath: '{{root}}/c', transportMode: 'anonymous', providerAccount: { provider: 'gitlab', instance: 'https://example.invalid', accountId: 'z' } }),
      cloneWith({ remoteUrl: 'ssh://git@example.invalid/a/b', destinationPath: '{{root}}/c', transportMode: 'system', unverifiedConfirmed: true }),
    ],
  },
  {
    id: 'net_clone_appeared', repo: 'net_http_plain',
    steps: [...coords(), clone(), sh('mkdir "{{root}}/cloned"; echo mine > "{{root}}/cloned/mine.txt"'), execute(), readOp(), sh('ls -A "{{root}}" "{{root}}/cloned"')],
  },
  {
    id: 'net_clone_missing_remote', repo: 'net_http_gone',
    steps: [...coords(), clone(), execute(), readOp(), clone({ destinationPath: '{{root}}/deep/er/cloned' }), execute(), sh('ls -AR "{{root}}" | grep -v git | head -20')],
  },
  { id: 'net_clone_needs_login', repo: 'net_http_auth', steps: [...coords(), clone(), execute(), readOp(), sh('ls -A "{{root}}"')] },
  { id: 'net_clone_deeper', repo: 'net_http_plain', steps: [...coords(), clone({ destinationPath: '{{root}}/deep/er/cloned' }), execute(), execute(), cancel(), sh('ls -A "{{root}}/deep/er"')] },
  {
    id: 'net_clone_empty', repo: 'net_http_plain',
    steps: [sh('rm -rf "{{root}}/remote.git"; git init -q --bare -b main "{{root}}/remote.git"'), ...coords(), clone(), execute(), readOp(), sh('ls -A "{{root}}"')],
  },
  { id: 'net_clone_cancel_planned', repo: 'net_http_plain', steps: [...coords(), clone(), cancel(), readOp(), sh('ls -A "{{root}}"')] },
  {
    id: 'net_clone_cancel_running', repo: 'net_http_slow',
    steps: [
      ...coords(), clone(), { start: 'run', method: 'POST', path: '/api/git/network-operations/{{id}}/execute', body: {} },
      sh('sleep 1'), cancel(), { join: 'run' }, readOp(), sh('ls -A "{{root}}"'),
    ],
  },
  { id: 'net_clone_global_identity', repo: 'net_http_plain', steps: [...coords(), clone({ gitIdentityId: 'global' }), execute(), lookCloned] },
  {
    id: 'net_clone_links', repo: 'net_http_plain',
    steps: [
      sh('ln -s a.txt link; ln -s ../nowhere gone; mkdir -p d/e; printf x > d/e/run; chmod +x d/e/run; git add -A; git commit -qm links; git push -q "{{root}}/remote.git" HEAD:main'),
      ...coords(), clone(), execute(), sh('cd "{{root}}/cloned"; git status --porcelain; ls -lR . | grep -v total | cut -c1-10 | sort | uniq -c; readlink link gone'),
    ],
  },
];
