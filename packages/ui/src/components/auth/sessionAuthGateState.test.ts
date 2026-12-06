import { describe, expect, test } from 'bun:test';
import { failedCheckState, initialGateState } from './sessionAuthGateState';

describe('the auth gate before its first answer', () => {
  test('the desktop window on its own server shows the app at once; every other runtime waits for the check', () => {
    expect(initialGateState(false, true)).toBe('authenticated');
    expect(initialGateState(false, false)).toBe('pending');
    expect(initialGateState(true, false)).toBe('authenticated');
  });

  test('a failed check keeps the desktop window on its app, where the server-unavailable screen speaks for a dead server', () => {
    expect(failedCheckState(true)).toBe('authenticated');
    expect(failedCheckState(false)).toBe('error');
  });
});
