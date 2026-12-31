import { binding } from '../../native.js';
import type { buildRestartNotification as Build } from '../../../contracts/lib/notifications/restart-notification.js';

export const buildRestartNotification = binding<typeof Build>('account.restartNotice');
