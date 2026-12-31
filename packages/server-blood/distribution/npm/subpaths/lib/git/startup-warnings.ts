import { binding } from '../../native.js';

const strip = binding<(stderr: string) => string>('git.startup');
export function stripGitStartupWarnings(stderr: string) {
  return strip(stderr.trim());
}
