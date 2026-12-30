import type { SimpleGit } from 'simple-git';

export async function unpushedCountCandidates(git: SimpleGit) {
  const prefix = 'refs/heads/';
  const refs = await git.raw(['for-each-ref', '--format=%(refname) %(upstream)', prefix]).catch(() => null);
  if (refs === null) return new Set((await git.branchLocal()).all);

  const branches = new Set<string>();
  for (const line of refs.split(/\r?\n/)) {
    const [ref, upstream] = line.split(' ');
    if (ref?.startsWith(prefix) && upstream) branches.add(ref.slice(prefix.length));
  }
  return branches;
}
