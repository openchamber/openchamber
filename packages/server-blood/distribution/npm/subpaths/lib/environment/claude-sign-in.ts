import path from 'node:path';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/environment/claude-sign-in.js';
export type { ClaudeSignIn } from '../../../contracts/lib/environment/claude-sign-in.js';

const describe = binding<(home: string | null, windows: boolean) => API.ClaudeSignIn>('environment.claudeSignIn');
export const claudeSignIn: typeof API.claudeSignIn = (home, platform = process.platform) => {
  const windows = platform === 'win32';
  if (home !== null && !path[windows ? 'win32' : 'posix'].isAbsolute(home)) return { command: null };
  return describe(home, windows);
};
