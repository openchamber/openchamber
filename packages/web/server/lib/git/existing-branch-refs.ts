export interface BranchRefCheck {
  success: boolean;
  exitCode: number | null;
  message?: string;
}

export type BranchRefProbe = (branchName: string) => Promise<BranchRefCheck>;

const invalidBranchName = (branchName: string) =>
  Object.assign(new Error(`Invalid branch name: ${branchName}`), { statusCode: 400 });

export const assertValidBranchName = async (branchName: string, check: BranchRefProbe): Promise<void> => {
  const literal = Boolean(branchName) && !branchName.startsWith('-') && !branchName.includes('\0');
  if (!literal) throw invalidBranchName(branchName);
  const result = await check(branchName);
  if (result.success) return;
  if (result.exitCode === 1) throw invalidBranchName(branchName);
  throw new Error(result.message || `Failed to verify branch name: ${branchName}`);
};

export const cleanBranchName = (branch: string) => {
  if (!branch) {
    return branch;
  }
  if (branch.startsWith('refs/heads/')) {
    return branch.substring('refs/heads/'.length);
  }
  if (branch.startsWith('heads/')) {
    return branch.substring('heads/'.length);
  }
  if (branch.startsWith('refs/')) {
    return branch.substring('refs/'.length);
  }
  return branch;
};

export const parseRemoteBranchRef = (value: string): { remote: string; branch: string; remoteRef: string; fullRef: string } | null => {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith('refs/remotes/')) {
    const rest = trimmed.substring('refs/remotes/'.length);
    const slashIndex = rest.indexOf('/');
    if (slashIndex <= 0 || slashIndex === rest.length - 1) {
      return null;
    }
    return {
      remote: rest.slice(0, slashIndex),
      branch: rest.slice(slashIndex + 1),
      remoteRef: rest,
      fullRef: `refs/remotes/${rest}`,
    };
  }

  if (trimmed.startsWith('remotes/')) {
    return parseRemoteBranchRef(`refs/${trimmed}`);
  }

  const slashIndex = trimmed.indexOf('/');
  if (slashIndex <= 0 || slashIndex === trimmed.length - 1) {
    return null;
  }

  return {
    remote: trimmed.slice(0, slashIndex),
    branch: trimmed.slice(slashIndex + 1),
    remoteRef: trimmed,
    fullRef: `refs/remotes/${trimmed}`,
  };
};

export const existingBranchLocalRefs = (existingBranch: string) => {
  const requested = String(existingBranch || '').trim();
  if (!requested) return [];
  const remoteRef = parseRemoteBranchRef(requested);
  return [`refs/heads/${cleanBranchName(requested)}`, ...(remoteRef ? [remoteRef.fullRef] : [])];
};
