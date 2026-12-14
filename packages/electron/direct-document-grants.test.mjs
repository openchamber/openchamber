import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createDirectDocumentGrants,
  documentRequestHeaders,
  documentResponseHeaders,
  resolveDirectDocumentUpstream,
  translateDirectDocumentCsp,
} from './direct-document-grants.mjs';
import { directDocumentOrigin, parseDirectDocumentUrl } from './direct-document-scheme.mjs';

const PREFIX = 'https://edge.example/instance/api/fs/preview/server-grant/';
const TOKEN = 'a'.repeat(48);

const fakeSession = () => {
  const calls = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return new Response('<html>page</html>', { status: 200, headers: { 'content-type': 'text/html', 'set-cookie': 'edge=secret' } });
    },
  };
};

const createFixture = (overrides = {}) => {
  const session = overrides.session ?? fakeSession();
  const appSession = { name: 'app' };
  const host = { id: 'host-a', url: 'https://edge.example/instance', serverId: 'server-a' };
  const record = { hostId: 'host-a', session, generation: 3 };
  const state = {
    host,
    record,
    optedIn: true,
    trusted: true,
    runtimeKey: 'host:host-a',
    now: 1_000,
  };
  const documents = createDirectDocumentGrants({
    appSession,
    hostForUrl: () => (state.host ? state.host : null),
    hostById: () => state.host,
    isOptedIn: () => state.optedIn,
    recordFor: () => state.record,
    recordById: () => state.record,
    matchesHost: () => true,
    isTrustedAppWindow: () => state.trusted,
    documentGrantForHostUrl: (_host, url) => {
      const target = new URL(url);
      if (target.origin !== 'https://edge.example') return null;
      if (!target.pathname.startsWith('/instance/api/fs/preview/server-grant/')) return null;
      return {
        prefix: PREFIX,
        serverGrant: 'server-grant',
        path: `/${target.pathname.slice('/instance/api/fs/preview/server-grant/'.length)}`,
      };
    },
    runtimeKeyFor: () => state.runtimeKey,
    now: () => state.now,
    ttlMs: 1_000,
    limit: 4,
    log: { warn: () => {} },
  });
  const senderWebContents = { id: 7, session: appSession };
  const mint = () => documents.mint({
    senderFrame: { parent: null },
    senderWebContents,
    url: `${PREFIX}repo/site/index.html`,
  });
  return { appSession, documents, mint, senderWebContents, session, state };
};

const upstreamPath = (url) => new URL(url).pathname;

test('a document path is appended under the grant and cannot leave it', () => {
  const target = resolveDirectDocumentUpstream(PREFIX, '/repo/site/index.html', '?inline=1');
  assert.equal(target.origin, 'https://edge.example');
  assert.equal(target.pathname, '/instance/api/fs/preview/server-grant/repo/site/index.html');
  assert.equal(target.search, '?inline=1');

  assert.equal(upstreamPath(resolveDirectDocumentUpstream(PREFIX, '/')), '/instance/api/fs/preview/server-grant/');
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo/../secret.txt'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/%2e%2e/secret.txt'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/%2E%2E/secret.txt'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo%2Fsecret.txt'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo%5Csecret.txt'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo%00.html'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo/%'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, 'repo/index.html'), null);
  assert.equal(resolveDirectDocumentUpstream(PREFIX, '/repo/index.html', '?#frag'), null);
  assert.equal(resolveDirectDocumentUpstream('https://edge.example/no-slash', '/repo/index.html'), null);

  const doubleSlash = resolveDirectDocumentUpstream(PREFIX, '//evil.example/x');
  assert.equal(doubleSlash.origin, 'https://edge.example');
  assert.equal(doubleSlash.pathname.startsWith('/instance/api/fs/preview/server-grant/'), true);
});

test('document requests forward only the frame’s own negotiation headers', () => {
  assert.deepEqual(documentRequestHeaders([
    ['Accept', 'text/html'],
    ['Accept-Language', 'en'],
    ['Range', 'bytes=0-10'],
    ['If-Range', '"etag"'],
    ['If-None-Match', '"etag"'],
    ['If-Modified-Since', 'date'],
    ['Cookie', 'edge_session=secret'],
    ['Authorization', 'Bearer oc_client_secret'],
    ['Origin', 'null'],
    ['Referer', 'https://edge.example/instance'],
    ['Host', 'edge.example'],
  ]), {
    Accept: 'text/html',
    'Accept-Language': 'en',
    Range: 'bytes=0-10',
    'If-Range': '"etag"',
    'If-None-Match': '"etag"',
    'If-Modified-Since': 'date',
  });
});

