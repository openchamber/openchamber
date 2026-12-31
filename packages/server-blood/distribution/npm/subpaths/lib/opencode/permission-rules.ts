import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/permission-rules.js';

const all = /^\*+(?: \*)?$/;
const denied = binding<(rules: readonly API.PermissionRule[], action: string, match: typeof API.actionMatches, pattern: RegExp) => boolean>('core.catalogDenied');
export const actionMatches: typeof API.actionMatches = (action, pattern) => {
  const glob = pattern.replaceAll('\\', '/').replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.');
  const source = glob.endsWith(' .*') ? glob.slice(0, -3) + '( .*)?' : glob;
  return new RegExp(`^${source}$`, process.platform === 'win32' ? 'si' : 's').test(action.replaceAll('\\', '/'));
};
export const isActionDenied: typeof API.isActionDenied = (rules, action) => denied(rules, action, actionMatches, all);
