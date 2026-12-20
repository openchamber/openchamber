import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { HostRequestError, type GuestCapability } from '@openchamber/sdk';

import { markMiniChatWindow } from '@/lib/miniChatWindow';
import { useUIStore } from '@/stores/useUIStore';
import { grantedUrlSchemes, guestUrlTarget, openGuestLink, openGuestUrl, openMachineUrl } from './open-url.ts';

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

describe('openMachineUrl', () => {
  const FOLDER = '/nodes/a1b2c3d4e5f6/home/shop/app';
  const openContextPreview = useUIStore.getState().openContextPreview;
  let opened: string[] = [];
  let previews: string[] = [];
  beforeEach(() => {
    opened = [];
    previews = [];
    Object.assign(globalThis, { window: { location: { href: 'https://hub.example.com/?session=1' }, open: (url: string) => { opened.push(url); } } });
    useUIStore.setState({ openContextPreview: (directory, url) => { previews.push(`${directory} ${url}`); } });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'window');
    useUIStore.setState({ openContextPreview });
  });

  test('a public site opens', async () => {
    for (const url of ['https://example.com/a?b=1', 'http://docs.example.co.uk/']) expect([url, await openMachineUrl(url, FOLDER)]).toEqual([url, true]);
    expect(opened).toEqual(['https://example.com/a?b=1', 'http://docs.example.co.uk/']);
    expect(previews).toEqual([]);
  });

  test('its own localhost opens as that machine\'s page, never as this computer\'s', async () => {
    for (const url of ['http://localhost:3000/', 'http://127.0.0.1:3000/', 'http://2130706433:3000/', 'http://[::1]:3000/']) expect(await openMachineUrl(url, FOLDER)).toBe(true);
    expect(previews).toEqual([`${FOLDER} http://localhost:3000/`, `${FOLDER} http://127.0.0.1:3000/`, `${FOLDER} http://2130706433:3000/`, `${FOLDER} http://[::1]:3000/`]);
    expect(await openMachineUrl('http://localhost:3000/', null)).toBe(false);
    expect(opened).toEqual([]);
  });

  test('the phone has no panel to show that page in, and does not open its own localhost instead', async () => {
    Object.assign(window, { __OPENCHAMBER_SURFACE__: 'mobile' });
    expect(await openMachineUrl('http://localhost:3000/', FOLDER)).toBe(false);
    expect([opened, previews]).toEqual([[], []]);
    expect(await openMachineUrl('https://example.com/', FOLDER)).toBe(true);
  });

  test('an address of this computer, its network, this server or another app does not open', async () => {
    for (const url of [
      'http://127.0.0.2/', 'http://127.1.2.3:3000/', 'http://0x7f000002/', 'http://localhost./', 'http://app.localhost:3000/', 'http://openchamber-preview.localhost:3000/',
      'http://192.168.1.1/', 'http://10.0.0.5:8080/', 'http://172.16.0.1/', 'http://169.254.169.254/', 'http://100.100.1.1/', 'http://8.8.8.8/',
      'http://[::ffff:127.0.0.1]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://router/', 'http://nas.local/', 'http://nas.lan./', 'http://mac.tail1234.ts.net/', 'http://box.home.arpa/',
      'https://hub.example.com/connect?t=x', 'https://HUB.example.com:8443/', 'https://user@hub.example.com./',
      'javascript:alert(1)', 'file:///etc/passwd', 'slack://open', 'openchamber://connect?p=x', 'mailto:a@example.com', '/api/session', 'not a url',
    ]) expect([url, await openMachineUrl(url, FOLDER)]).toEqual([url, false]);
    expect([opened, previews]).toEqual([[], []]);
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
