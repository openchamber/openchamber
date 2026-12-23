import type { GitCommandResult } from './service-contracts.js';

export const isUnbornHeadTarget = async (runGit: (args: string[]) => Promise<GitCommandResult>, target?: string) => {
  const head = await runGit(['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (head.exitCode !== 1) return false;
  const symbolic = await runGit(['symbolic-ref', '--quiet', 'HEAD']);
  if (!symbolic.success) return false;
  const ref = symbolic.stdout.trim();
  return !target || target === 'HEAD' || target === ref || target === ref.replace(/^refs\/heads\//, '');
};
