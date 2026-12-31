import type { SimpleGit } from 'simple-git';
import { binding } from '../../native.js';

export const BRANCH_CREATION_SOURCE_RE = /^branch: Created from (.+)$/;
const creation = binding<(reflog: string) => { onto: string[] }>('git.creation');
const history = binding<(log: string) => Map<string, Set<string>>>('git.branchHistory');
const parent = binding<(refs: string[]) => string | null>('git.parentName');
const read = (git: SimpleGit, ...args: string[]) => git.raw(args).then(text => String(text || '').trim()).catch(() => '');
const full = (git: SimpleGit, name: string) => read(git, 'rev-parse', '--symbolic-full-name', name);
const tip = (git: SimpleGit, name: string) => read(git, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`);
async function changes(git: SimpleGit, refs: readonly string[]) {
  return history(refs.length ? await git.raw(['log', '--walk-reflogs', '--format=%gD%x00%H%x00%gs', ...refs]).catch(() => '') : '');
}

export async function isOwnRemoteCopy(git: SimpleGit, source: string, branchName: string) {
  const ref = await full(git, source);
  if (!ref.startsWith('refs/remotes/')) return false;
  const remote = await full(git, `refs/heads/${branchName}@{upstream}`);
  return remote === ref || ref.split('/').slice(3).join('/') === branchName;
}

export async function findRestackedParent(git: SimpleGit, branchName: string, parentRefs: readonly string[]) {
  const head = `refs/heads/${branchName}`;
  const log = await read(git, 'reflog', 'show', '--format=%gs', head);
  for (const hash of creation(log).onto) {
    const commit = await tip(git, hash);
    if (!commit || !await git.raw(['merge-base', '--is-ancestor', commit, head]).then(() => true, () => false)) continue;
    const past = await changes(git, parentRefs);
    const latest = await Promise.all(parentRefs.map(ref => tip(git, ref)));
    if (latest.includes(commit) || [...past.values()].some(set => set.has(commit))) return;
    const rows = await read(git, 'for-each-ref', '--format=%(refname)%00%(objectname)', '--contains', commit, 'refs/heads/', 'refs/remotes/');
    const tips = new Map<string, string>();
    for (const row of rows.split('\n')) {
      const [ref = '', id = ''] = row.split('\0');
      if (ref && ref !== head && !ref.endsWith('/HEAD')) tips.set(ref, id);
    }
    const records = await changes(git, [...tips.keys()]);
    const refs = [];
    let own = false;
    for (const [ref, id] of tips) {
      if (!(records.get(ref)?.has(commit) ?? (id === commit))) continue;
      if (ref.startsWith('refs/remotes/') && await isOwnRemoteCopy(git, ref, branchName)) own = true;
      else refs.push(ref);
    }
    if (refs.length || !own) return parent(refs);
  }
}
