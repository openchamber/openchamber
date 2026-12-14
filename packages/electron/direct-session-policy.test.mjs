import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDirectSessionHealthUrl,
  classifyDirectSessionDiscovery,
  classifyDirectSessionIdentity,
  directAssetAcceptIsDocument,
  directAssetAllowsContentType,
  directAssetClassForHostUrl,
  directAssetClassForPath,
  directAssetRequestHeaders,
  directAssetResponseHeaders,
  directAssetStatusAllowed,
  directAssetToken,
  directAssetUrl,
  directDocumentGrantForHostUrl,
  directSessionAllowsLoginWindowUrl,
  directSessionAllowsWebSocketRoute,
  directSessionBodyKind,
  directSessionCanSignIn,
  directSessionHostUrl,
  directSessionLoginUrl,
  directSessionOptIn,
  directSessionOptInHostIds,
  directSessionPartition,
  directSessionResponseHeaders,
  directSessionRuntimeHostId,
  findDirectSessionHost,
  isDirectSessionRedirectRefusal,
  matchesDirectSessionHost,
  normalizeDirectSessionSocketUrl,
  normalizeDirectSessionUrl,
  sanitizeDirectSessionRequestHeaders,
} from './direct-session-policy.mjs';

const host = (overrides = {}) => ({
  id: 'host-a',
  label: 'Edge A',
  url: 'https://edge.example/instance',
  apiUrl: 'https://edge.example/instance',
  serverId: 'server-a',
  clientToken: 'oc_client_secret',
  requestHeaders: { 'x-proxy-token': 'saved-secret' },
  ...overrides,
});

test('only an https URL without embedded credentials is a direct-session target', () => {
  assert.equal(normalizeDirectSessionUrl('https://edge.example/a#frag')?.toString(), 'https://edge.example/a');
  assert.equal(normalizeDirectSessionUrl('http://edge.example/a'), null);
  assert.equal(normalizeDirectSessionUrl('https://user:pass@edge.example/a'), null);
  assert.equal(normalizeDirectSessionUrl('edge.example/a'), null);
});

test('opt-in needs the saved id, an https host and a known server identity', () => {
  const ids = ['host-a', 'host-relay'];
  assert.equal(directSessionOptIn(host(), ids), true);
  assert.equal(directSessionOptIn(host(), []), false);
  assert.equal(directSessionOptIn(host({ url: 'http://edge.example', apiUrl: 'http://edge.example' }), ids), false);
  assert.equal(directSessionOptIn(host({ serverId: '' }), ids), false);
  assert.equal(directSessionOptIn(host({ relay: { serverId: 'relay-a' } }), ids), false);
  assert.equal(directSessionOptIn(host({ id: 'other-host' }), ids), false);
});

test('opt-in ids are trimmed, de-duplicated and non-strings dropped', () => {
  assert.deepEqual(directSessionOptInHostIds([' a ', 'a', '', 3, null, 'b']), ['a', 'b']);
  assert.deepEqual(directSessionOptInHostIds('nope'), []);
});

test('a partition is stable per saved connection and distinct between hosts', () => {
  assert.equal(directSessionPartition('host-a'), 'persist:openchamber-direct-host-a');
  assert.equal(directSessionPartition('host-a'), directSessionPartition('host-a'));
  assert.notEqual(directSessionPartition('host-a'), directSessionPartition('host-b'));
  assert.throws(() => directSessionPartition(''));
});

test('the login window starts on the exact configured origin and path', () => {
  assert.equal(directSessionLoginUrl(host()), 'https://edge.example/instance');
  assert.equal(directSessionLoginUrl(host({ apiUrl: 'https://edge.example/other' })), 'https://edge.example/other');
  assert.equal(directSessionLoginUrl(host({ url: 'http://edge.example', apiUrl: 'http://edge.example' })), null);
});

test('the identity probe keeps the path prefix and drops query and hash', () => {
  assert.equal(buildDirectSessionHealthUrl(host()), 'https://edge.example/instance/health');
  assert.equal(buildDirectSessionHealthUrl(host({ url: 'https://edge.example', apiUrl: 'https://edge.example' })), 'https://edge.example/health');
  assert.equal(buildDirectSessionHealthUrl(host({ url: 'https://edge.example/instance/?t=secret', apiUrl: 'https://edge.example/instance/?t=secret' })), 'https://edge.example/instance/health');
});

