import { RelayCloseCode } from './protocol';

export const TERMINAL_RELAY_CLOSE_CODES = new Set<number>([
  RelayCloseCode.AuthFailed,
  RelayCloseCode.DuplicateClient,
  RelayCloseCode.LimitExceeded,
]);

export const RELAY_CLOSE_MESSAGES = new Map<number, string>([
  [RelayCloseCode.AuthFailed, 'relay authentication failed'],
  [RelayCloseCode.DuplicateClient, 'relay connection replaced by another client'],
  [RelayCloseCode.LimitExceeded, 'relay connection limit reached'],
]);
