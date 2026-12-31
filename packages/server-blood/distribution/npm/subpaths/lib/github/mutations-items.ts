import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/mutations-items.js');

export const normalizeStateOperation = binding<Contract['normalizeStateOperation']>('github.normalizeStateOperation');
export const normalizeAssignees = binding<Contract['normalizeAssignees']>('github.normalizeAssignees');
export const performAssignees = binding<Contract['performAssignees']>('github.performAssignees');
export const reconcileAssignees = binding<Contract['reconcileAssignees']>('github.reconcileAssignees');
export const performIssueState = binding<Contract['performIssueState']>('github.performIssueState');
export const reconcileIssueState = binding<Contract['reconcileIssueState']>('github.reconcileIssueState');