test('host matching stays on the origin and inside the path prefix', () => {
  assert.equal(matchesDirectSessionHost(host(), 'https://edge.example/instance/api/x'), true);
  assert.equal(matchesDirectSessionHost(host(), 'https://edge.example/instance'), true);
  assert.equal(matchesDirectSessionHost(host(), 'https://edge.example/instance-health'), false);
  assert.equal(matchesDirectSessionHost(host(), 'https://other.example/instance/api/x'), false);
  assert.equal(matchesDirectSessionHost(host(), 'http://edge.example/instance/api/x'), false);
});

test('the longest matching saved path wins, and non-opted hosts never match', () => {
  const hosts = [
    host(),
    host({ id: 'host-b', url: 'https://edge.example/instance/nested', apiUrl: 'https://edge.example/instance/nested' }),
  ];
  assert.equal(findDirectSessionHost(hosts, 'https://edge.example/instance/nested/api', ['host-a', 'host-b'])?.id, 'host-b');
  assert.equal(findDirectSessionHost(hosts, 'https://edge.example/instance/other', ['host-a', 'host-b'])?.id, 'host-a');
  assert.equal(findDirectSessionHost(hosts, 'https://edge.example/instance/other', []), null);
  assert.equal(findDirectSessionHost(hosts, 'https://evil.example/instance/other', ['host-a']), null);
});

test('a runtime key names a saved host only for host: keys', () => {
  assert.equal(directSessionRuntimeHostId('host:abc'), 'abc');
  assert.equal(directSessionRuntimeHostId('url:https://edge.example'), null);
  assert.equal(directSessionRuntimeHostId(''), null);
});

test('identity is verified only by the expected server answering for itself', () => {
  const base = { expectedServerId: 'server-a', status: 200, ok: true, payload: { serverId: 'server-a' } };
  assert.equal(classifyDirectSessionIdentity(base), 'verified');
  assert.equal(classifyDirectSessionIdentity({ ...base, payload: { serverId: 'server-b' } }), 'identity-mismatch');
  assert.equal(classifyDirectSessionIdentity({ ...base, payload: {} }), 'wrong-service');
  assert.equal(classifyDirectSessionIdentity({ ...base, status: 302, ok: false, redirected: true }), 'not-authenticated');
  assert.equal(classifyDirectSessionIdentity({ ...base, status: 401, ok: false }), 'not-authenticated');
  assert.equal(classifyDirectSessionIdentity({ ...base, status: 502, ok: false }), 'unavailable');
  assert.equal(classifyDirectSessionIdentity({ ...base, expectedServerId: '' }), 'identity-unavailable');
});

test('a first sign-in reports a discovered identity instead of deciding it', () => {
  const base = { status: 200, ok: true, payload: { serverId: 'server-a' } };
  assert.equal(classifyDirectSessionDiscovery(base), 'discovered');
  assert.equal(classifyDirectSessionDiscovery({ ...base, payload: {} }), 'wrong-service');
  assert.equal(classifyDirectSessionDiscovery({ ...base, status: 401, ok: false }), 'not-authenticated');
  assert.equal(classifyDirectSessionDiscovery({ ...base, status: 302, ok: false, redirected: true }), 'not-authenticated');
  assert.equal(classifyDirectSessionDiscovery({ ...base, status: 502, ok: false }), 'unavailable');
});

test('a proxy sign-in needs a saved https direct host, not an opt-in', () => {
  assert.equal(directSessionCanSignIn(host()), true);
  assert.equal(directSessionCanSignIn(host({ serverId: '' })), true);
  assert.equal(directSessionCanSignIn(host({ url: 'http://edge.example', apiUrl: 'http://edge.example' })), false);
  assert.equal(directSessionCanSignIn(host({ relay: { serverId: 'relay-a' } })), false);
  assert.equal(directSessionCanSignIn(host({ id: '' })), false);
});

test('request headers keep app credentials but drop cookie and hop-by-hop fields', () => {
  assert.deepEqual(sanitizeDirectSessionRequestHeaders([
    ['Authorization', 'Bearer oc_client_secret'],
    ['X-Proxy-Token', 'saved-secret'],
    ['Cookie', 'edge_session=secret'],
    ['Host', 'edge.example'],
    ['Content-Length', '12'],
    ['Bad:Name', 'x'],
    ['Empty', ''],
  ]), {
    Authorization: 'Bearer oc_client_secret',
    'X-Proxy-Token': 'saved-secret',
  });
});

