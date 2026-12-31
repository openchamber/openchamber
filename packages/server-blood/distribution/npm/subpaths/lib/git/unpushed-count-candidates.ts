import type { SimpleGit } from 'simple-git';
import { binding } from '../../native.js';

const upstreams = binding<(refs: string) => Set<string>>('git.upstreams');
export async function unpushedCountCandidates(git: SimpleGit) {
  const refs = await git.raw(['for-each-ref', '--format=%(refname) %(upstream)', 'refs/heads/']).catch(() => null);
  return refs === null ? new Set((await git.branchLocal()).all) : upstreams(refs);
}
