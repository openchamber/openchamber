import { expect, test } from 'bun:test';

import { chatInsetsOfPanels } from './mobileChatInsets';

test('the chat column is inset on the side each panel stands on', () => {
  expect(chatInsetsOfPanels(320, 40, 'ltr')).toEqual({ left: 320, right: 40 });
  expect(chatInsetsOfPanels(320, 40, 'rtl')).toEqual({ left: 40, right: 320 });
});
