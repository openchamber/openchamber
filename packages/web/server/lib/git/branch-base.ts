import type { SimpleGit } from 'simple-git';
import { BRANCH_CREATION_SOURCE_RE, findRestackedParent, isOwnRemoteCopy } from './branch-restack.js';

export type BranchBaseChainSource = 'recorded-parent' | 'restacked-parent' | 'nearer-stack-layer' | 'created-from';

export interface BranchBaseChainCandidate {
  base: string;
  source: BranchBaseChainSource;
}

export function readBranchCreation(reflogText: string) {
  const lines = String(reflogText || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const rebased = lines.some((line) => /^rebase(?:\s|\()/.test(line));
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const match = lines[index]?.match(BRANCH_CREATION_SOURCE_RE);
    if (!match) continue;
    const source = (match[1] ?? '').trim();
    if (!source || /^HEAD(@|$)/.test(source) || /^[0-9a-f]{7,64}$/i.test(source)) {
      return { source: null, rebased };
    }
    return { source, rebased };
  }
  return { source: null, rebased };
}

export const branchParentKey = (branch: string) => `branch.${branch}.gh-merge-base`;

async function findNearerStackLayer(git: SimpleGit, repoRoot: string, branchName: string, lowerRef: string, runGitCommand: (cwd: string, args: string[]) => Promise<{ success: boolean }>) {
  const lowerCommit = await git
    .raw(['rev-parse', '--verify', '--quiet', `${lowerRef}^{commit}`])
    .then((value) => String(value || '').trim())
    .catch(() => '');
  if (!lowerCommit) return null;
  const listed = await git
    .raw(['for-each-ref', '--format=%(refname)%00%(objectname)', '--merged', `refs/heads/${branchName}`, '--contains', lowerCommit, 'refs/heads/'])
    .catch(() => '');
  const candidates = String(listed || '').split('\n').filter(Boolean)
    .map((line) => {
      const [ref = '', commit] = line.split('\0');
      return { name: ref.slice('refs/heads/'.length), commit };
    })
    .filter(({ name, commit }) => name !== branchName && commit !== lowerCommit);
  if (candidates.length === 0) return null;

  const line = String(await git
    .raw(['rev-list', '--first-parent', `${lowerCommit}..refs/heads/${branchName}`])
    .catch(() => '')).split('\n').map((value) => value.trim()).filter(Boolean);
  let lowerTips: Set<string> | null = null;
  const isOnLowerParent = async (commit: string) => {
    lowerTips ??= new Set(String(await git.raw(['reflog', 'show', '--format=%H', lowerRef]).catch(() => ''))
      .split('\n').map((value) => value.trim()).filter(Boolean));
    return lowerTips.has(commit) || (await runGitCommand(repoRoot, ['merge-base', '--is-ancestor', commit, lowerCommit])).success;
  };
  const isLowerLayer = async (name: string) => {
    const recorded = await git.raw(['config', '--get', branchParentKey(name)]).then((value) => String(value || '').trim()).catch(() => '');
    if (recorded) return recorded !== branchName;
    const entries = String(await git.raw(['reflog', 'show', '--format=%H%x00%gs', name]).catch(() => ''))
      .split('\n').filter(Boolean).map((entry) => entry.split('\0'));
    const { source } = readBranchCreation(entries.map(([, subject]) => subject).join('\n'));
    const fullName = source
      ? await git.raw(['rev-parse', '--symbolic-full-name', source]).then((value) => String(value || '').trim()).catch(() => '')
      : '';
    if (fullName.startsWith('refs/heads/')) return fullName !== `refs/heads/${branchName}`;
    if (fullName.startsWith('refs/remotes/')) return !(await isOwnRemoteCopy(git, fullName, branchName));
    const created = entries.at(-1);
    if (!created || !BRANCH_CREATION_SOURCE_RE.test(created[1] ?? '')) return false;
    return isOnLowerParent(created[0] ?? '');
  };
  for (const commit of line) {
    const named = candidates.filter((candidate) => candidate.commit === commit);
    if (named.length === 0) continue;
    const layers = [];
    for (const { name } of named) {
      if (await isLowerLayer(name)) layers.push(name);
    }
    if (layers.length > 0) return layers.length === 1 ? layers[0] : null;
  }
  return null;
}

async function readCreationSource(git: SimpleGit, branchName: string, reflog: string) {
  const { source: createdFrom, rebased } = readBranchCreation(reflog);
  const resolves = createdFrom && createdFrom !== branchName && /^refs\/(heads|remotes)\//.test(await git
    .raw(['rev-parse', '--symbolic-full-name', createdFrom])
    .then((value) => String(value || '').trim())
    .catch(() => ''));
  const source = resolves && !(await isOwnRemoteCopy(git, createdFrom, branchName)) ? createdFrom : null;
  return { source, rebased };
}

