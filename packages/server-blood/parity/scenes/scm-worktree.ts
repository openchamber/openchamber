import { account, commit, look, ok, repository, scene, signedIn, url, home, type Account, type Json, type Provider, type Scene, type Step, type World } from '../scm/build.ts';
import { api, at, fork, main, pull, world } from './scm-github.ts';
import { labApi, labFork, labMain, labWorld, mr } from './scm-gitlab.ts';

const out: Scene[] = [];
const [sha, file] = commit('A change\n'), [tree, treeFile] = ['4b825dc642cb6eb9a060e54bf8d69288fbee4904', { base64: 'eJwrKUpNVTBgAAAKLAIB' }];
const served = (host: string, project: string, refs: Record<string, string>): World => {
  const root = `https://${host}/${project}.git`;
  return { [`GET ${root}/info/refs?*`]: { text: Object.entries(refs).map(([name, at]) => `${at}\t${name}\n`).join(''), headers: { 'content-type': 'text/plain' } }, [`GET ${root}/HEAD`]: { text: 'ref: refs/heads/main\n', headers: { 'content-type': 'text/plain' } },
    [`GET ${root}/objects/${sha.slice(0, 2)}/${sha.slice(2)}`]: { ...file, headers: { 'content-type': 'application/x-git-loose-object' } }, [`GET ${root}/objects/${tree.slice(0, 2)}/${tree.slice(2)}`]: { ...treeFile, headers: { 'content-type': 'application/x-git-loose-object' } } };
};
const branches = { 'refs/heads/change': sha, 'refs/heads/main': sha };
let n = 8000;
const ready = (folder: string): [string, string] => [`/api/git/worktrees/bootstrap-status?directory=${encodeURIComponent(`/p/home/.local/share/opencode/worktree/7fb6971cccab398e39dfcf1876a9d25c446d5900/${folder}`)}`, '"pending"'];
const trees = '/api/git/worktrees', here = '?directory=%2Fp%2Fproject';
const add = (provider: Provider, name: string, said: World, more: { steps?: (source: Record<string, Json>, one: Account) => Step[]; remotes?: Record<string, string>; project?: Record<string, Json>; source?: Record<string, Json>; mode?: string; wish?: Record<string, Json>; kept?: string; old?: string } = {}) => {
  const one = account(provider, n += 1);
  const source = { context: { directory: '/p/project', repositoryId: '{{repository}}', provider, instance: home[provider].instance, accountId: one.id, bindingRevision: 0, primaryRemote: 'origin' },
    project: more.project ?? { id: 'acme/widget', owner: 'acme', name: 'widget' }, number: 3, expectedHeadSha: sha, requestedRemoteName: 'fork-worker', ...more.source };
  const make = (path: string, body: Record<string, Json>): Step => ({ method: 'POST', target: `${trees}${path}${here}`, body });
  const wish = { mode: more.mode ?? 'existing', branchName: `try-${n}`, worktreeName: `try-${n}`, changeRequestSource: source, ...more.wish };
  const files: NonNullable<Scene['files']> = { ...repository({ origin: url(provider), ...more.remotes }), ...signedIn([[provider, one]]) };
  if (more.kept) files[`project/.git/refs/heads/try-${n}`] = `${more.kept}\n`;
  if (more.old) files[`project/.git/refs/heads/try-${n}-backup-${more.kept?.slice(0, 7)}`] = `${more.old}\n`;
  out.push(scene(`worktree from a ${provider} request: ${name}`, [look, ...(more.steps?.(source, one) ?? [make('/validate', wish), { ...make('', wish), settle: 1500, while: ready(String(wish.worktreeName).replaceAll(' ', '-')) }, { target: `/api/git/branches${here}` }, { target: `/api/git/remotes${here}` }])],
    { world: said, files, look: ['project/.git/config'], skip: 'worktree-bootstrap|lock|^GET /api/session/' }));
};
const own = { [`GET ${at}/pulls/3`]: ok(pull(3, { head: { ref: 'change', sha, label: 'acme:change', repo: main } })) };
const theirs = { [`GET ${at}/pulls/3`]: ok(pull(3, { head: { ref: 'change', sha, label: 'worker:change', repo: fork } })) };
const git = { ...served('github.com', 'acme/widget', branches), ...served('github.com', 'worker/widget', branches) };
add('github', 'a branch of the project', { ...world, ...git, ...own });
add('github', 'a fork', { ...world, ...git, ...theirs });
add('github', 'a fork whose remote is known', { ...world, ...git, ...theirs }, { remotes: { 'pr-worker': url('github', 'worker/widget') } });
add('github', 'a remote of this name is somebody else', { ...world, ...git, ...theirs }, { remotes: { 'pr-worker': url('github', 'else/other') } });
add('github', 'another head', { ...world, ...git, ...own }, { source: { expectedHeadSha: 'f'.repeat(40) } });
add('github', 'the branch moved', { ...world, ...git, ...own, ...served('github.com', 'acme/widget', { 'refs/heads/change': 'd'.repeat(40) }) });
add('github', 'the branch is gone', { ...world, ...own, ...served('github.com', 'acme/widget', { 'refs/heads/main': sha }) });
add('github', 'the fork is gone', { ...world, ...git, [`GET ${at}/pulls/3`]: ok(pull(3, { head: { ref: 'change', sha, label: 'worker:change', repo: null } })) });
add('github', 'the service says no', { ...world, [`GET ${at}/pulls/3`]: { status: 404, json: { message: 'Not Found' } } });
add('github', 'the service asks to sign in', { ...world, [`GET ${at}/pulls/3`]: { status: 401, json: { message: 'Bad credentials' } }, [`GET ${api}/user`]: { status: 401, json: { message: 'Bad credentials' } } });
add('github', 'another project', { ...world, ...git, ...own }, { project: { owner: 'x', name: 'y' } });
add('github', 'Git is refused', { ...world, ...own, 'GET https://github.com/acme/widget.git/info/refs?*': { status: 403, text: 'no' } });
const tip = repository({})['project/.git/refs/heads/main']?.toString().trim() ?? '';
for (const [who, said] of Object.entries({ project: own, fork: theirs })) {
  const all = { ...world, ...git, ...said };
  add('github', `${who}, a new branch is asked for`, all, { mode: 'new' });
  add('github', `${who}, the answer comes before the files`, all, { wish: { returnAfterDirectoryCreated: true } });
  add('github', `${who}, with setup commands`, all, { wish: { startCommand: 'touch made-here', createCommand: 'git worktree add "$WORKTREE_PATH" "$WORKTREE_BRANCH" && touch "$WORKTREE_PATH/by-command"' } });
  add('github', `${who}, with its own name and title`, all, { wish: { taskTitle: 'Tidy the shed', branchName: 'refs/heads/topic/shed', worktreeName: 'Shed of mine', setUpstream: true } });
  add('github', `${who}, without a name`, all, { wish: { branchName: '', worktreeName: `bare-${who}` } });
  add('github', `${who}, a branch of this name is here`, all, { kept: tip });
  add('github', `${who}, its name was kept for other commits`, all, { kept: tip, old: sha });
  add('github', `${who}, made twice`, all, { steps: (source) => { const wish = { mode: 'existing', branchName: `try-${n}`, worktreeName: `try-${n}`, changeRequestSource: source }; const step: Step = { method: 'POST', target: `${trees}${here}`, body: wish, settle: 1500, while: ready(wish.worktreeName) }; return [step, step]; } });
  add('github', `${who}, with what only the server may say`, all, { wish: { contributorFork: true } });
}
const lab = { ...served('gitlab.com', 'acme/widget', branches), ...served('gitlab.com', 'worker/widget', branches) };
const labOne = (more: Record<string, Json>) => ({ [`GET ${labApi}/projects/10/merge_requests/3`]: ok(mr(3, { sha, source_branch: 'change', diff_refs: { base_sha: 'b'.repeat(40), head_sha: sha, start_sha: 'b'.repeat(40) }, ...more })) });
add('gitlab', 'a branch of the project', { ...labWorld, ...lab, ...labOne({ source_project_id: 10 }) }, { project: { id: '10', owner: 'acme', name: 'widget' } });
add('gitlab', 'a fork', { ...labWorld, ...lab, ...labOne({ source_project_id: 20 }), [`GET ${labApi}/projects/20`]: ok(labFork), [`GET ${labApi}/projects/10`]: ok(labMain) }, { project: { id: '10', owner: 'acme', name: 'widget' } });
export default out;
