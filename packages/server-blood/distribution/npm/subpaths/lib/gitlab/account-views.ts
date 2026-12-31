import { binding } from '../../native.js';

type Views = typeof import('../../../contracts/lib/gitlab/account-views.js');
export const accountView = binding<Views['accountView']>('git.labAccountView');
export const cliAccountView = binding<Views['cliAccountView']>('git.labCliView');
