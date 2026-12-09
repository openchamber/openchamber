import { afterEach, describe, expect, test } from 'bun:test';
import { HostRequestError, type GuestCapability } from '@openchamber/sdk';

import { markMiniChatWindow } from '@/lib/miniChatWindow';
import { useUIStore } from '@/stores/useUIStore';
import { grantedUrlSchemes, guestUrlTarget, openGuestLink, openGuestUrl } from './open-url.ts';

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

describe('openGuestUrl with app URL schemes', () => {
  const extension = (granted: GuestCapability[], urlSchemes?: string[]) => {
    const requested: GuestCapability[] = ['urlSchemes'];
    return { capabilities: { requested, granted }, urlSchemes };
  };
  const desktop = (opened: string[]) => {
    Object.assign(globalThis, { window: { __OPENCHAMBER_DESKTOP__: { openExternal: async (url: string) => { opened.push(url); } } } });
  };
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });

  test('only approved schemes count', () => {
    expect(grantedUrlSchemes(extension(['urlSchemes'], ['slack']))).toEqual(['slack']);
    expect(grantedUrlSchemes(extension([], ['slack']))).toEqual([]);
  });

  test('opens a link in an approved scheme through the system', async () => {
    const opened: string[] = [];
    desktop(opened);
    expect(await openGuestUrl('slack://channel?team=T1', null, false, extension(['urlSchemes'], ['slack']))).toBe(true);
    expect(opened).toEqual(['slack://channel?team=T1']);
  });

  test('refuses a scheme the user did not approve with NOT_GRANTED', async () => {
    const opened: string[] = [];
    desktop(opened);
    for (const guest of [extension([], ['slack']), extension(['urlSchemes'], ['zoommtg'])]) {
      const error = await openGuestUrl('slack://channel', null, false, guest).then(() => null, (reason: unknown) => reason);
      expect(error instanceof HostRequestError && error.code).toBe('NOT_GRANTED');
    }
    expect(opened).toEqual([]);
  });

  test('an approved scheme also opens through openGuestLink, which extensions call', async () => {
    const opened: string[] = [];
    desktop(opened);
    const noTrackerItem = () => false;
    expect(await openGuestLink('slack://channel?team=T1', null, false, noTrackerItem, extension(['urlSchemes'], ['slack']))).toBe(true);
    expect(opened).toEqual(['slack://channel?team=T1']);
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
