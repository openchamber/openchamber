import { describe, expect, test } from 'bun:test';
import { safetyHoldOf } from './permissionSafetyHold';

describe('the safety net reason on a permission card', () => {
  test('reads the hold and its kind from the line the server puts on the request', () => {
    expect(safetyHoldOf('Held by safety net · git_history')).toEqual({ kind: 'git_history' });
    expect(safetyHoldOf('Held by safety net')).toEqual({ kind: null });
  });

  test('leaves any other message as the request\'s own text', () => {
    for (const message of [undefined, null, '', 'Permission shell needs approval', 'Held by safety net · ', 'held by safety net']) {
      expect(safetyHoldOf(message)).toBeNull();
    }
  });
});
