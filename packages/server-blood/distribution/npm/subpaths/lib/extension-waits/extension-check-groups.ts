import { binding } from '../../native.js';
import type { groupExtensionChecks as Group } from '../../../contracts/lib/extension-waits/extension-check-groups.js';
export type { WaitProvider } from '../../../contracts/lib/extension-waits/extension-check-groups.js';

export const groupExtensionChecks = binding<typeof Group>('waits.group');