export function createBranchBaseReader(runGitCommand: (cwd: string, args: string[]) => Promise<{ success: boolean }>) {
  return async function readBranchBase(git: SimpleGit, repoRoot: string, branchName: string, includeCandidates = false) {
    const candidates: BranchBaseChainCandidate[] = [];
    const addCandidate = (base: string | null | undefined, source: BranchBaseChainSource) => {
      const value = String(base || '').trim();
      if (!includeCandidates || !value || value === branchName || candidates.some((candidate) => candidate.base === value)) return;
      candidates.push({ base: value, source });
    };
    const finish = (base: string | null) => (includeCandidates ? { base, candidates } : { base });

    const recordedParent = await git
      .raw(['config', '--get', branchParentKey(branchName)])
      .then((value) => String(value || '').trim())
      .catch(() => '');
    if (recordedParent && recordedParent !== branchName) {
      const remotes = await git.raw(['remote']).then((value) => String(value || '').split('\n').map((name) => name.trim()).filter(Boolean)).catch(() => []);
      const recordedRefs: string[] = [];
      for (const ref of [`refs/heads/${recordedParent}`, ...remotes.map((remote) => `refs/remotes/${remote}/${recordedParent}`)]) {
        const resolves = await git
          .raw(['rev-parse', '--verify', '--quiet', ref])
          .then((value) => Boolean(String(value || '').trim()))
          .catch(() => false);
        if (resolves) recordedRefs.push(ref);
      }
      const [recordedRef] = recordedRefs;
      if (recordedRef) {
        const restacked = await findRestackedParent(git, branchName, recordedRefs);
        if (!includeCandidates && restacked) return finish(restacked);
        addCandidate(restacked, 'restacked-parent');
        const nearer = await findNearerStackLayer(git, repoRoot, branchName, recordedRef, runGitCommand);
        if (!includeCandidates && nearer) return finish(nearer);
        addCandidate(nearer, 'nearer-stack-layer');
        if (!includeCandidates) return finish(recordedParent);
        addCandidate(recordedParent, 'recorded-parent');
        const reflog = await git.raw(['reflog', 'show', '--format=%gs', branchName]).catch(() => null);
        if (reflog !== null) addCandidate((await readCreationSource(git, branchName, reflog)).source, 'created-from');
        return finish(restacked || nearer || recordedParent);
      }
    }

    let reflog = '';
    try {
      reflog = await git.raw(['reflog', 'show', '--format=%gs', branchName]);
    } catch {
      return finish(null);
    }

    const { source, rebased } = await readCreationSource(git, branchName, reflog);
    const restacked = rebased ? await findRestackedParent(git, branchName, source ? [source] : []) : undefined;
    if (!includeCandidates && restacked) return finish(restacked);
    addCandidate(restacked, 'restacked-parent');
    if (!includeCandidates && !source) return finish(null);
    const nearer = source ? await findNearerStackLayer(git, repoRoot, branchName, source, runGitCommand) : null;
    if (!includeCandidates && nearer) return finish(nearer);
    addCandidate(nearer, 'nearer-stack-layer');
    if (source) addCandidate(source, 'created-from');
    if (!includeCandidates) return finish(restacked === null ? null : source);
    const base = restacked ? restacked : !source ? null : nearer ? nearer : restacked === null ? null : source;
    return finish(base);
  };
}
