import { binding } from '../../native.js';
import type * as Message from '../../../contracts/lib/dispatch-results/message.js';
export type { DispatchOutcome, DispatchResultMessage, ReportCause } from '../../../contracts/lib/dispatch-results/message.js';

export const DISPATCH_RESULT_SOURCE = 'openchamber-session';
export const REPORT_CAUSES = ['asks', 'answer', 'reply', 'stopped', 'hung', 'works'] as const;
export const ASKS_LINE = 'Something it runs waits on an answer or an approval right now.';
export const dispatchResultBody = binding<typeof Message.dispatchResultBody>('dispatch.body');
export const buildDispatchResultMessage: typeof Message.buildDispatchResultMessage = binding<typeof Message.buildDispatchResultMessage>('dispatch.message');
export const escapeAttribute = binding<typeof Message.escapeAttribute>('dispatch.escape');
const makeId = binding<(now: bigint) => string>('dispatch.messageId');
export const createMessageId = (now: number) => makeId((BigInt(now) << 12n) + BigInt(Math.floor(Math.random() * 4096)));
