import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_CHAT_LINE_HEIGHT,
  MAX_CHAT_LINE_HEIGHT,
  MIN_CHAT_LINE_HEIGHT,
  clampChatLineHeight,
  getChatLineHeightStyle,
} from './typography';

describe('chat line height helpers', () => {
  test('clamps and rounds percentages to the supported bounds', () => {
    expect(clampChatLineHeight(100)).toBe(DEFAULT_CHAT_LINE_HEIGHT);
    expect(clampChatLineHeight(112.6)).toBe(113);
    expect(clampChatLineHeight(20)).toBe(MIN_CHAT_LINE_HEIGHT);
    expect(clampChatLineHeight(300)).toBe(MAX_CHAT_LINE_HEIGHT);
  });

  test('omits the custom property at the default and carries the scale otherwise', () => {
    expect(getChatLineHeightStyle(DEFAULT_CHAT_LINE_HEIGHT)).toBeUndefined();
    expect(getChatLineHeightStyle(120)).toEqual({
      '--chat-line-height-scale': '1.2',
    });
    expect(getChatLineHeightStyle(40)).toEqual({
      '--chat-line-height-scale': '0.75',
    });
  });
});
