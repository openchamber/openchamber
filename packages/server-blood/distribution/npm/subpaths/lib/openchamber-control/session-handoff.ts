import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-control/session-handoff.js';

export const sessionPayload = binding<typeof API.sessionPayload>('control.payload');
export const recoveryHandoff = binding<typeof API.recoveryHandoff>('control.recovery');
export const connectProviderRecovery = binding<typeof API.connectProviderRecovery>('control.connect');
