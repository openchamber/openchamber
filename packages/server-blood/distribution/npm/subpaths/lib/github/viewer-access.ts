import { binding } from '../../native.js';

type Permission = string | null | undefined;
export const itemAccessOf = binding<(permission: Permission) => { writeAccess?: boolean }>('git.itemAccess');
export const pullAccessOf = binding<(permission: Permission) => {
  writeAccess?: boolean; branchWriteAccess?: boolean;
}>('git.pullAccess');
