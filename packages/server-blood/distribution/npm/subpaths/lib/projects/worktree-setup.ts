import { binding } from '../../native.js';
import type { WorktreeSetup, WorktreeSetupInput } from './contracts.js';

export const worktreeSetupOf = binding<(setup: WorktreeSetupInput, projectPath: string) => WorktreeSetup>(
  'spaces.worktreeSetup',
);
