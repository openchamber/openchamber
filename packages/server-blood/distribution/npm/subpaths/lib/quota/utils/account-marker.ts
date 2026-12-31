import { createHmac, randomBytes } from 'node:crypto';
import type * as Markers from '../../../../contracts/lib/quota/utils/account-marker.js';

const key = randomBytes(32);
function marker(fields: unknown[]) {
  return createHmac('sha256', key).update(fields.join('\0')).digest('hex').slice(0, 32);
}
export const claudeAccountMarkerOf: typeof Markers.claudeAccountMarkerOf = credential =>
  marker(['claude', credential.accessToken, credential.refreshToken]);
export const codexAccountMarkerOf: typeof Markers.codexAccountMarkerOf = credential =>
  marker(['codex', `${credential.accessToken}`, credential.accountId || '']);
