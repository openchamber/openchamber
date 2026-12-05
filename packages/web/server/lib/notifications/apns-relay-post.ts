import { hasErrorProperties, isIncludesMessage, isString } from './inputs.js';
import type { NotificationFailure } from './inputs.js';

const RELAY_TIMEOUT_MS = 15_000;
const RELAY_RETRY_DELAY_MS = 5_000;
const RELAY_NOT_SENT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const relayErrorCode = (error: NotificationFailure | undefined) =>
  (hasErrorProperties(error?.cause) ? error.cause.code : undefined) ?? error?.code;

export const describeRelayError = (error: NotificationFailure) => {
  if (error?.name === 'TimeoutError') {
    return `no answer in ${RELAY_TIMEOUT_MS / 1000} s, not retried`;
  }
  const code = relayErrorCode(error);
  const message = error?.message ?? String(error);
  if (!code) return message;
  if (!isIncludesMessage(message)) throw new TypeError('message.includes is not a function');
  const included: unknown = Function.prototype.call.call(message.includes, message, code);
  return !included ? `${message} (${code})` : message;
};

export const postToRelay = async (url: string, body: string, label: string) => {
  const attempt = () =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  try {
    return await attempt();
  } catch (error) {
    const code = relayErrorCode(hasErrorProperties(error) ? error : undefined);
    if (!isString(code) || !RELAY_NOT_SENT_CODES.has(code)) throw error;
    console.warn(`${label} unreachable (${code}), retrying in ${RELAY_RETRY_DELAY_MS / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, RELAY_RETRY_DELAY_MS));
    return attempt();
  }
};

export const trimmedEnv = (name: string) => {
  const value = process.env[name];
  return isString(value) && value.trim().length > 0 ? value.trim() : null;
};

export const normalizePem = (value: string) => (value.replace(/\\n/g, '\n').trim());
