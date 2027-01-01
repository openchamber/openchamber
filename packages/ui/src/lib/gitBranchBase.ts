import type { GitBranchBaseResponse } from './api/types';
import { runtimeFetch } from './runtime-fetch';
import { getRuntimeUrlResolver } from './runtime-url';

export async function getBranchBase(
  directory: string,
  branch: string,
  options?: { includeCandidates?: boolean },
): Promise<GitBranchBaseResponse> {
  if (!branch) {
    throw new Error('branch is required to get branch base');
  }

  const response = await runtimeFetch(
    getRuntimeUrlResolver().api('/api/git/branch-base', {
      branch,
      includeCandidates: options?.includeCandidates ? 'true' : undefined,
      directory,
    }),
  );

  if (!response.ok) {
    throw new Error(`Failed to get branch base: ${response.statusText}`);
  }

  return response.json();
}
