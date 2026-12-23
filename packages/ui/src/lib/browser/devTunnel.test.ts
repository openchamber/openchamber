import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

let apiBaseUrl = 'https://remote.example.test';
let sshForwarded = false;

type TunnelResult = { localPort: number; reused: boolean } | Error;
type DesktopTunnelArgs = { baseUrl?: string; port?: number; upstream?: string; relay?: boolean; targetKey?: string };
type RelayEvent = { connectionId: string; remotePort: number; upstream: string; message: { type: string; data?: ArrayBuffer } };
type RelaySocketFixture = {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: ArrayBuffer | string }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  send: ReturnType<typeof mock>;
  close: ReturnType<typeof mock>;
  readyState: number;
};

let tunnelResult: TunnelResult = { localPort: 52418, reused: false };
let desktopArgs: DesktopTunnelArgs | undefined;
let relayActive = false;
let openedRelayUrl = '';
let refreshedBaseUrl = '';
let refreshUrlAuth = async (baseUrl: string) => { refreshedBaseUrl = baseUrl; return 'url-token'; };
let relayHandler: ((event: RelayEvent) => void) | null = null;
const relayPosts: Array<{ connectionId: string; message: { type: string; data?: ArrayBuffer } }> = [];
const relaySocket: RelaySocketFixture = { binaryType: 'arraybuffer', onopen: null, onmessage: null, onerror: null, onclose: null, send: mock(() => {}), close: mock(() => {}), readyState: 0 };
let mobilePort = 49218;
let mobileTunnelPath = '';
let mobileOpens = 0;
let stopMobileTunnel: (() => void) | null = null;
mock.module('./mobileDevTunnel', () => ({
  openMobileDevTunnel: async (path: string, onStopped: () => void) => {
    mobileTunnelPath = path;
    stopMobileTunnel = onStopped;
    mobileOpens += 1;
    if (mobilePort <= 0) throw new Error('native listener unavailable');
    return mobilePort;
  },
  closeMobileDevTunnels: () => {},
}));
mock.module('@/lib/desktopNative', () => ({
  invokeDesktopCommand: mock(async (_command: string, args?: DesktopTunnelArgs) => {
    desktopArgs = args;
    if (tunnelResult instanceof Error) throw tunnelResult;
    return tunnelResult;
  }),
  listenForDesktopRelayDevTunnels: (handler: typeof relayHandler) => { relayHandler = handler; return true; },
  postDesktopRelayDevTunnelMessage: (connectionId: string, message: { type: string; data?: ArrayBuffer }) => relayPosts.push({ connectionId, message }),
}));
mock.module('@/lib/relay/runtime-tunnel', () => ({
  isRelayModeActive: () => relayActive,
  getActiveRelayTunnel: () => relayActive ? {} : null,
}));
mock.module('@/lib/relay/runtime-socket', () => ({ openRuntimeWebSocket: (url: string) => { openedRelayUrl = url; return relaySocket; } }));
mock.module('@/lib/runtime-auth', () => ({
  buildRuntimeAuthHeaders: async (headers: Headers) => headers,
  getRuntimeBearerTokenSync: () => 'token',
  getRuntimeExtraHeadersSync: () => ({}),
  isRuntimeRelayPending: () => false,
  readInjectedRuntimeApiBaseUrl: () => '',
  refreshRuntimeUrlAuthToken: (baseUrl: string) => refreshUrlAuth(baseUrl),
}));
mock.module('@/lib/runtime-url', () => ({ getRuntimeUrlResolver: () => ({
  api: (path: string) => path === '/api/dev-servers'
    ? `data:application/json,${encodeURIComponent(JSON.stringify({ servers: [{ port: 4311, url: 'http://localhost:4311/', command: 'vite' }] }))}`
    : path,
  websocket: (path: string) => `openchamber-ui://app${path}&oc_url_token=test`,
}) }));
mock.module('@/lib/runtime-switch', () => ({
  getRuntimeApiBaseUrl: () => apiBaseUrl,
  getRuntimeKey: () => relayActive ? 'host:exe' : `url:${apiBaseUrl}`,
  isSshForwardedRuntime: () => sshForwarded,
  subscribeRuntimeEndpointChanged: () => () => {},
}));

