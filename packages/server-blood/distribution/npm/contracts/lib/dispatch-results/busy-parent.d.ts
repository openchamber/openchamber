import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { DispatchEntry } from './runtime.js';
export declare const BUSY_PARENT_RECHECK_MS = 5000;
type ActivityProbe = Pick<SessionActivityProbe, 'fetchActiveSessionStatuses'>;
export declare const createBusyParentGate: (activityProbe: ActivityProbe) => (entry: DispatchEntry) => Promise<boolean>;
export {};
