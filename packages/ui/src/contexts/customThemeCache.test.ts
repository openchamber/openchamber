import { describe, expect, test } from 'bun:test';
import { themeListSchema } from '@/lib/theme/definition';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { forgetCachedCustomTheme, isUnconfirmedCustomTheme, readCachedCustomThemes, writeCachedCustomThemes } from './customThemeCache';

const authored = (id: string, variant: 'light' | 'dark', background: string) => ({
  metadata: { id, name: id, variant },
  colors: {
    primary: { base: '#ffcc66' },
    surface: { background, foreground: '#eeeeee', muted: '#181818', mutedForeground: '#999999', elevated: '#202020' },
    interactive: { border: '#333333' },
    status: { error: '#ff6677', warning: '#ffcc66', success: '#88cc66', info: '#66aaff' },
    syntax: { base: { comment: '#999999', keyword: '#aa88ff', string: '#88cc66', number: '#ffcc66', function: '#66aaff', variable: '#eeeeee', type: '#66dddd', operator: '#ff6677' } },
  },
});

const [night, day, other] = themeListSchema.parse([
  authored('my-night', 'dark', '#101010'),
  authored('my-day', 'light', '#fafafa'),
  authored('unused', 'dark', '#000000'),
]);

describe('the custom theme cache', () => {
  test('keeps the selected light and dark themes per runtime, so the first render can use them', () => {
    writeCachedCustomThemes('runtime-a', [night, day, other], ['my-day', 'my-night'], true);
    expect(readCachedCustomThemes('runtime-a').map((theme) => theme.metadata.id).sort()).toEqual(['my-day', 'my-night']);
    expect(readCachedCustomThemes('runtime-a').find((theme) => theme.metadata.id === 'my-night')?.colors.surface.background).toBe('#101010');
    expect(readCachedCustomThemes('runtime-b')).toEqual([]);
  });

  test('forgets a selected theme the server no longer lists, and reads a damaged value as nothing', () => {
    writeCachedCustomThemes('runtime-c', [night], ['my-night'], true);
    writeCachedCustomThemes('runtime-c', [other], ['my-night'], true);
    expect(readCachedCustomThemes('runtime-c')).toEqual([]);
    getSafeStorage().setItem('oc.custom-themes.v1.runtime-d', '{broken');
    expect(readCachedCustomThemes('runtime-d')).toEqual([]);
  });

  test('marks what it read as unconfirmed, and a window that has not confirmed the list keeps the stored copy', () => {
    writeCachedCustomThemes('runtime-e', [night], ['my-night'], true);
    const [cached] = readCachedCustomThemes('runtime-e');
    expect(isUnconfirmedCustomTheme(cached)).toBe(true);
    expect(isUnconfirmedCustomTheme(night)).toBe(false);
    writeCachedCustomThemes('runtime-e', [], ['my-night'], false);
    expect(readCachedCustomThemes('runtime-e').map((theme) => theme.metadata.id)).toEqual(['my-night']);
  });

  test('a theme deleted before the list was confirmed does not come back on the next launch', () => {
    writeCachedCustomThemes('runtime-f', [night, day], ['my-night', 'my-day'], true);
    forgetCachedCustomTheme('runtime-f', 'my-night');
    expect(readCachedCustomThemes('runtime-f').map((theme) => theme.metadata.id)).toEqual(['my-day']);
  });
});
