import { describe, expect, test } from 'bun:test';

import { fillGuestInlineWidget } from './inline-widgets.ts';

describe('fillGuestInlineWidget', () => {
  test('fills texts, labels, URLs, block args and service bodies once, and leaves icons, tones and paths alone', () => {
    const filled = fillGuestInlineWidget({
      tone: 'info',
      parts: [
        { icon: 'github' },
        { text: 'Build #{id}', tone: 'success' },
        { badge: '{id}', tone: 'neutral' },
        { button: { icon: 'refresh', label: 'Re-run {id}', title: 'Re-run build {id}', action: { service: { path: '/runs/rerun', body: { id: '{id}', ids: ['{id}'], n: 1 } } } } },
      ],
      action: { block: { name: 'RunCard', args: { id: '{id}' } } },
    }, { id: '{url}"\\' });
    expect(filled).toEqual({
      tone: 'info',
      parts: [
        { icon: 'github' },
        { text: 'Build #{url}"\\', tone: 'success' },
        { badge: '{url}"\\', tone: 'neutral' },
        { button: { icon: 'refresh', label: 'Re-run {url}"\\', title: 'Re-run build {url}"\\', action: { service: { path: '/runs/rerun', body: { id: '{url}"\\', ids: ['{url}"\\'], n: 1 } } } } },
      ],
      action: { block: { name: 'RunCard', args: { id: '{url}"\\' } } },
    });
  });

  test('an unknown placeholder becomes empty', () => {
    expect(fillGuestInlineWidget({ parts: [{ text: 'a{missing}b' }] }, {})).toEqual({ parts: [{ text: 'ab' }] });
  });
});
