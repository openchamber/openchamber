export type GitStashHashActionReason = 'multiple-stashes' | 'git-too-old' | 'git-version-unknown';

export type GitStashHashActions =
  | { available: true }
  | { available: false; reason: GitStashHashActionReason; version?: string };