test('a guest policy names the grant’s own origin after translation', () => {
  const origin = directDocumentOrigin(TOKEN);
  const policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'self' http://oc.test/api/guest-files/server-grant/ data: blob:; connect-src http://oc.test/api/guest-files/server-grant/ https://fonts.example.com";
  assert.equal(
    translateDirectDocumentCsp(policy, { origin, serverGrant: 'server-grant' }),
    `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'self' ${origin} data: blob:; connect-src ${origin} https://fonts.example.com`,
  );
  assert.equal(
    translateDirectDocumentCsp(policy, { origin, serverGrant: 'another-grant' }),
    policy,
    'another grant is never translated in',
  );
  assert.equal(translateDirectDocumentCsp(policy, {}), policy, 'without an origin the policy stays as it is');
  assert.equal(
    translateDirectDocumentCsp("default-src 'none'; script-src https://oc.test/api/guest-files/server-grant/extra", { origin, serverGrant: 'server-grant' }),
    "default-src 'none'; script-src https://oc.test/api/guest-files/server-grant/extra",
    'only the exact package tree is translated',
  );
});

test('document responses keep representation and policy headers and never a cookie', () => {
  const headers = new Map(documentResponseHeaders([
    ['Content-Type', 'text/html; charset=utf-8'],
    ['Content-Length', '1234'],
    ['Content-Security-Policy', "sandbox allow-scripts; script-src http://oc.test/api/guest-files/server-grant/"],
    ['Access-Control-Allow-Origin', 'null'],
    ['X-Content-Type-Options', 'nosniff'],
    ['Set-Cookie', 'edge_session=secret'],
    ['Location', 'https://login.example/'],
    ['Content-Encoding', 'gzip'],
  ], { origin: directDocumentOrigin(TOKEN), serverGrant: 'server-grant' }));
  assert.equal(headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(headers.has('content-length'), false, 'a decoded body has no encoded length');
  assert.equal(headers.get('content-security-policy'), `sandbox allow-scripts; script-src ${directDocumentOrigin(TOKEN)}`);
  assert.equal(headers.get('access-control-allow-origin'), 'null');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.has('set-cookie'), false);
  assert.equal(headers.has('location'), false);
  assert.equal(headers.has('content-encoding'), false);
});

test('minting needs a trusted app main frame for a document route of the window’s host', () => {
  const { documents, mint, senderWebContents, state } = createFixture();
  const url = mint();
  assert.match(url, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/repo\/site\/index\.html$/);
  assert.equal(url.includes('server-grant'), false, 'the server grant is not in the frame URL');

  const request = { senderFrame: { parent: null }, senderWebContents, url: `${PREFIX}repo/index.html` };
  assert.equal(documents.mint({ ...request, senderFrame: { parent: {} } }), null, 'a child frame mints nothing');
  assert.equal(documents.mint({ ...request, senderWebContents: { id: 7, session: { name: 'other' } } }), null);
  state.trusted = false;
  assert.equal(documents.mint(request), null);
  state.trusted = true;
  state.runtimeKey = 'host:host-b';
  assert.equal(documents.mint(request), null, 'the window’s runtime must be the host');
  state.runtimeKey = 'host:host-a';
  assert.equal(documents.mint({ ...request, url: 'https://edge.example/instance/api/fs/raw?path=%2Fsecret.txt' }), null);
  assert.equal(documents.mint({ ...request, url: 'https://other.example/instance/api/fs/preview/server-grant/x.html' }), null);
});

test('a grant serves its own tree through the cookie session and nothing else', async () => {
  const { documents, mint, session } = createFixture();
  const url = mint();
  const parsed = parseDirectDocumentUrl(url);
  const page = await documents.handleRequest(new Request(`${url.slice(0, url.lastIndexOf('/') + 1)}index.html`, {
    headers: { Accept: 'text/html', Cookie: 'edge_session=secret', Authorization: 'Bearer oc_secret' },
  }));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('set-cookie'), null);
  assert.equal(page.headers.get('content-security-policy'), null);
  assert.equal(session.calls.length, 1);
  assert.equal(session.calls[0].url, `${PREFIX}repo/site/index.html`);
  assert.equal(session.calls[0].init.credentials, 'include');
  assert.equal(session.calls[0].init.redirect, 'error');
  assert.equal(session.calls[0].init.headers.Cookie, undefined);
  assert.equal(session.calls[0].init.headers.Authorization, undefined);
  assert.equal(session.calls[0].init.headers.accept, 'text/html');

  const sibling = await documents.handleRequest(new Request(`${directDocumentOrigin(parsed.token)}/repo/site/style.css`));
  assert.equal(sibling.status, 200);
  assert.equal(session.calls[1].url, `${PREFIX}repo/site/style.css`);
});

