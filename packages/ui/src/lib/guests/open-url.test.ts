import { afterEach, describe, expect, test } from 'bun:test';

import { markMiniChatWindow } from '@/lib/miniChatWindow';
import { useUIStore } from '@/stores/useUIStore';
import { guestUrlTarget, openGuestLink } from './open-url.ts';

const desktop = { panelAvailable: true, directory: '/work/app', linksInPanel: false };

describe('guestUrlTarget', () => {
  test('a local address opens in the browser panel', () => {
    expect(guestUrlTarget('http://localhost:8088', desktop)).toBe('browser-panel');
    expect(guestUrlTarget('http://127.0.0.1:3000/api', desktop)).toBe('browser-panel');
    expect(guestUrlTarget('http://[::1]:5173', desktop)).toBe('browser-panel');
  });

  test('another site follows the links setting', () => {
    expect(guestUrlTarget('https://github.com/acme/repo', desktop)).toBe('system');
    expect(guestUrlTarget('https://github.com/acme/repo', { ...desktop, linksInPanel: true })).toBe('browser-panel');
  });

  test('without the panel or a project, everything opens in the system browser', () => {
    expect(guestUrlTarget('http://localhost:8088', { ...desktop, panelAvailable: false })).toBe('system');
    expect(guestUrlTarget('http://localhost:8088', { ...desktop, directory: null })).toBe('system');
  });
});

describe('openGuestLink', () => {
  const pull = 'https://github.com/acme/repo/pull/7';
  const tracker = (claims: boolean) => {
    const asked: Array<[string, string | null]> = [];
    return { asked, show: (url: string, directory: string | null) => { asked.push([url, directory]); return claims; } };
  };

  afterEach(() => {
    useUIStore.setState({ openTrackerLinksOnBoard: true });
  });

  test('an issue or pull request link the Tracker can show opens there, as a chat link does', async () => {
    const { asked, show } = tracker(true);
    expect(await openGuestLink(pull, '/work/app', true, show)).toBe(true);
    expect(asked).toEqual([[pull, '/work/app']]);
  });

  test('a link the Tracker cannot show goes on to the browser', async () => {
    const { asked, show } = tracker(false);
    expect(await openGuestLink('https://example.com/docs', '/work/app', true, show)).toBe(false);
    expect(asked).toEqual([['https://example.com/docs', '/work/app']]);
  });

  test('with the Tracker setting off the link skips the Tracker', async () => {
    useUIStore.setState({ openTrackerLinksOnBoard: false });
    const { asked, show } = tracker(true);
    expect(await openGuestLink(pull, '/work/app', true, show)).toBe(false);
    expect(asked).toEqual([]);
  });

  test('Mini Chat has no Tracker beside it, so the link skips it as its chat links do', async () => {
    markMiniChatWindow();
    const { asked, show } = tracker(true);
    expect(await openGuestLink(pull, '/work/app', true, show)).toBe(false);
    expect(asked).toEqual([]);
  });
});
