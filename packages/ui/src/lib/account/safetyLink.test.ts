import { describe, expect, test } from 'bun:test';

import { compareSafetyScan, parseSafetyLink, safetyLink } from './safetyLink';

describe('a scanned safety code', () => {
  const shown = { accountId: 'acc_y', root: 'r00t-A_b' };

  test('round-trips the account and root it was drawn from', () => {
    expect(parseSafetyLink(safetyLink(shown))).toEqual(shown);
  });

  test('matches only the root and account on screen', () => {
    expect(compareSafetyScan(safetyLink(shown), shown)).toBe('match');
    expect(compareSafetyScan(safetyLink({ ...shown, root: 'other' }), shown)).toBe('mismatch');
    expect(compareSafetyScan(safetyLink({ ...shown, accountId: 'acc_z' }), shown)).toBe('mismatch');
    expect(compareSafetyScan('openchamber://add-device/x', shown)).toBe('invalid');
  });
});
