import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import type * as Keys from '../../../contracts/lib/notifications/session-key.js';

export const sessionKeyFor = (id: string) => id.startsWith('sha256:') ? id : `sha256:${createHash('sha256').update(id).digest('hex')}`;
export const clientSessionKeyFor = (id: string) => sessionKeyFor(`client:${id}`);
const migrate = binding<(input: Parameters<typeof Keys.withHashedSessionKeys>[0], hash: typeof sessionKeyFor) =>
  ReturnType<typeof Keys.withHashedSessionKeys>>('account.sessionKeys');
export const withHashedSessionKeys: typeof Keys.withHashedSessionKeys = input => migrate(input, sessionKeyFor);
