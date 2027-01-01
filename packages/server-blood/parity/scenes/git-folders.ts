// Projects that are not the top of an ordinary checkout: a folder inside one, a submodule, a worktree of a
// bare repository, a checkout its group may write to and one whose settings include another file.
import type { Scene, Step } from './types.ts';

const git = 'git -c user.name=a -c user.email=a@b.c -c protocol.file.allow=always';
const identity = 'git config user.name a; git config user.email a@b.c';
const shapes: Record<string, { make: string; folder: string }> = {
  inside: { folder: 'top/sub', make: `git init -q -b main top; cd top; ${identity}; mkdir sub; echo 1 > f; echo 1 > sub/f; echo 1 > sub/g; ${git} add -A; ${git} commit -q -m first; echo 2 >> f; echo 2 >> sub/g` },
  submodule: { folder: 'top/mod', make: `git init -q -b main lib; (cd lib; echo 1 > f; echo 1 > g; ${git} add -A; ${git} commit -q -m lib); git init -q -b main top; cd top; ${git} submodule add -q ../lib mod 2> /dev/null; ${git} commit -q -m mod; cd mod; ${identity}; echo 2 >> f; echo 2 >> g` },
  bare: { folder: 'store/one', make: `git init -q -b main lib; (cd lib; echo 1 > f; echo 1 > g; ${git} add -A; ${git} commit -q -m lib); git clone -q --bare lib store/.bare; printf 'gitdir: ./.bare\\n' > store/.git; cd store; ${identity}; git worktree add -q one -b one; echo 2 >> one/f; echo 2 >> one/g` },
  shared: { folder: 'wide', make: `umask 002; git init -q -b main wide; cd wide; ${identity}; echo 1 > f; echo 1 > g; ${git} add -A; ${git} commit -q -m first; echo 2 >> f; echo 2 >> g` },
  included: { folder: 'incl', make: `git init -q -b main incl; cd incl; printf '[user]\\n\\tname = a\\n\\temail = a@b.c\\n' > .git/more; git config include.path more; echo 1 > f; echo 1 > g; ${git} add -A; ${git} commit -q -m first; echo 2 >> f; echo 2 >> g` },
};

export const scenes: Scene[] = Object.entries(shapes).map(([name, { make, folder }]) => {
  const directory = `{{root}}/${folder}`;
  const get = (path: string, query: Record<string, string> = {}): Step => ({ method: 'GET', path, query: { directory, ...query } });
  const post = (path: string, body: Step['body']): Step => ({ method: 'POST', path, query: { directory }, body });
  return {
    id: `folder_${name}`, repo: 'folder', steps: [
      { sh: `cd ..; ${make}` },
      get('/api/git/status'), get('/api/git/toplevel'), get('/api/git/primary-root'), get('/api/git/branches'), get('/api/git/log'),
      get('/api/git/log', { file: 'g' }), get('/api/git/remotes'), get('/api/git/diff', { path: 'f' }), get('/api/git/file-diff', { path: 'g' }),
      get('/api/git/range-files', { base: 'main', head: 'HEAD' }), get('/api/git/blame', { path: 'f' }), get('/api/git/stashes'),
      get('/api/git/conflict-details'), get('/api/git/current-identity'), get('/api/git/has-local-identity'),
      post('/api/git/diffs', { paths: ['f', 'g'] }), post('/api/git/branch-push-status', { branches: ['main'] }),
      post('/api/git/worktrees/validate', { branchName: 'q' }),
      post('/api/git/stage', { paths: ['f', 'g'] }), post('/api/git/unstage', { paths: ['g'] }), post('/api/git/commit', { message: 'second' }),
      post('/api/git/branches', { name: 'next', startPoint: 'HEAD' }), post('/api/git/stash', { message: 'later' }), post('/api/git/stash/pop', { ref: 'stash@{0}' }),
      post('/api/git/revert', { path: 'g' }),
    ],
  };
});
