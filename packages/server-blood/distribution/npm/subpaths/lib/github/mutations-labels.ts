import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/mutations-labels.js');

export const normalizeLabels = binding<Contract['normalizeLabels']>('github.normalizeLabels');
export const labelChangeOf = binding<Contract['labelChangeOf']>('github.labelChangeOf');
export const changeFromSet = binding<Contract['changeFromSet']>('github.changeFromSet');
export const labelsMatch = binding<Contract['labelsMatch']>('github.labelsMatch');
export const issueLabelNames = binding<Contract['issueLabelNames']>('github.issueLabelNames');
export const writeIssueLabels = binding<Contract['writeIssueLabels']>('github.writeIssueLabels');
