import type { GitBranchDetails, SourceControlReadContext } from '@/lib/api/types';
import { normalizeBranchName } from '@/lib/worktrees/branchSearch';

export type PrWorktreeSource = {
  number: number;
  head: string;
  headSha?: string;
  headProject?: { owner: string } | null;
  project: { id: string; owner: string; name: string };
};

const sanitizeRemoteName = (value: string): string => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'pr-head';
};

export const resolvePrWorktreeConfig = (
  changeRequest: PrWorktreeSource,
  context: SourceControlReadContext,
  branches: Record<string, GitBranchDetails>,
) => {
  const headBranch = normalizeBranchName(changeRequest.head);
  if (!headBranch) throw new Error('PR head branch is missing');
  const headSha = changeRequest.headSha?.trim();
  if (!headSha) throw new Error('PR head revision is missing');
  const remoteSeed = changeRequest.headProject?.owner || 'pr-head';
  const remoteName = `pr-${sanitizeRemoteName(remoteSeed)}`;

  return {
    existingBranch: branches[headBranch]?.commit === headSha ? headBranch : `remotes/${remoteName}/${headBranch}`,
    expectedRevision: headSha,
    changeRequestSource: {
      context,
      project: {
        id: changeRequest.project.id,
        owner: changeRequest.project.owner,
        name: changeRequest.project.name,
      },
      number: changeRequest.number,
      expectedHeadSha: headSha,
      requestedRemoteName: remoteName,
    },
    sourceLabel: headBranch,
  };
};