const {
  DevTunnelUnavailableError,
  isRemoteWebLoopbackUrl,
  reachesDevServersThroughTunnel,
  resolveBrowsableUrl,
  resolveIframeBrowserUrl,
  shouldTunnelLoopbackUrl,
  isPreviewUnreachableFromHere,
  canOpenFrameExternally,
  frameExternalUrl,
  hubThatRefusedPreview,
  opensPreviewOutsideTheApp,
  tunnelsInThisBrowser,
  toDisplayUrl,
} = await import('./devTunnel');

const MACHINE = '/nodes/a1b2c3d4e5f6/home/me/app';

const asDesktop = (value: boolean) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: value
      ? { __OPENCHAMBER_ELECTRON__: true, __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:3901', location: { href: 'http://127.0.0.1:3901/' } }
      : { location: { href: 'http://127.0.0.1:3901/' } },
  });
};

const asMobile = () => {
  asDesktop(false);
  Object.assign(globalThis.window, {
    Capacitor: { isNativePlatform: () => true },
  });
};

describe('loopback navigations against a remote instance', () => {
  beforeEach(() => {
    apiBaseUrl = 'https://remote.example.test';
    sshForwarded = false;
    tunnelResult = { localPort: 52418, reused: false };
    mobilePort = 49218;
    mobileTunnelPath = '';
    mobileOpens = 0;
    desktopArgs = undefined;
    relayActive = false;
    relayPosts.length = 0;
    openedRelayUrl = '';
    refreshedBaseUrl = '';
    refreshUrlAuth = async (baseUrl: string) => { refreshedBaseUrl = baseUrl; return 'url-token'; };
    asDesktop(true);
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });

  test('a page reached through a tunnel keeps its other ports on the host', () => {
    expect(shouldTunnelLoopbackUrl('http://localhost:4322/docs/')).toBe(true);
  });

  test('an SSH-forwarded API opens previews through the remote tunnel', async () => {
    apiBaseUrl = 'http://127.0.0.1:54000';
    sshForwarded = true;
    const original = 'http://localhost:5173/';

    expect(await resolveBrowsableUrl(original)).toBe('http://openchamber-preview.localhost:52418/');
    expect(desktopArgs?.baseUrl).toBe(apiBaseUrl);
    expect(desktopArgs?.port).toBe(5173);
    expect(reachesDevServersThroughTunnel()).toBe(true);
    expect(shouldTunnelLoopbackUrl('http://localhost:4322/docs/')).toBe(true);
  });

  test('a second local API does not tunnel its dev servers', async () => {
    apiBaseUrl = 'http://127.0.0.1:54000';
    const original = 'http://localhost:5174/';

    expect(await resolveBrowsableUrl(original)).toBe(original);
    expect(desktopArgs).toBeUndefined();
    expect(reachesDevServersThroughTunnel()).toBe(false);
    expect(shouldTunnelLoopbackUrl(original)).toBe(false);
  });

  test('a tunnel port is this machine on purpose and is left alone', async () => {
    const tunneled = await resolveBrowsableUrl('http://localhost:3000/');
    expect(tunneled).toBe('http://openchamber-preview.localhost:52418/');
    // Following a link inside the tunnelled page must not tunnel the tunnel.
    expect(shouldTunnelLoopbackUrl(tunneled)).toBe(false);
    // And the address bar still shows what was asked for.
    expect(toDisplayUrl(tunneled)).toBe('http://localhost:3000/');
  });

  test('preserves paths, queries and fragments while hiding the preview origin', async () => {
    const original = 'http://localhost:3000/docs/page?q=1#section';
    const tunneled = await resolveBrowsableUrl(original);
    expect(tunneled).toBe('http://openchamber-preview.localhost:52418/docs/page?q=1#section');
    expect(shouldTunnelLoopbackUrl(tunneled)).toBe(false);
    expect(toDisplayUrl(tunneled)).toBe(original);
    expect(toDisplayUrl('http://openchamber-preview.localhost.example.com:52418/docs/')).toBe('http://openchamber-preview.localhost.example.com:52418/docs/');
  });

  test('a public address is not loopback at all', () => {
    expect(shouldTunnelLoopbackUrl('https://openchamber.dev/docs/')).toBe(false);
  });

  test('an implicit port is the port the scheme means, not nothing', () => {
    // http://localhost/ is port 80 on the host, and must be tunnelled like any
    // other. Reading it as 0 would send the view to this machine instead.
    expect(shouldTunnelLoopbackUrl('http://localhost/')).toBe(true);
    expect(shouldTunnelLoopbackUrl('https://localhost/')).toBe(true);
  });

  test('a failed tunnel is reported, never answered by this machine', async () => {
    tunnelResult = new Error('discovery unavailable');
    let failed = false;
    try {
      // A port no earlier test opened: a successful tunnel is cached per target.
      await resolveBrowsableUrl('http://localhost:3100/');
    } catch (error) {
      failed = error instanceof DevTunnelUnavailableError;
    }
    // Falling back to the plain loopback URL would show whatever runs on that
    // port here, under the address of a server on another machine.
    expect(failed).toBe(true);
  });

  test('a relay-only runtime asks Electron for a local relay bridge', async () => {
    relayActive = true;
    apiBaseUrl = 'openchamber-ui://app';
    const resolved = await resolveBrowsableUrl('http://localhost:4322/docs/');
    expect(resolved).toBe('http://openchamber-preview.localhost:52418/docs/');
    expect(shouldTunnelLoopbackUrl(resolved)).toBe(false);
    expect(toDisplayUrl(resolved)).toBe('http://localhost:4322/docs/');
    expect(desktopArgs?.relay).toBe(true);
    expect(desktopArgs?.targetKey).toBe('host:exe');
    expect(desktopArgs?.port).toBe(4322);

    relayHandler?.({ connectionId: 'connection-1', remotePort: 4322, upstream: 'host', message: { type: 'connect' } });
    await Promise.resolve();
    await Promise.resolve();
    relaySocket.onopen?.();
    expect(refreshedBaseUrl).toBe('openchamber-ui://app');
    expect(openedRelayUrl).toContain('/api/dev-tunnel?port=4322&oc_url_token=test');
    expect(relayPosts.some((entry) => entry.connectionId === 'connection-1' && entry.message.type === 'ready')).toBe(true);
  });

  test('a local disconnect during auth does not leave an orphan relay socket', async () => {
    relayActive = true;
    apiBaseUrl = 'openchamber-ui://app';
    let finishAuth = () => {};
    refreshUrlAuth = () => new Promise<string>((resolve) => { finishAuth = () => resolve('url-token'); });

    relayHandler?.({ connectionId: 'connection-cancelled', remotePort: 4322, upstream: 'host', message: { type: 'connect' } });
    relayHandler?.({ connectionId: 'connection-cancelled', remotePort: 4322, upstream: 'host', message: { type: 'close' } });
    finishAuth();
    await Promise.resolve();
    await Promise.resolve();

    expect(openedRelayUrl).toBe('');
  });

  test('a space\'s loopback is tunnelled on a local instance too, under the space prefix', async () => {
    apiBaseUrl = 'http://127.0.0.1:3901';
    const space = '/spaces/84369ed6edda/bait';
    expect(shouldTunnelLoopbackUrl('http://localhost:4321/', space)).toBe(true);
    expect(shouldTunnelLoopbackUrl('http://localhost:4321/', '/Users/me/bait')).toBe(false);

    const tunneled = await resolveBrowsableUrl('http://localhost:4321/shop', space);
    expect(tunneled).toBe('http://openchamber-preview.localhost:52418/shop');
    expect(desktopArgs?.upstream).toBe('space:84369ed6edda');
    expect(desktopArgs?.port).toBe(4321);
    expect(shouldTunnelLoopbackUrl(tunneled, space)).toBe(false);
    expect(toDisplayUrl(tunneled)).toBe('http://localhost:4321/shop');
    // The host's own port on a local instance is still this machine.
    expect(await resolveBrowsableUrl('http://localhost:4321/shop', '/Users/me/bait')).toBe('http://localhost:4321/shop');
  });

  test('a space\'s relay tunnel dials the space prefix', async () => {
    relayActive = true;
    apiBaseUrl = 'openchamber-ui://app';
    relayHandler?.({ connectionId: 'connection-space', remotePort: 4321, upstream: 'space:84369ed6edda', message: { type: 'connect' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(openedRelayUrl).toContain(`/api/dev-tunnel?port=4321&directory=${encodeURIComponent('/spaces/84369ed6edda')}&oc_url_token=test`);
  });

  test('a machine\'s relay tunnel dials the machine\'s root, and an unknown upstream is closed at once', async () => {
    relayActive = true;
    apiBaseUrl = 'openchamber-ui://app';
    relayHandler?.({ connectionId: 'connection-machine', remotePort: 4321, upstream: 'node:a1b2c3d4e5f6', message: { type: 'connect' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(openedRelayUrl).toContain(`/api/dev-tunnel?port=4321&directory=${encodeURIComponent('/nodes/a1b2c3d4e5f6')}&oc_url_token=test`);
    relayHandler?.({ connectionId: 'connection-odd', remotePort: 4321, upstream: 'node:../x', message: { type: 'connect' } });
    expect(relayPosts.some((entry) => entry.connectionId === 'connection-odd' && entry.message.type === 'close')).toBe(true);
  });

  test('a machine\'s loopback is tunnelled through the hub under the machine\'s key, apart from the hub\'s own port', async () => {
    apiBaseUrl = 'http://127.0.0.1:3901';
    expect(shouldTunnelLoopbackUrl('http://localhost:4330/', MACHINE)).toBe(true);
    const tunneled = await resolveBrowsableUrl('http://localhost:4330/shop', MACHINE);
    expect(tunneled).toBe('http://openchamber-preview.localhost:52418/shop');
    expect(desktopArgs).toMatchObject({ baseUrl: 'http://127.0.0.1:3901', port: 4330, upstream: 'node:a1b2c3d4e5f6' });
    expect(toDisplayUrl(tunneled)).toBe('http://localhost:4330/shop');
    expect(await resolveBrowsableUrl('http://localhost:4330/shop', '/Users/me/app')).toBe('http://localhost:4330/shop');
  });

  test('a machine\'s page opens in the system browser only from the hub\'s own computer', () => {
    apiBaseUrl = 'http://127.0.0.1:3901';
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(true);
    expect(opensPreviewOutsideTheApp('/Users/me/app')).toBe(true);
    expect(opensPreviewOutsideTheApp('/spaces/84369ed6edda/bait')).toBe(false);
    apiBaseUrl = 'https://remote.example.test';
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(false);
    expect(opensPreviewOutsideTheApp('/Users/me/app')).toBe(true);
  });

  test('a local instance resolves its own loopback correctly', async () => {
    apiBaseUrl = 'http://127.0.0.1:3901';
    expect(shouldTunnelLoopbackUrl('http://localhost:4322/docs/')).toBe(false);
    expect(reachesDevServersThroughTunnel()).toBe(false);
    expect(await resolveBrowsableUrl('http://localhost:4322/docs/')).toBe('http://localhost:4322/docs/');
    expect(desktopArgs).toBeUndefined();
  });

  test('nothing is tunneled outside the desktop shell', () => {
    asDesktop(false);
    expect(shouldTunnelLoopbackUrl('http://localhost:4322/docs/')).toBe(false);
  });

  test('concurrent opens to the same mobile dev server share one listener', async () => {
    asMobile();
    const [first, second] = await Promise.all([
      resolveBrowsableUrl('http://localhost:5188/a'),
      resolveBrowsableUrl('http://localhost:5188/b'),
    ]);
    expect(first).toBe('http://127.0.0.1:49218/a');
    expect(second).toBe('http://127.0.0.1:49218/b');
    expect(mobileOpens).toBe(1);
  });

  test('a native phone opens the host dev server on its own loopback origin', async () => {
    asMobile();
    const resolved = await resolveBrowsableUrl('http://localhost:5173/docs?p=2#top');
    expect(resolved).toBe('http://127.0.0.1:49218/docs?p=2#top');
    expect(mobileTunnelPath).toBe('/api/dev-tunnel?port=5173');
    expect(toDisplayUrl(resolved)).toBe('http://localhost:5173/docs?p=2#top');
    expect(isRemoteWebLoopbackUrl('http://localhost:5173/docs')).toBe(true);
    expect(desktopArgs).toBeUndefined();
  });

  test('a phone on the relay tunnels although its runtime base is its own localhost origin', async () => {
    asMobile();
    relayActive = true;
    apiBaseUrl = 'https://localhost';
    expect(isRemoteWebLoopbackUrl('http://localhost:5199/')).toBe(true);
    expect(await resolveBrowsableUrl('http://localhost:5199/')).toBe('http://127.0.0.1:49218/');
    expect(mobileTunnelPath).toBe('/api/dev-tunnel?port=5199');
  });

  test('a phone listener the system took away is opened anew on the next navigation', async () => {
    asMobile();
    expect(await resolveBrowsableUrl('http://localhost:5177/')).toBe('http://127.0.0.1:49218/');
    stopMobileTunnel?.();
    mobilePort = 49219;
    expect(await resolveBrowsableUrl('http://localhost:5177/')).toBe('http://127.0.0.1:49219/');
    expect(mobileOpens).toBe(2);
  });

  test('the phone reaches isolated spaces through the allowed space tunnel path', async () => {
    asMobile();
    apiBaseUrl = 'openchamber-ui://app';
    const space = '/spaces/84369ed6edda/bait';
    const resolved = await resolveBrowsableUrl('http://localhost:4310/', space);
    expect(resolved).toBe('http://127.0.0.1:49218/');
    expect(mobileTunnelPath).toBe('/api/dev-tunnel?port=4310&directory=%2Fspaces%2F84369ed6edda');
    expect(isPreviewUnreachableFromHere(space)).toBe(false);
  });

  test('the phone reaches a machine\'s dev server through the hub, under the machine\'s key', async () => {
    asMobile();
    apiBaseUrl = 'openchamber-ui://app';
    expect(await resolveBrowsableUrl('http://localhost:4311/', MACHINE)).toBe('http://127.0.0.1:49218/');
    expect(mobileTunnelPath).toBe('/api/dev-tunnel?port=4311&directory=%2Fnodes%2Fa1b2c3d4e5f6');
    expect(isPreviewUnreachableFromHere(MACHINE)).toBe(false);
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(false);
  });

  test('a failed native listener never falls back to the phone dev server', async () => {
    asMobile();
    mobilePort = 0;
    await expect(resolveBrowsableUrl('http://localhost:64111/')).rejects.toBeInstanceOf(DevTunnelUnavailableError);
  });

  test('a same-origin hosted web runtime refuses to load client loopback in an iframe', () => {
    apiBaseUrl = '';
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { href: 'https://openchamber.example.test/', origin: 'https://openchamber.example.test' } },
    });

    expect(isRemoteWebLoopbackUrl('http://localhost:4322/docs/')).toBe(true);
    expect(resolveIframeBrowserUrl('http://localhost:4322/docs/')).toBe('');
  });

  test('a local hosted web runtime can still open its own loopback pages', () => {
    apiBaseUrl = '';
    asDesktop(false);

    expect(isRemoteWebLoopbackUrl('http://localhost:4322/docs/')).toBe(false);
    expect(resolveIframeBrowserUrl('http://localhost:4322/docs/')).toBe('http://localhost:4322/docs/');
  });

  test('a space\'s loopback is out of reach from any browser tab, local instance or not', () => {
    apiBaseUrl = '';
    asDesktop(false);
    const space = '/spaces/84369ed6edda/bait';
    expect(isRemoteWebLoopbackUrl('http://localhost:4321/', space)).toBe(true);
    expect(resolveIframeBrowserUrl('http://localhost:4321/', space)).toBe('');
    expect(isPreviewUnreachableFromHere(space)).toBe(true);
    expect(isPreviewUnreachableFromHere('/Users/me/bait')).toBe(false);
    // A public page in a space's tab is still just a page.
    expect(resolveIframeBrowserUrl('https://openchamber.dev/', space)).toBe('https://openchamber.dev/');
    asDesktop(true);
    expect(isPreviewUnreachableFromHere(space)).toBe(false);
  });

  test('a browser on the hub\'s own computer opens a machine\'s page through a listener the hub binds', async () => {
    apiBaseUrl = '';
    asDesktop(false);
    const asked: Array<[string, number]> = [];
    const answer = (status: number, body: string) => async (directory: string, port: number) => {
      asked.push([directory, port]);
      return new Response(body, { status });
    };
    expect(tunnelsInThisBrowser('http://localhost:4320/', MACHINE)).toBe(true);
    expect(isPreviewUnreachableFromHere(MACHINE)).toBe(false);
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(true);

    const resolved = await resolveBrowsableUrl('http://localhost:4320/shop?a=1', MACHINE, answer(200, '{"url":"http://openchamber-preview.localhost:49152"}'));
    expect(resolved).toBe('http://openchamber-preview.localhost:49152/shop?a=1');
    expect(toDisplayUrl(resolved)).toBe('http://localhost:4320/shop?a=1');
    expect(asked).toEqual([[MACHINE, 4320]]);

    await expect(resolveBrowsableUrl('http://localhost:4321/', MACHINE, answer(403, '{"code":"preview_not_local"}'))).rejects.toBeInstanceOf(DevTunnelUnavailableError);
    const failure = (status: number, body: string) => resolveBrowsableUrl('http://localhost:4321/', MACHINE, answer(status, body)).then(
      () => 'resolved',
      (error: unknown) => (error instanceof DevTunnelUnavailableError ? { onlyOnHub: error.onlyOnHub, retryable: error.retryable } : 'other'),
    );
    expect(await failure(503, '{"code":"node_unreachable"}')).toEqual({ onlyOnHub: null, retryable: true });
    expect(await failure(404, '{"code":"node_not_found"}')).toEqual({ onlyOnHub: null, retryable: false });
    expect(tunnelsInThisBrowser('http://localhost:4320/', MACHINE)).toBe(true);
  });

  test('Open in browser waits for a machine\'s listener and opens a fresh one, never the bare loopback address', async () => {
    apiBaseUrl = '';
    asDesktop(false);
    const fresh = async () => new Response('{"url":"http://openchamber-preview.localhost:49160"}', { status: 200 });
    expect(canOpenFrameExternally('http://localhost:4325/', '', MACHINE)).toBe(false);
    expect(canOpenFrameExternally('http://localhost:4325/', 'http://openchamber-preview.localhost:49155/', MACHINE)).toBe(true);
    expect(await frameExternalUrl('http://localhost:4325/a', 'http://openchamber-preview.localhost:49155/a', MACHINE, fresh)).toBe('http://openchamber-preview.localhost:49160/a');
    expect(canOpenFrameExternally('http://localhost:4325/', '', '/Users/me/app')).toBe(true);
    expect(await frameExternalUrl('http://localhost:4325/a', '', '/Users/me/app', fresh)).toBe('http://localhost:4325/a');
    const offline = async () => new Response('{"code":"node_unreachable"}', { status: 503 });
    await expect(frameExternalUrl('http://localhost:4325/a', 'http://openchamber-preview.localhost:49155/a', MACHINE, offline)).rejects.toBeInstanceOf(DevTunnelUnavailableError);
  });

  test('a remote browser opens the machine through its HTTPS launch URL', async () => {
    apiBaseUrl = '';
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { href: 'https://openchamber.example.test/', origin: 'https://openchamber.example.test' } },
    });
    expect(tunnelsInThisBrowser('http://localhost:4320/', MACHINE)).toBe(true);
    expect(isPreviewUnreachableFromHere(MACHINE)).toBe(false);
    const open = async () => Response.json({ launchUrl: 'https://fixture.preview.example.net/launch' });
    const url = await resolveBrowsableUrl('http://localhost:4320/assets?a=1#top', MACHINE, open);
    expect(new URL(url).searchParams.get('to')).toBe('/assets?a=1#top');
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(false);
    expect(resolveIframeBrowserUrl('http://localhost:4320/', MACHINE)).toBe('');
  });

  test('a missing domain names the hub and a later navigation can pick up a configured domain', async () => {
    apiBaseUrl = '';
    asDesktop(false);
    expect(tunnelsInThisBrowser('http://localhost:4320/', MACHINE)).toBe(true);
    const refused = await resolveBrowsableUrl('http://localhost:4320/', MACHINE, async () => new Response('{"code":"preview_not_local","hub":"laptop"}', { status: 403 }))
      .catch((error: unknown) => error);
    expect(refused instanceof DevTunnelUnavailableError ? { onlyOnHub: refused.onlyOnHub, retryable: refused.retryable } : 'other')
      .toEqual({ onlyOnHub: 'laptop', retryable: false });
    expect(hubThatRefusedPreview()).toBe('laptop');
    expect(tunnelsInThisBrowser('http://localhost:4320/', MACHINE)).toBe(true);
    expect(isPreviewUnreachableFromHere(MACHINE)).toBe(false);
    expect(opensPreviewOutsideTheApp(MACHINE)).toBe(false);
  });

  test('public pages are unaffected in a hosted web runtime', () => {
    asDesktop(false);

    expect(isRemoteWebLoopbackUrl('https://example.test/docs/')).toBe(false);
    expect(resolveIframeBrowserUrl('https://example.test/docs/')).toBe('https://example.test/docs/');
  });

  test('a web search loads in the frame, which Google allows only when asked', () => {
    asDesktop(false);

    expect(resolveIframeBrowserUrl('https://www.google.com/search?q=react%20hooks'))
      .toBe('https://www.google.com/search?q=react+hooks&igu=1');
    expect(resolveIframeBrowserUrl('https://www.google.com/maps')).toBe('https://www.google.com/maps');
  });
});
