import { binding } from '../../native.js';
import { hasErrorProperties, isIncludesMessage } from './inputs.js';
import type { NotificationFailure } from '../../../contracts/lib/notifications/inputs.js';
import type * as Relay from '../../../contracts/lib/notifications/apns-relay-post.js';

const retry = binding<(code: unknown, deadline?: number) => boolean>('account.relayRetry');
const codeOf = (error?: NotificationFailure) =>
  (hasErrorProperties(error?.cause) ? error.cause.code : undefined) ?? error?.code;
export const describeRelayError: typeof Relay.describeRelayError = error => {
  if (error?.name === 'TimeoutError') return 'no answer in 15 s, not retried';
  const code = codeOf(error);
  const message = error?.message ?? String(error);
  if (!code) return message;
  if (!isIncludesMessage(message)) throw new TypeError('message.includes is not a function');
  return message.includes(code) ? message : `${message} (${code})`;
};
export const postToRelay: typeof Relay.postToRelay = async (url, body, label, deadline = {}) => {
  function post() {
    const ms = deadline.deadlineAt === undefined ? 15000 : Math.min(15000, Math.floor(deadline.deadlineAt - Date.now()));
    if (ms <= 0) throw new Error('the push deadline passed before the request was sent');
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(ms) });
  }
  try { return await post(); } catch (error) {
    const code = hasErrorProperties(error) ? codeOf(error) : undefined;
    if (!retry(code, deadline.deadlineAt)) throw error;
    console.warn(`${label} unreachable (${code}), retrying in 5 s`);
    await new Promise(resolve => setTimeout(resolve, 5000));
    return post();
  }
};
export const trimmedEnv = (name: string) => process.env[name]?.trim() || null;
export const normalizePem = (value: string) => value.replaceAll('\\n', '\n').trim();