test('response headers hide cookies and describe the decoded body', () => {
  assert.deepEqual(directSessionResponseHeaders([
    ['content-type', 'text/event-stream'],
    ['content-encoding', 'gzip'],
    ['content-length', '999'],
    ['set-cookie', 'edge_session=secret'],
    ['cache-control', 'no-cache'],
  ]), [
    ['content-type', 'text/event-stream'],
    ['cache-control', 'no-cache'],
  ]);
});

test('the login window may reach an identity provider but no local or script scheme', () => {
  assert.equal(directSessionAllowsLoginWindowUrl('https://auth.example/login'), true);
  assert.equal(directSessionAllowsLoginWindowUrl('http://auth.example/login'), true);
  assert.equal(directSessionAllowsLoginWindowUrl('file:///etc/passwd'), false);
  assert.equal(directSessionAllowsLoginWindowUrl('javascript:alert(1)'), false);
  assert.equal(directSessionAllowsLoginWindowUrl('data:text/html,hi'), false);
});

test('Electron redirect refusals are recognized', () => {
  assert.equal(isDirectSessionRedirectRefusal(new Error('Redirect was cancelled')), true);
  assert.equal(isDirectSessionRedirectRefusal(new Error("Attempted to redirect, but redirect policy was 'error'")), true);
  assert.equal(isDirectSessionRedirectRefusal(new Error('net::ERR_FAILED')), false);
});

test('request bodies are classified for IPC transport', () => {
  assert.equal(directSessionBodyKind(undefined), 'none');
  assert.equal(directSessionBodyKind('{"a":1}'), 'text');
  assert.equal(directSessionBodyKind(new URLSearchParams({ a: '1' })), 'text');
  assert.equal(directSessionBodyKind(new Uint8Array([1, 2])), 'bytes');
  assert.equal(directSessionBodyKind(new Blob(['x'])), 'bytes');
});

test('a host URL requires an https apiUrl or url', () => {
  assert.equal(directSessionHostUrl(host())?.origin, 'https://edge.example');
  assert.equal(directSessionHostUrl(host({ apiUrl: 'http://edge.example' })), null);
});

test('passive asset classes come from the file extension', () => {
  assert.equal(directAssetClassForPath('/repo/picture.PNG'), 'image');
  assert.equal(directAssetClassForPath('/repo/icon.svg'), 'image');
  assert.equal(directAssetClassForPath('/repo/clip.mp4'), 'media');
  assert.equal(directAssetClassForPath('/repo/tone.wav'), 'media');
  assert.equal(directAssetClassForPath('/repo/book.pdf'), 'pdf');
  assert.equal(directAssetClassForPath('/repo/font.woff2'), 'font');
  assert.equal(directAssetClassForPath('/repo/notes.txt'), null);
  assert.equal(directAssetClassForPath('/repo/no-extension'), null);
});

test('only the routes the app consumes as passive resources get a grant', () => {
  const asset = (pathname, query = '') => directAssetClassForHostUrl(host(), `https://edge.example/instance${pathname}${query}`);
  assert.equal(asset('/api/fs/raw', '?path=%2Frepo%2Fpicture.png'), 'image');
  assert.equal(asset('/api/fs/raw', '?path=%2Frepo%2Fbook.pdf'), 'pdf');
  assert.equal(asset('/api/fs/raw', '?path=%2Frepo%2Fnotes.txt'), null);
  assert.equal(asset('/api/source-control/gitlab/uploads/abc/picture.png'), 'image');
  assert.equal(asset('/api/source-control/gitlab/uploads/abc/clip.mp4'), 'media');
  assert.equal(asset('/api/source-control/gitlab/uploads/abc/notes.txt'), null);
  assert.equal(asset('/api/guests/hello/icon.svg'), 'image');
  assert.equal(asset('/api/guests/hello/index.html'), null);
  assert.equal(asset('/api/guests/hello/panel/main.js'), null);
  assert.equal(asset('/api/sessions/status'), null);
  assert.equal(directAssetClassForHostUrl(host(), 'https://other.example/instance/api/fs/raw?path=%2Fa.png'), null);
  assert.equal(directAssetClassForHostUrl(host(), 'https://edge.example/outside/api/fs/raw?path=%2Fa.png'), null);
});