test('escapes, stale grants and retired owners are refused before upstream', async () => {
  const { documents, mint, session, state } = createFixture();
  const token = parseDirectDocumentUrl(mint()).token;
  const request = (path) => documents.handleRequest(new Request(`${directDocumentOrigin(token)}${path}`));

  assert.equal((await request('/repo%2Fsecret.txt')).status, 403);
  assert.equal((await request('/repo%5Csecret.txt')).status, 403);
  assert.equal((await request('/repo%00.html')).status, 403);
  assert.equal((await request('/repo/%zz')).status, 403);
  assert.equal(session.calls.length, 0, 'a refused path reaches no upstream');

  // The URL parser resolves dot segments before the path is appended under the
  // grant, so a `..` attempt stays inside the tree instead of escaping it.
  assert.equal((await request('/%2e%2e/secret.txt')).status, 200);
  assert.equal(session.calls[0].url, `${PREFIX}secret.txt`);
  session.calls.length = 0;

  assert.equal((await request('/repo/index.html')).status, 200);
  assert.equal(session.calls.length, 1);

  state.record.generation += 1;
  assert.equal((await request('/repo/index.html')).status, 403);
  assert.equal(session.calls.length, 1, 'a stale generation reaches no upstream');
  assert.equal((await request('/repo/index.html')).status, 403, 'the stale grant is gone for good');

  const fresh = parseDirectDocumentUrl(mint()).token;
  assert.equal((await documents.handleRequest(new Request(`${directDocumentOrigin(fresh)}/repo/index.html`))).status, 200);
  documents.retireHost('host-a');
  assert.equal((await documents.handleRequest(new Request(`${directDocumentOrigin(fresh)}/repo/index.html`))).status, 403);
  assert.equal(session.calls.length, 2);

  const second = parseDirectDocumentUrl(mint()).token;
  documents.retireSender(7);
  assert.equal((await documents.handleRequest(new Request(`${directDocumentOrigin(second)}/repo/index.html`))).status, 403);

  const third = parseDirectDocumentUrl(mint()).token;
  state.now += 2_000;
  assert.equal((await documents.handleRequest(new Request(`${directDocumentOrigin(third)}/repo/index.html`))).status, 403);
  assert.equal(session.calls.length, 2, 'an expired grant reaches no upstream');
});

test('opt-out, removal, identity refusal and methods are refused', async () => {
  const { documents, mint, session, state } = createFixture();
  const request = (url, method = 'GET') => documents.handleRequest(new Request(url, { method }));

  const token = parseDirectDocumentUrl(mint()).token;
  state.optedIn = false;
  assert.equal((await request(`${directDocumentOrigin(token)}/repo/index.html`)).status, 403);

  state.optedIn = true;
  const second = parseDirectDocumentUrl(mint()).token;
  assert.equal((await request(`${directDocumentOrigin(second)}/repo/index.html`, 'POST')).status, 405);

  const third = parseDirectDocumentUrl(mint()).token;
  state.record.session = { fetch: async () => new Response(null, { status: 401 }) };
  assert.equal((await request(`${directDocumentOrigin(third)}/repo/index.html`)).status, 403);

  const fourth = parseDirectDocumentUrl(mint()).token;
  state.record.session = { fetch: async () => { throw new Error("Attempted to redirect, but redirect policy was 'error'"); } };
  assert.equal((await request(`${directDocumentOrigin(fourth)}/repo/index.html`)).status, 403);

  state.record.session = session;
  const fifth = parseDirectDocumentUrl(mint()).token;
  state.record.session = { fetch: async () => { throw new Error('boom'); } };
  assert.equal((await request(`${directDocumentOrigin(fifth)}/repo/index.html`)).status, 502);
});

test('the grant limit keeps the newest capabilities', async () => {
  const { documents, mint } = createFixture();
  const tokens = [];
  for (let index = 0; index < 6; index += 1) {
    tokens.push(parseDirectDocumentUrl(mint()).token);
  }
  const statuses = [];
  for (const token of tokens) {
    statuses.push((await documents.handleRequest(new Request(`${directDocumentOrigin(token)}/x.html`))).status);
  }
  assert.deepEqual(statuses, [403, 403, 200, 200, 200, 200], 'the map stays bounded by its limit');
});
