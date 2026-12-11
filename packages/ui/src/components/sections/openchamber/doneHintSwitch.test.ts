import { describe, expect, test } from 'bun:test';
import { doneHintSwitchState } from './doneHintSwitch';

describe('Looks done hint switch', () => {
  test('shows the saved value and can be turned off without a classifier', () => {
    expect(doneHintSwitchState({ saved: true, workEnabled: true, jevAvailable: false }))
      .toEqual({ checked: true, disabled: false, showAccessNote: true });
  });

  test('can be turned off while In work is off', () => {
    expect(doneHintSwitchState({ saved: true, workEnabled: false, jevAvailable: true }))
      .toEqual({ checked: true, disabled: false, showAccessNote: false });
  });

  test('turns back on only when the hint can run', () => {
    expect(doneHintSwitchState({ saved: false, workEnabled: false, jevAvailable: true }).disabled).toBe(true);
    expect(doneHintSwitchState({ saved: false, workEnabled: true, jevAvailable: false }).disabled).toBe(true);
    expect(doneHintSwitchState({ saved: false, workEnabled: true, jevAvailable: true }))
      .toEqual({ checked: false, disabled: false, showAccessNote: false });
  });
});