test('a document grant covers exactly one preview grant tree', () => {
  const document = (pathname) => directDocumentGrantForHostUrl(host(), `https://edge.example/instance${pathname}`);
  const page = document('/api/fs/preview/server-grant/repo/site/index.html');
  assert.ok(page);
  assert.equal(page.prefix, 'https://edge.example/instance/api/fs/preview/server-grant/');
  assert.equal(page.serverGrant, 'server-grant');
  assert.equal(page.path, '/repo/site/index.html');
  const guest = document('/api/guest-files/frame-grant/panel/index.html');
  assert.ok(guest);
  assert.equal(guest.prefix, 'https://edge.example/instance/api/guest-files/frame-grant/');
  assert.equal(guest.serverGrant, 'frame-grant');
  assert.equal(guest.path, '/panel/index.html');
  assert.equal(document('/api/guests/hello/icon.svg'), null);
  assert.equal(document('/api/fs/preview/server-grant'), null);
  assert.equal(document('/api/fs/preview/server-grant/'), null);
  assert.equal(document('/api/fs/raw?path=%2Fsecret.txt'), null);
  assert.equal(directDocumentGrantForHostUrl(host(), 'https://other.example/instance/api/fs/preview/g/x.html'), null);
  assert.equal(directDocumentGrantForHostUrl(host(), 'https://edge.example/outside/api/fs/preview/g/x.html'), null);
});

test('a delivered content type must fit the asset class and never be executable', () => {
  assert.equal(directAssetAllowsContentType('image', 'image/png'), true);
  assert.equal(directAssetAllowsContentType('image', 'image/svg+xml; charset=utf-8'), true);
  assert.equal(directAssetAllowsContentType('image', 'text/html'), false);
  assert.equal(directAssetAllowsContentType('image', 'application/pdf'), false);
  assert.equal(directAssetAllowsContentType('media', 'video/mp4'), true);
  assert.equal(directAssetAllowsContentType('media', 'audio/wav'), true);
  assert.equal(directAssetAllowsContentType('media', 'text/html'), false);
  assert.equal(directAssetAllowsContentType('font', 'font/woff2'), true);
  assert.equal(directAssetAllowsContentType('font', 'text/html'), false);
  assert.equal(directAssetAllowsContentType('pdf', 'application/pdf'), true);
  assert.equal(directAssetAllowsContentType('pdf', 'application/xhtml+xml'), false);
  assert.equal(directAssetAllowsContentType('image', ''), false);
});

