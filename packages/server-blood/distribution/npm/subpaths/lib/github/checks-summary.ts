import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/checks-summary.js');

export const dedupeCheckRuns = binding<Contract['dedupeCheckRuns']>('github.dedupeCheckRuns');
export const summarizeChecks = binding<Contract['summarizeChecks']>('github.summarizeChecks');
export const summarizeCheckRead = binding<Contract['summarizeCheckRead']>('github.summarizeCheckRead');
