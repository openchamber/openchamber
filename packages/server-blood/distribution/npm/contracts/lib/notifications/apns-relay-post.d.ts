import type { PushDeadline } from './push-deadline.js';
import type { NotificationFailure } from './inputs.js';
export declare const describeRelayError: (error: NotificationFailure) => {};
export declare const postToRelay: (url: string, body: string, label: string, deadline?: PushDeadline) => Promise<Response>;
export declare const trimmedEnv: (name: string) => string | null;
export declare const normalizePem: (value: string) => string;