test('a document request is recognized by its accept header', () => {
  assert.equal(directAssetAcceptIsDocument('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), true);
  assert.equal(directAssetAcceptIsDocument('image/avif,image/webp,image/*,*/*;q=0.8'), false);
  assert.equal(directAssetAcceptIsDocument('*/*'), false);
  assert.equal(directAssetAcceptIsDocument(''), false);
});

test('asset requests forward only range and negotiation headers', () => {
  assert.deepEqual(directAssetRequestHeaders([
    ['Range', 'bytes=10-20'],
    ['If-Range', '"etag"'],
    ['Accept', 'application/pdf'],
    ['Cookie', 'edge_session=secret'],
    ['Authorization', 'Bearer oc_client_secret'],
    ['Referer', 'https://edge.example/instance'],
    ['Origin', 'https://edge.example'],
    ['Host', 'edge.example'],
  ]), {
    Range: 'bytes=10-20',
    'If-Range': '"etag"',
    Accept: 'application/pdf',
  });
});

test('asset responses keep representation headers and add a restrictive policy', () => {
  const headers = new Map(directAssetResponseHeaders([
    ['Content-Type', 'application/pdf'],
    ['Content-Length', '1234'],
    ['Content-Range', 'bytes 0-99/1234'],
    ['Accept-Ranges', 'bytes'],
    ['Set-Cookie', 'edge_session=secret'],
    ['Content-Encoding', 'gzip'],
  ]));
  assert.equal(headers.get('content-type'), 'application/pdf');
  assert.equal(headers.has('content-length'), false, 'a decoded body has no encoded length');
  assert.equal(headers.get('content-range'), 'bytes 0-99/1234');
  assert.equal(headers.get('accept-ranges'), 'bytes');
  assert.equal(headers.has('set-cookie'), false);
  assert.equal(headers.has('content-encoding'), false);
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('content-security-policy'), "default-src 'none'");

  const plain = new Map(directAssetResponseHeaders([
    ['Content-Type', 'image/png'],
    ['Content-Length', '10'],
  ]));
  assert.equal(plain.get('content-length'), '10');
});

test('only ordinary, partial and unsatisfiable-range statuses are delivered', () => {
  assert.equal(directAssetStatusAllowed(200), true);
  assert.equal(directAssetStatusAllowed(206), true);
  assert.equal(directAssetStatusAllowed(416), true);
  assert.equal(directAssetStatusAllowed(302), false);
  assert.equal(directAssetStatusAllowed(401), false);
  assert.equal(directAssetStatusAllowed(500), false);
});

test('asset capability URLs are opaque and parsed back exactly', () => {
  const token = 'a'.repeat(48);
  assert.equal(directAssetUrl(token), `openchamber-direct://asset/${token}`);
  assert.equal(directAssetToken(`openchamber-direct://asset/${token}`), token);
  assert.equal(directAssetToken(`openchamber-direct://asset/${token}/extra`), null);
  assert.equal(directAssetToken(`openchamber-direct://asset/not-hex`), null);
  assert.equal(directAssetToken('https://edge.example/instance/api/fs/raw?path=%2Fa.png'), null);
  assert.equal(directAssetToken('not a url'), null);
});

test('a renderer socket target is the saved https connection, never a plain ws downgrade', () => {
  assert.equal(normalizeDirectSessionSocketUrl('wss://edge.example/a/api/terminal/ws?x=1#frag')?.toString(), 'https://edge.example/a/api/terminal/ws?x=1');
  assert.equal(normalizeDirectSessionSocketUrl('https://edge.example/a/api/terminal/ws')?.toString(), 'https://edge.example/a/api/terminal/ws');
  assert.equal(normalizeDirectSessionSocketUrl('ws://edge.example/a/api/terminal/ws'), null);
  assert.equal(normalizeDirectSessionSocketUrl('http://edge.example/a/api/terminal/ws'), null);
  assert.equal(normalizeDirectSessionSocketUrl('wss://user:pass@edge.example/a/api/terminal/ws'), null);
  assert.equal(normalizeDirectSessionSocketUrl('not a url'), null);
});

test('only the socket routes the app consumes on a saved connection are bridged', () => {
  const socket = (pathname, query = '') => directSessionAllowsWebSocketRoute(host(), `wss://edge.example/instance${pathname}${query}`);
  assert.equal(socket('/api/global/event/ws', '?lastEventId=1&oc_url_token=t'), true);
  assert.equal(socket('/api/event/ws'), true);
  assert.equal(socket('/api/terminal/ws', '?directory=%2Frepo'), true);
  assert.equal(socket('/api/dictation/ws'), true);
  assert.equal(socket('/api/dev-tunnel', '?port=5173'), true);
  assert.equal(socket('/api/guests/hello/surface/ws'), true);
  assert.equal(socket('/api/spaces/0123456789ab/event/ws'), true);
  assert.equal(socket('/api/spaces/0123456789ab/dev-tunnel', '?port=1'), true);
  assert.equal(socket('/api/global/event'), false, 'the SSE route is not a socket route');
  assert.equal(socket('/api/openchamber/realtime-proxy/ws'), false, 'the local proxy path is not a direct-host route');
  assert.equal(socket('/api/preview/proxy/abc/'), false);
  assert.equal(socket('/api/guests/hello/panel/index.html'), false);
  assert.equal(socket('/api/spaces/not-a-space/event/ws'), false);
  assert.equal(directSessionAllowsWebSocketRoute(host(), 'wss://other.example/instance/api/event/ws'), false);
  assert.equal(directSessionAllowsWebSocketRoute(host(), 'wss://edge.example/outside/api/event/ws'), false);
  assert.equal(directSessionAllowsWebSocketRoute(host(), 'ws://edge.example/instance/api/event/ws'), false);
});
