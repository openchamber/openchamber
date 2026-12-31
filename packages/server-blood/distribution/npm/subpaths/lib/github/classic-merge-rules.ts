import { binding } from '../../native.js';

type Read = typeof import('../../../contracts/lib/github/classic-merge-rules.js').readClassicMergeRules;
const read = binding<(client: Parameters<Read>[0]['octokit'], fields: Omit<Parameters<Read>[0], 'octokit'>) => ReturnType<Read>>('github.classic');
export const readClassicMergeRules: Read = async input => {
  try {
    const { octokit, ...fields } = input;
    return await read(octokit, fields);
  } catch {
    return 'unknown';
  }
};
