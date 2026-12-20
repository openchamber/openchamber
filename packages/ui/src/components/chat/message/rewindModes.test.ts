import { expect, test } from 'bun:test';
import { rewindModesFor } from './rewindModes';

test('rewind modes expose only actions the capability supports', () => {
  expect(rewindModesFor(undefined)).toEqual([
    { label: 'chat.revert.actions.conversationAndFiles', files: true },
  ]);
  expect(rewindModesFor(false)).toEqual(rewindModesFor(undefined));
  expect(rewindModesFor(true)).toEqual([
    { label: 'chat.revert.actions.conversationOnly', files: false },
    { label: 'chat.revert.actions.conversationAndFiles', files: true },
  ]);
});
