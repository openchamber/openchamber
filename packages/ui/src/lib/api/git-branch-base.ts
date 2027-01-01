export type GitBranchBaseCandidateSource = 'recorded-parent' | 'restacked-parent' | 'nearer-stack-layer' | 'created-from';

export interface GitBranchBaseCandidate {
  base: string;
  source: GitBranchBaseCandidateSource;
}

export interface GitBranchBaseResponse {
  base: string | null;
  candidates?: GitBranchBaseCandidate[];
}
