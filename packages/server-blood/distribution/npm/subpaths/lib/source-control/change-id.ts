import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { binding } from '../../native.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { execGit } from '../git-process/index.js';
import type { GitCommand, GitCommandOptions } from '../../../contracts/lib/source-control/change-id.js';
export type { GitCommand, GitCommandOptions };
type Api = typeof import('../../../contracts/lib/source-control/change-id.js');
type Frame = {
  step: string;
  args: string[];
  options?: GitCommandOptions;
  result?: Awaited<ReturnType<Api['addChangeIdToHead']>>;
};
const step = binding<(frame: Frame | { step?: never }, reply: unknown, exists: (file: string) => boolean) => Frame>('forges.changeStep');
const ref = binding<{
  (mode: 'tip', value: string): string | null;
  (mode: 'ref' | 'commit' | 'missing', value: string): string;
}>('forges.branchRef');
const trailer = binding<(text: string) => string | null>('forges.trailer');
const verify = (branch: string) => ['rev-parse', '-q', '--verify', '--end-of-options', ref('ref', branch)];
export const runGit: GitCommand = async (directory, args, { input = '', env = {} } = {}) => {
  const result = await execGit('git', gitArgsIn(directory, args), {
    cwd: GIT_LAUNCH_DIRECTORY, timeout: 10000, maxBuffer: 8 * 1024 * 1024, input,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1', ...env },
  });
  return result.stdout;
};
async function exists(git: GitCommand, directory: string, args: string[]) {
  try { await git(directory, args); return true; }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 1) return false;
    throw error;
  }
}
export const readBranchTip: Api['readBranchTip'] = async (directory, branch, { git = runGit } = {}) => {
  try { return ref('tip', await git(directory, verify(branch))); }
  catch { return null; }
};
export const readBranchChangeIds: Api['readBranchChangeIds'] = async (directory, branch, { git = runGit } = {}) => {
  const args = verify(branch);
  if (!await exists(git, directory, args)) ref('missing', branch);
  const sha = ref('commit', await git(directory, ['rev-parse', '--verify', '--end-of-options', ref('ref', branch)]));
  const input = await git(directory, ['log', '-1', '--format=%B', sha]);
  const changeId = trailer(await git(directory, ['interpret-trailers', '--parse', '--no-divider'], { input }));
  return { head: { sha, changeId } };
};
export const addChangeIdToHead: Api['addChangeIdToHead'] = async (directory, head, { git = runGit } = {}) => {
  const present = (file: string) => existsSync(resolve(directory, file));
  let frame = step({}, head, present);
  while (!frame.result) {
    let reply: string | boolean;
    try {
      reply = frame.step === 'merge' ? await exists(git, directory, frame.args)
        : frame.options ? await git(directory, frame.args, frame.options) : await git(directory, frame.args);
    } catch (error) {
      if (frame.step === 'updated') frame.step = 'stale';
      else if (frame.step !== 'branch') throw error;
      reply = '';
    }
    frame = step(frame, reply, present);
  }
  return frame.result;
};
