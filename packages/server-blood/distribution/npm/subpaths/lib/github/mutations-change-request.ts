import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/github/mutations-change-request.js');

export const normalizeChangeRequestWrite = binding<Contract['normalizeChangeRequestWrite']>('github.normalizeChangeRequestWrite');
export const baseReconciled = binding<Contract['baseReconciled']>('github.baseReconciled');
export const performChangeRequestWrite = binding<Contract['performChangeRequestWrite']>('github.performChangeRequestWrite');
export const reconcileUpdateBranch = binding<Contract['reconcileUpdateBranch']>('github.reconcileUpdateBranch');

export const CHANGE_REQUEST_WRITE_ROUTES = Object.freeze({
  '/pr/base': 'base',
  '/pr/update-branch': 'update-branch',
  '/pr/rebase': 'rebase',
});
