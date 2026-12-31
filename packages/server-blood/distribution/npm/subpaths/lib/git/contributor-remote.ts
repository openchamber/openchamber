import { binding } from '../../native.js';

const remote = binding<(owner: string) => string>('git.forkName');
export function forkRemoteName(owner: unknown) {
  return remote(String(owner || '').trim().toLowerCase());
}
