import type { SimpleGit } from 'simple-git';
import { binding } from './native.js';
import { BRANCH_CREATION_SOURCE_RE, findRestackedParent, isOwnRemoteCopy } from './lib/git/branch-restack.js';
import type { GitCommandResult } from './lib/git/service-contracts.js';
const creation = binding<(log: string) => { source: string | null; rebased: boolean }>('git.creation');
export function parseBranchCreationSource(log: string) {
  const { source, rebased } = creation(String(log || ''));
  return rebased ? null : source;
}
const lines = (raw: string) => raw.split('\n').map(line => line.trim()).filter(Boolean);
export async function branchBase(git: SimpleGit, name: string, run: (args: string[]) => Promise<GitCommandResult>) {
  const read = (...args: string[]) => git.raw(args).then(text => String(text || '').trim()).catch(() => '');
  const parent = (branch: string) => read('config', '--get', `branch.${branch}.gh-merge-base`);
  const symbolic = (ref: string) => read('rev-parse', '--symbolic-full-name', ref);
  const verify = (ref: string) => read('rev-parse', '--verify', '--quiet', ref);
  const reflog = (ref: string, format: string) => read('reflog', 'show', `--format=${format}`, ref);
  async function layer(ref: string) {
    const lower = await verify(`${ref}^{commit}`);
    if (!lower) return null;
    const head = `refs/heads/${name}`;
    const refs = await read('for-each-ref', '--format=%(refname)%00%(objectname)', '--merged', head, '--contains', lower, 'refs/heads/');
    const tips = new Map<string, string[]>();
    for (const row of lines(refs)) {
      const [full = '', id] = row.split('\0');
      if (!id || full === head || id === lower) continue;
      tips.set(id, [...tips.get(id) ?? [], full.slice(11)]);
    }
    if (!tips.size) return null;
    let history;
    for (const id of lines(await read('rev-list', '--first-parent', `${lower}..${head}`))) {
      const matches = [];
      for (const branch of tips.get(id) ?? []) {
        const recorded = await parent(branch);
        if (recorded) {
          if (recorded !== name) matches.push(branch);
          continue;
        }
        const rows = lines(await reflog(branch, '%H%x00%gs')).map(line => line.split('\0'));
        const { source } = creation(rows.map(row => row[1]).join('\n'));
        const origin = source ? await symbolic(source) : '';
        if (origin.startsWith('refs/heads/')) {
          if (origin !== head) matches.push(branch);
        } else if (origin.startsWith('refs/remotes/')) {
          if (!await isOwnRemoteCopy(git, origin, name)) matches.push(branch);
        } else {
          const [start = '', subject = ''] = rows.at(-1) ?? [];
          if (!BRANCH_CREATION_SOURCE_RE.test(subject)) continue;
          history ??= new Set(lines(await reflog(ref, '%H')));
          if (history.has(start) || (await run(['merge-base', '--is-ancestor', start, lower])).success) matches.push(branch);
        }
      }
      if (matches.length) return matches.length === 1 ? matches[0] : null;
    }
    return null;
  }
  const recorded = await parent(name);
  if (recorded && recorded !== name) {
    const refs = [`refs/heads/${recorded}`, ...lines(await read('remote')).map(r => `refs/remotes/${r}/${recorded}`)];
    const valid = [];
    for (const ref of refs) if (await verify(ref)) valid.push(ref);
    if (valid[0]) return await findRestackedParent(git, name, valid) || await layer(valid[0]) || recorded;
  }
  const { source, rebased } = creation(await reflog(name, '%gs'));
  const from = source && source !== name && /^refs\/(heads|remotes)\//.test(await symbolic(source)) &&
    !await isOwnRemoteCopy(git, source, name) ? source : null;
  const restacked = rebased ? await findRestackedParent(git, name, from ? [from] : []) : undefined;
  if (restacked || !from) return restacked || null;
  return await layer(from) ?? (restacked === null ? null : from);
}
