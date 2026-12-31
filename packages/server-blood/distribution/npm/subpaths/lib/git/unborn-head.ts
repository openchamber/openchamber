import { binding } from '../../native.js';
import type { GitCommandResult } from './service-contracts.js';

export const isUnbornHeadTarget = binding<(run: (args: string[]) => Promise<GitCommandResult>,
  target?: string) => Promise<boolean>>('git.unborn');
