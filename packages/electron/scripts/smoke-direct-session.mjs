import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import nodeNet from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, net, protocol, session } from 'electron';

import { createDirectSessions } from '../direct-session.mjs';
import { DIRECT_ASSET_URL_CHANNEL, DIRECT_DOCUMENT_URL_CHANNEL, DIRECT_SOCKET_IPC_CHANNEL } from '../direct-session-commands.mjs';
import { installDirectAssetProtocol } from '../direct-asset-scheme.mjs';
import { installDirectDocumentProtocol } from '../direct-document-scheme.mjs';
import { registerPrivilegedSchemes } from '../direct-schemes.mjs';
import { directSessionPartition } from '../direct-session-policy.mjs';
import { handleDirectSocketEvent } from '../direct-session-socket.mjs';
import {
  attachFixtureSocket,
  EDGE_COOKIE,
  generateCertificates,
  startDevServer,
  startEdgeServer,
} from './smoke-direct-session-edge.mjs';
import {
  FIXTURE_SERVER_ID,
  GUEST_FRAME_GRANT,
  GUEST_FRAME_GRANT_B,
  PREVIEW_GRANT,
  PREVIEW_GRANT_B,
  startUpstreamServer,
} from './smoke-direct-session-upstream.mjs';

await import('../../web/scripts/register-server-sources.mjs');
const { createDevTunnelClient } = await import('../../web/server/lib/dev-tunnel/client.js');

registerPrivilegedSchemes(protocol, {
  scheme: 'openchamber-ui',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true },
});

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-direct-session-'));
app.setPath('userData', profile);
app.on('window-all-closed', () => {});

const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
]);
const waitFor = async (predicate, ms, label) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`${label} timed out after ${ms}ms`);
};
const waitForLoginForm = async (window, ms = 15_000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (window.isDestroyed()) throw new Error('login window closed before its form loaded');
    const ready = await window.webContents.executeJavaScript('Boolean(document.querySelector("form"))').catch(() => false);
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('login form did not load');
};

const readAll = async (directSessions, senderId, requestId) => {
  const textDecoder = new TextDecoder();
  let text = '';
  for (;;) {
    const result = await directSessions.readChunk({ senderId, requestId });
    if (result.done) return text + textDecoder.decode();
    text += textDecoder.decode(result.chunk, { stream: true });
  }
};

const run = async () => {
  let exitCode = 0;
  const windows = [];
  const upstreamHits = [];
  const edgeLog = [];
  const edgeUpgrades = [];
  const previewConnections = new Set();
  const state = { sseClosed: 0 };
  let upstreamServer = null;
  let devServer = null;
  let edgeServer = null;
  let socketFixture = null;
  let directSessions = null;
  let devTunnelClient = null;
  try {
    await app.whenReady();
    const { caName, key, cert } = generateCertificates(profile);
    const trustFixtureCa = (request, callback) => {
      if (request.hostname === '127.0.0.1' && request.certificate?.issuerName === caName) {
        callback(0);
        return;
      }
      callback(-3);
    };
    session.defaultSession.setCertificateVerifyProc(trustFixtureCa);

    const upstream = await startUpstreamServer({ upstreamHits, state, getEdgeOrigin: () => edgeOrigin });
    upstreamServer = upstream.server;
    const upstreamPort = upstream.port;

    const dev = await startDevServer();
    devServer = dev.server;
    const devPort = dev.port;

    const edge = await startEdgeServer({ key, cert, upstreamPort, edgeLog });
    edgeServer = edge.server;
    const edgeOrigin = edge.origin;
    socketFixture = attachFixtureSocket(edgeServer, { devPort, previewConnections, edgeUpgrades });

    const hostA = {
      id: 'host-a', label: 'Edge A', url: `${edgeOrigin}/a`, apiUrl: `${edgeOrigin}/a`,
      clientToken: 'oc_client_fixture_secret',
      requestHeaders: { 'x-proxy-token': 'saved-header-secret' },
      serverId: FIXTURE_SERVER_ID,
    };
    const hostWrong = { id: 'host-b', label: 'Edge B', url: `${edgeOrigin}/b`, apiUrl: `${edgeOrigin}/b`, serverId: 'other-server' };
    const hostPlain = { id: 'host-c', label: 'Edge C', url: `${edgeOrigin}/c`, apiUrl: `${edgeOrigin}/c`, serverId: FIXTURE_SERVER_ID };
    const hostSlow = { id: 'host-f', label: 'Edge F', url: `${edgeOrigin}/slow`, apiUrl: `${edgeOrigin}/slow`, serverId: FIXTURE_SERVER_ID };
    const hosts = [hostA, hostWrong, hostPlain, hostSlow];
    const optIn = new Set(['host-a', 'host-b', 'host-f']);
    const optInStore = {
      read: () => [...optIn],
      has: (id) => optIn.has(id),
      set: (id, enabled) => {
        if (enabled) optIn.add(id);
        else optIn.delete(id);
        return [...optIn];
      },
    };
    const createdSessions = new Map();
    let appWindow = null;
    let documentWindow = null;
    devTunnelClient = createDevTunnelClient({ logger: { warn: () => {} } });
    directSessions = createDirectSessions({
      openTunnel: async (options) => {
        const opened = await devTunnelClient.open(options);
        return { ...opened, close: () => devTunnelClient.close({ baseUrl: options.baseUrl, port: options.port, upstream: options.upstream }) };
      },
      sessionFromPartition: (partition) => {
        const isolated = session.fromPartition(partition);
        isolated.setCertificateVerifyProc(trustFixtureCa);
        createdSessions.set(partition, isolated);
        return isolated;
      },
      createLoginWindow: (options) => new BrowserWindow({ width: 800, height: 600, show: false, ...options }),
      readHosts: () => hosts,
      optInStore,
      appSession: session.defaultSession,
      isTrustedAppWindow: (webContents) => webContents === appWindow?.webContents || webContents === documentWindow?.webContents,
      emitToWindow: (target, event, detail) => {
        if (target && !target.isDestroyed()) target.webContents.send('openchamber:emit', { event, detail });
      },
    });

    protocol.handle('openchamber-ui', (request) => {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/index.html') return new Response('<!doctype html><html><body>scheme probe</body></html>', { headers: { 'content-type': 'text/html' } });
      if (pathname === '/same-origin.json') return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
      return new Response('not found', { status: 404 });
    });
    const schemeWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await schemeWindow.loadURL('openchamber-ui://app/index.html');
    const schemeProbe = await schemeWindow.webContents.executeJavaScript(`(async () => {
      const answer = await fetch('/same-origin.json').then((response) => response.json(), () => null);
      return { secureContext: window.isSecureContext, sameOriginFetch: answer };
    })()`);
    assert.deepEqual(schemeProbe, { secureContext: true, sameOriginFetch: { ok: true } }, 'the app UI scheme keeps its secure context and fetch privilege beside the direct schemes');
    schemeWindow.destroy();

    app.on('browser-window-created', (_event, window) => windows.push(window));

    const baseline = await net.fetch(`${edgeOrigin}/a/api/json`, {
      headers: { Authorization: 'Bearer oc_client_fixture_secret' },
      redirect: 'follow',
    });
    assert.equal(baseline.status, 200);
    assert.match(await baseline.text(), /Sign in/);
    assert.equal(upstreamHits.filter((hit) => hit.pathname.endsWith('/api/json')).length, 0);
    assert.match(edgeLog.at(-1)?.path || '', /^\/login\?next=/);

    const edgeLogBeforeLogin = edgeLog.length;
    const loginA = directSessions.login('host-a');
    const loginWindowA = await waitFor(() => windows.find((window) => !window.isDestroyed()), 10_000, 'login window A');
    await waitForLoginForm(loginWindowA);
    const firstLoginRequest = edgeLog.slice(edgeLogBeforeLogin).find((entry) => entry.path === '/a');
    assert.ok(firstLoginRequest);
    assert.equal(firstLoginRequest.headers.authorization, undefined);
    assert.equal(firstLoginRequest.headers['x-proxy-token'], undefined);
    const pageGlobals = await loginWindowA.webContents.executeJavaScript(
      '({ desktop: typeof window.__OPENCHAMBER_DESKTOP__, token: typeof window.__OPENCHAMBER_CLIENT_TOKEN__ })',
    );
    assert.deepEqual(pageGlobals, { desktop: 'undefined', token: 'undefined' });
    await loginWindowA.webContents.executeJavaScript('document.querySelector("form").requestSubmit()');
    const loginResultA = await withTimeout(loginA, 20_000, 'login A');
    assert.equal(loginResultA.status, 'verified');
    await waitFor(() => loginWindowA.isDestroyed(), 5_000, 'login window A close');
    const sessionA = createdSessions.get(directSessionPartition('host-a'));
    assert.ok(sessionA);
    assert.ok((await sessionA.cookies.get({})).some((cookie) => cookie.name === EDGE_COOKIE));

    const hostAFetch = directSessions.sessionFetchForUrl(`${edgeOrigin}/a/api/json`);
    assert.equal(typeof hostAFetch, 'function');
    const throughCookieSession = await hostAFetch(`${edgeOrigin}/a/api/json`, {});
    assert.equal(throughCookieSession.status, 200);
    assert.match(String((await throughCookieSession.json()).cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`), 'the saved host fetch carries the proxy cookie');
    assert.equal(directSessions.sessionFetchForUrl(`${edgeOrigin}/c/api/json`), null, 'a non-opted-in host keeps the ordinary path');

    const edgeLogBeforeWrong = edgeLog.length;
    const loginB = directSessions.login('host-b');
    const loginWindowB = await waitFor(
      () => windows.find((window) => !window.isDestroyed() && window !== loginWindowA),
      10_000,
      'login window B',
    );
    await waitForLoginForm(loginWindowB);
    await loginWindowB.webContents.executeJavaScript('document.querySelector("form").requestSubmit()');
    const loginResultB = await withTimeout(loginB, 20_000, 'login B');
    assert.deepEqual(loginResultB, { status: 'identity-mismatch' });
    const wrongSessionRequests = edgeLog.slice(edgeLogBeforeWrong);
    assert.ok(wrongSessionRequests.some((entry) => entry.path.startsWith('/b/health')));
    assert.equal(wrongSessionRequests.some((entry) => entry.headers.authorization !== undefined), false);
    const refused = await directSessions.startRequest({
      senderId: 1,
      runtimeKey: 'host:host-b',
      url: `${edgeOrigin}/b/api/json`,
      headers: [['Authorization', 'Bearer must-not-leave-the-app']],
    });
    assert.equal(refused.active, true);
    assert.equal(refused.error, 'identity-mismatch');
    assert.equal(refused.proxySessionRequired, undefined, 'a wrong identity is not a proxy refusal');
    assert.equal(upstreamHits.filter((hit) => hit.pathname === '/b/api/json').length, 0);

    const jsonStart = await directSessions.startRequest({
      senderId: 1,
      runtimeKey: 'host:host-a',
      url: `${edgeOrigin}/a/api/json`,
      headers: [['Authorization', 'Bearer oc_client_fixture_secret'], ['X-Proxy-Token', 'saved-header-secret']],
    });
    assert.equal(jsonStart.active, true);
    assert.equal(jsonStart.status, 200);
    const jsonPayload = JSON.parse(await readAll(directSessions, 1, jsonStart.requestId));
    assert.equal(jsonPayload.ok, true);
    assert.equal(jsonPayload.authorization, 'Bearer oc_client_fixture_secret');
    assert.match(jsonPayload.cookie, new RegExp(`${EDGE_COOKIE}=ok`));

    const sseStart = await directSessions.startRequest({
      senderId: 1,
      runtimeKey: 'host:host-a',
      url: `${edgeOrigin}/a/api/events`,
      headers: [['Accept', 'text/event-stream']],
    });
    assert.equal(sseStart.active, true);
    let sseText = '';
    const sseDecoder = new TextDecoder();
    const sseDeadline = Date.now() + 10_000;
    while (!sseText.includes('"n":2')) {
      if (Date.now() > sseDeadline) throw new Error('SSE events timed out');
      const chunk = await directSessions.readChunk({ senderId: 1, requestId: sseStart.requestId });
      if (chunk.done) break;
      sseText += sseDecoder.decode(chunk.chunk, { stream: true });
    }
    assert.match(sseText, /"n":1/);
    assert.match(sseText, /"n":2/);
    directSessions.cancel({ senderId: 1, requestId: sseStart.requestId });
    await waitFor(() => state.sseClosed > 0, 10_000, 'SSE upstream close');

    assert.deepEqual(directSessions.statusForUrl(`${edgeOrigin}/c/api/json`), { directSession: false, hostId: null });
    assert.equal(createdSessions.has(directSessionPartition('host-c')), false);
    const plainStart = await directSessions.startRequest({
      senderId: 1, runtimeKey: 'host:host-c', url: `${edgeOrigin}/c/api/json`,
      headers: [['Authorization', 'Bearer oc_client_fixture_secret']],
    });
    assert.equal(plainStart.active, false);

    const loginF = directSessions.login('host-f');
    const loginWindowF = await waitFor(
      () => windows.find((window) => !window.isDestroyed() && window !== loginWindowA && window !== loginWindowB),
      10_000,
      'login window F',
    );
    directSessions.retireForRuntimeChange(1, 'host:host-a');
    const loginResultF = await withTimeout(loginF, 10_000, 'login F retirement');
    assert.equal(loginResultF.status, 'closed');
    assert.equal(loginWindowF.isDestroyed(), true);

    const slowProbe = await directSessions.startRequest({ senderId: 1, runtimeKey: 'host:host-f', url: `${edgeOrigin}/slow/api/json` });
    assert.equal(slowProbe.error, 'login-required');
    assert.equal(slowProbe.proxySessionRequired, true, 'an unauthenticated identity probe reports the proxy sign-in');

    await directSessions.reconcileHosts([hostA, hostWrong, hostPlain]);
    const sessionF = createdSessions.get(directSessionPartition('host-f'));
    assert.ok(sessionF);
    assert.deepEqual(await sessionF.cookies.get({}), []);

    installDirectAssetProtocol(session.defaultSession, directSessions);
    installDirectDocumentProtocol(session.defaultSession, (request) => directSessions.handleDocumentRequest(request));
    const assetMints = [];
    ipcMain.on(DIRECT_ASSET_URL_CHANNEL, (event, url) => {
      assetMints.push({ url: String(url || ''), frame: event.senderFrame?.url ?? null, parent: event.senderFrame?.parent?.url ?? null });
      event.returnValue = directSessions.mintAssetUrl({
        senderFrame: event.senderFrame,
        senderWebContents: event.sender,
        url: String(url || ''),
      });
    });
    const documentMints = [];
    ipcMain.on(DIRECT_DOCUMENT_URL_CHANNEL, (event, url) => {
      documentMints.push({ url: String(url || ''), frame: event.senderFrame?.url ?? null, parent: event.senderFrame?.parent?.url ?? null });
      event.returnValue = directSessions.mintDocumentUrl({
        senderFrame: event.senderFrame,
        senderWebContents: event.sender,
        url: String(url || ''),
      });
    });
    ipcMain.on(DIRECT_SOCKET_IPC_CHANNEL, (event, args) => {
      handleDirectSocketEvent({
        event,
        args,
        sessions: directSessions,
        windowForSender: (sender) => BrowserWindow.fromWebContents(sender),
        isTrustedAppWindow: (webContents) => webContents === appWindow?.webContents,
      });
    });
    const assetUrl = (route, params = {}) => {
      const url = new URL(`${edgeOrigin}/a${route}`);
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      return url.toString();
    };
    const preloadPath = path.join(import.meta.dirname, '..', 'preload.cjs');
    const upstreamOrigin = `http://127.0.0.1:${upstreamPort}`;
    appWindow = new BrowserWindow({
      show: false,
      width: 900,
      height: 700,
      webPreferences: {
        preload: preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: true,
      },
    });
    appWindow.__ocRuntimeKey = 'host:host-a';
    await appWindow.loadURL(`${upstreamOrigin}/app-page`);
    const appPage = appWindow.webContents;
    documentWindow = new BrowserWindow({
      show: false,
      width: 900,
      height: 700,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await documentWindow.loadURL(`${upstreamOrigin}/document-page`);
    const documentPage = documentWindow.webContents;
    const mint = (url) => appPage.executeJavaScript(`window.mint(${JSON.stringify(url)})`);

    const pictureUrl = assetUrl('/api/fs/raw', { path: '/repo/picture.png', oc_url_token: 'fixture-url-token' });
    const pictureAsset = await mint(pictureUrl);
    assert.match(pictureAsset, /^openchamber-direct:\/\/asset\/[a-f0-9]{48}$/);
    assert.equal(pictureAsset.includes('oc_client_fixture_secret'), false);
    assert.equal(pictureAsset.includes(EDGE_COOKIE), false);
    const image = await appPage.executeJavaScript(`window.loadImage('raster', ${JSON.stringify(pictureAsset)})`);
    assert.deepEqual(image, { ok: true, width: 1 });

    const mediaAsset = await mint(assetUrl('/api/fs/raw', { path: '/repo/tone.wav' }));
    const media = await appPage.executeJavaScript(`window.loadAudio(${JSON.stringify(mediaAsset)})`);
    assert.equal(media.ok, true);
    assert.ok(media.duration > 0);
    const mediaHit = upstreamHits.find((hit) => hit.search.includes('tone.wav'));
    assert.ok(mediaHit);
    assert.ok(mediaHit.headers.range, 'a media element asks for a byte range');

    const fontAsset = await mint(assetUrl('/api/fs/raw', { path: '/repo/font.woff2' }));
    assert.equal(await appPage.executeJavaScript(`window.loadFont(${JSON.stringify(fontAsset)})`), true);

    const pdfUrl = assetUrl('/api/fs/raw', { path: '/repo/book.pdf' });
    const pdfAsset = await mint(pdfUrl);
    const partial = await appPage.executeJavaScript(`window.fetchRange(${JSON.stringify(pdfAsset)}, 'bytes=0-99')`);
    assert.equal(partial.status, 206);
    assert.match(partial.contentRange, /^bytes 0-99\//);
    assert.equal(partial.length, 100);
    const beyond = await appPage.executeJavaScript(`window.fetchRange(${JSON.stringify(pdfAsset)}, 'bytes=999999-')`);
    assert.equal(beyond.status, 416);
    assert.match(beyond.contentRange, /^bytes \*\//);
    assert.equal(beyond.length, 0);
    await appPage.executeJavaScript(`window.loadFrame('pdf-frame', ${JSON.stringify(pdfAsset)})`);
    await waitFor(() => appPage.mainFrame.framesInSubtree.some((frame) => frame.url === pdfAsset), 10_000, 'PDF document frame');

    const svgUrl = assetUrl('/api/guests/guest-1/icon.svg');
    const svgAsset = await mint(svgUrl);
    const svgHits = () => upstreamHits.filter((hit) => hit.pathname.endsWith('/api/guests/guest-1/icon.svg')).length;
    const svgHitsBeforeDocument = svgHits();
    await appPage.executeJavaScript(`window.loadFrame('svg-doc', ${JSON.stringify(svgAsset)})`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(svgHits(), svgHitsBeforeDocument, 'an SVG document request must be refused before upstream');
    const svgImage = await appPage.executeJavaScript(`window.loadImage('svg', ${JSON.stringify(svgAsset)})`);
    assert.equal(svgImage.ok, true);
    assert.ok(svgHits() > svgHitsBeforeDocument, 'the same URL as an image reaches upstream');

    const evilAsset = await mint(assetUrl('/api/fs/raw', { path: '/repo/evil.png' }));
    const htmlImage = await appPage.executeJavaScript(`window.loadImage('html', ${JSON.stringify(evilAsset)})`);
    assert.deepEqual(htmlImage, { ok: false, width: 0 });

    const strangerWindow = new BrowserWindow({
      show: false,
      webPreferences: { preload: preloadPath, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await strangerWindow.loadURL('data:text/html,<html><body>stranger</body></html>');
    const strangerMint = await strangerWindow.webContents.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directAssetUrl(${JSON.stringify(pictureUrl)})`,
    );
    assert.equal(strangerMint, null);
    const strangerDocumentMint = await strangerWindow.webContents.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directDocumentUrl(${JSON.stringify(`${edgeOrigin}/a/api/fs/preview/${PREVIEW_GRANT}/repo/site/index.html`)})`,
    );
    assert.equal(strangerDocumentMint, null);

    const partitionWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        session: session.fromPartition(directSessionPartition('host-a')),
        preload: preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await partitionWindow.loadURL('data:text/html,<html><body>partition</body></html>');
    const partitionMint = await partitionWindow.webContents.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directAssetUrl(${JSON.stringify(pictureUrl)})`,
    );
    assert.equal(partitionMint, null);
    const partitionDocumentMint = await partitionWindow.webContents.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directDocumentUrl(${JSON.stringify(`${edgeOrigin}/a/api/fs/preview/${PREVIEW_GRANT}/repo/site/index.html`)})`,
    );
    assert.equal(partitionDocumentMint, null);

    const childMint = await appPage.executeJavaScript('document.getElementById("child").contentWindow.childMint');
    assert.equal(childMint, null);
    assert.ok(assetMints.some((entry) => entry.parent === `${upstreamOrigin}/app-page`), 'the child frame reached main with parent metadata');
    assert.equal(directSessions.mintAssetUrl({}), null, 'missing sender metadata mints nothing');

    const plainMint = await mint(`${edgeOrigin}/c/api/fs/raw?path=%2Frepo%2Fpicture.png`);
    assert.equal(plainMint, null, 'ordinary Direct keeps the plain URL');

    const waitForFrameMessage = async (type, ms = 15_000) => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        const messages = await documentPage.executeJavaScript('window.__frameMessages');
        const found = messages.find((message) => message.type === type);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error(`frame message ${type} timed out`);
    };
    const hitsForGrant = (grant) => upstreamHits.filter((hit) => hit.pathname.includes(`/api/fs/preview/${grant}/`));
    const guestHitsForGrant = (grant) => upstreamHits.filter((hit) => hit.pathname.includes(`/api/guest-files/${grant}/`));

    const previewPageUrl = `${edgeOrigin}/a/api/fs/preview/${PREVIEW_GRANT}/repo/site/index.html`;
    const previewDocumentUrl = await appPage.executeJavaScript(`window.mintDocument(${JSON.stringify(previewPageUrl)})`);
    assert.match(previewDocumentUrl, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/repo\/site\/index\.html$/);
    assert.equal(previewDocumentUrl.includes(PREVIEW_GRANT), false, 'the server grant stays out of the frame URL');
    assert.equal(previewDocumentUrl.includes(EDGE_COOKIE), false);
    assert.equal(previewDocumentUrl.includes('oc_client_fixture_secret'), false);
    assert.ok(documentMints.some((entry) => entry.url === previewPageUrl && entry.parent === null), 'the app main frame minted it');

    const previewHitsBefore = hitsForGrant(PREVIEW_GRANT).length;
    await documentPage.executeJavaScript(`window.loadDocumentFrame('preview-doc', ${JSON.stringify(previewDocumentUrl)})`);
    const previewMessage = await waitForFrameMessage('preview-loaded');
    assert.match(previewMessage.href, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/repo\/site\/index\.html$/);
    assert.equal(previewMessage.color, 'rgb(4, 5, 6)', 'a relative stylesheet loaded through the grant');
    assert.equal(previewMessage.image, 1, 'a relative image loaded through the grant');
    assert.ok(previewMessage.refused === 'failed' || previewMessage.refused === 403, `a path that decodes outside the grant is refused: ${previewMessage.refused}`);
    assert.ok(['', 'threw'].includes(previewMessage.cookie), `the frame reads no cookie: ${previewMessage.cookie}`);
    const previewHits = hitsForGrant(PREVIEW_GRANT);
    assert.ok(previewHits.length > previewHitsBefore);
    assert.ok(previewHits.some((hit) => hit.pathname.endsWith('/repo/site/app.js')), 'the relative script reached upstream');
    assert.ok(previewHits.some((hit) => hit.pathname.endsWith('/repo/site/style.css')), 'the relative stylesheet reached upstream');
    assert.ok(previewHits.some((hit) => hit.pathname.endsWith('/repo/site/picture.png')), 'the relative image reached upstream');
    const previewPageHit = previewHits.find((hit) => hit.pathname.endsWith('/repo/site/index.html'));
    assert.ok(previewPageHit);
    assert.match(String(previewPageHit.headers.cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`), 'the cookie session carried the proxy cookie');
    assert.equal(previewPageHit.headers.authorization, undefined, 'no app credential is forwarded');
    assert.equal(previewHits.some((hit) => hit.pathname.includes('bad')), false, 'the refused path reached no upstream');

    const siblingPreviewUrl = `${edgeOrigin}/a/api/fs/preview/${PREVIEW_GRANT_B}/repo/site/index.html`;
    const siblingDocumentUrl = await appPage.executeJavaScript(`window.mintDocument(${JSON.stringify(siblingPreviewUrl)})`);
    assert.match(siblingDocumentUrl, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/repo\/site\/index\.html$/);
    assert.notEqual(new URL(siblingDocumentUrl).host, new URL(previewDocumentUrl).host, 'each grant has its own origin');

    const guestPageUrl = `${edgeOrigin}/a/api/guest-files/${GUEST_FRAME_GRANT}/index.html`;
    const guestDocumentUrl = await appPage.executeJavaScript(`window.mintDocument(${JSON.stringify(guestPageUrl)})`);
    assert.match(guestDocumentUrl, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/index\.html$/);
    assert.equal(guestDocumentUrl.includes(GUEST_FRAME_GRANT), false, 'the guest server grant stays out of the frame URL');
    await documentPage.executeJavaScript(`window.loadDocumentFrame('guest-doc', ${JSON.stringify(guestDocumentUrl)})`);
    const guestMessage = await waitForFrameMessage('guest-loaded');
    assert.match(guestMessage.href, /^openchamber-direct-document:\/\/[a-f0-9]{48}\/index\.html$/);
    assert.ok(['', 'threw'].includes(guestMessage.cookie), `the guest frame reads no cookie: ${guestMessage.cookie}`);
    const guestScriptHit = guestHitsForGrant(GUEST_FRAME_GRANT).find((hit) => hit.pathname.endsWith('/guest.js'));
    assert.ok(guestScriptHit, 'the guest script loaded under the translated policy');
    assert.match(String(guestScriptHit.headers.cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`));
    assert.equal(guestScriptHit.headers.authorization, undefined);

    const guestSiblingPageUrl = `${edgeOrigin}/a/api/guest-files/${GUEST_FRAME_GRANT_B}/index.html`;
    const guestSiblingDocumentUrl = await appPage.executeJavaScript(`window.mintDocument(${JSON.stringify(guestSiblingPageUrl)})`);
    const guestSiblingOrigin = new URL(guestSiblingDocumentUrl).origin;
    const guestSiblingHitsBefore = guestHitsForGrant(GUEST_FRAME_GRANT_B).length;
    await documentPage.executeJavaScript(`window.postToFrame('guest-doc', { type: 'load-script', url: ${JSON.stringify(`${guestSiblingOrigin}/index.html`)} })`);
    const guestScriptFailed = await waitForFrameMessage('script-failed');
    assert.equal(guestScriptFailed.url, `${guestSiblingOrigin}/index.html`);
    assert.equal(guestHitsForGrant(GUEST_FRAME_GRANT_B).length, guestSiblingHitsBefore, 'CSP keeps the guest off another grant');

    assert.equal(await appPage.executeJavaScript(`window.mintDocument(${JSON.stringify(`${edgeOrigin}/c/api/fs/preview/plain/index.html`)})`), null, 'a non-opted-in host mints nothing');
    const childDocumentMint = await appPage.executeJavaScript('document.getElementById("child").contentWindow.childDocumentMint');
    assert.equal(childDocumentMint, null, 'a child frame mints nothing');
    assert.equal(directSessions.mintDocumentUrl({}), null, 'missing sender metadata mints nothing');

    directSessions.retireForRuntimeChange(appPage.id, 'host:host-c');
    const staleHitsBefore = hitsForGrant(PREVIEW_GRANT).length;
    const staleDocumentUrl = previewDocumentUrl.replace('/index.html', '/other.html');
    await documentPage.executeJavaScript(`window.loadDocumentFrame('preview-doc', ${JSON.stringify(staleDocumentUrl)})`);
    await new Promise((resolve) => setTimeout(resolve, 750));
    assert.equal(hitsForGrant(PREVIEW_GRANT).length, staleHitsBefore, 'a retired document reaches no upstream');

    const retireUrl = assetUrl('/api/fs/raw', { path: '/repo/picture.png', retire: '1' });
    const retireAsset = await mint(retireUrl);
    assert.match(retireAsset, /^openchamber-direct:\/\//);
    directSessions.retireForRuntimeChange(appPage.id, 'host:host-c');
    const retiredImage = await appPage.executeJavaScript(`window.loadImage('raster', ${JSON.stringify(retireAsset)})`);
    assert.deepEqual(retiredImage, { ok: false, width: 0 });
    assert.equal(upstreamHits.filter((hit) => hit.search.includes('retire=1')).length, 0, 'a retired grant reaches no upstream');

    const assetHit = upstreamHits.find((hit) => hit.pathname.endsWith('/api/fs/raw') && hit.search.includes('book.pdf'));
    assert.ok(assetHit);
    assert.match(String(assetHit.headers.cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`));
    assert.equal(assetHit.headers.authorization, undefined);

    ipcMain.on('openchamber:take-safe-start', (event) => { event.returnValue = false; });
    ipcMain.handle('openchamber:invoke', async (event, command, args) => {
      if (command === 'desktop_direct_fetch_start') {
        return directSessions.startRequest({
          senderId: event.sender.id, runtimeKey: 'host:host-a', url: String(args?.url || ''),
          method: String(args?.method || 'GET'), headers: Array.isArray(args?.headers) ? args.headers : [],
        });
      }
      if (command === 'desktop_direct_fetch_read') {
        return directSessions.readChunk({ senderId: event.sender.id, requestId: String(args?.requestId || '') });
      }
      if (command === 'desktop_direct_fetch_cancel') {
        return directSessions.cancel({ senderId: event.sender.id, requestId: String(args?.requestId || '') });
      }
      return null;
    });
    const ipcPage = path.join(profile, 'direct-session-ipc.html');
    fs.writeFileSync(ipcPage, '<!doctype html><html><body>direct-session-ipc</body></html>');
    const ipcWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(import.meta.dirname, '..', 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await ipcWindow.loadFile(ipcPage);
    const overIpc = await ipcWindow.webContents.executeJavaScript(`(async () => {
      const invoke = window.__OPENCHAMBER_DESKTOP__.invoke;
      const started = await invoke('desktop_direct_fetch_start', {
        url: ${JSON.stringify(`${edgeOrigin}/a/api/json`)},
        method: 'GET',
        headers: [['Authorization', 'Bearer ipc-adapter-token']],
        bodyKind: 'none',
      });
      const chunks = [];
      for (;;) {
        const read = await invoke('desktop_direct_fetch_read', { requestId: started.requestId });
        if (read.done) break;
        chunks.push(...read.chunk);
      }
      return { status: started.status, text: new TextDecoder().decode(new Uint8Array(chunks)) };
    })()`);
    assert.equal(overIpc.status, 200);
    assert.equal(JSON.parse(overIpc.text).authorization, 'Bearer ipc-adapter-token');

    const edgeLogBeforeRedirectRefusal = edgeLog.length;
    const redirectStart = await directSessions.startRequest({
      senderId: 1,
      runtimeKey: 'host:host-a',
      url: `${edgeOrigin}/a/api/redirect`,
      headers: [['Authorization', 'Bearer redirect-secret']],
    });
    assert.equal(redirectStart.active, true);
    assert.equal(redirectStart.error, 'login-required', `redirect refusal was ${redirectStart.error}: ${redirectStart.message}`);
    assert.equal(redirectStart.proxySessionRequired, true, 'a redirect refusal is the proxy asking for a sign-in');
    const redirectTargetRequests = edgeLog.slice(edgeLogBeforeRedirectRefusal).filter((entry) => entry.path.startsWith('/login'));
    assert.equal(redirectTargetRequests.some((entry) => entry.headers.authorization !== undefined), false);

    const authorizationOnLoginFlow = edgeLog
      .slice(edgeLogBeforeLogin, edgeLogBeforeWrong)
      .filter((entry) => entry.headers.authorization !== undefined || entry.headers['x-proxy-token'] !== undefined);
    assert.deepEqual(authorizationOnLoginFlow, []);

    const pageSocketEvents = () => appPage.executeJavaScript('window.__directSocketSummary()');
    const waitForPageSocket = async (predicate, label) => {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const found = (await pageSocketEvents()).find(predicate);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error(`${label} timed out`);
    };

    const socketUrl = `${edgeOrigin}/a/api/global/event/ws?oc_url_token=fixture-url-token`;
    const upgradesBeforeSocket = edgeUpgrades.length;
    const opened = await appPage.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directSocketOpen(${JSON.stringify(socketUrl)}, ['smoke'])`,
    );
    assert.equal(opened.active, true);
    const openedEvent = await waitForPageSocket((entry) => entry.socketId === opened.socketId && entry.type === 'open', 'direct socket open');
    assert.equal(openedEvent.protocol, 'smoke');
    const socketUpgrade = edgeUpgrades[upgradesBeforeSocket];
    assert.ok(socketUpgrade, 'the bridged socket reached the edge');
    assert.match(String(socketUpgrade.headers.cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`));
    assert.equal(socketUpgrade.headers.authorization, undefined);
    assert.equal(socketUpgrade.headers['x-proxy-token'], undefined);

    await appPage.executeJavaScript(`window.__OPENCHAMBER_DESKTOP__.directSocketSend(${JSON.stringify(opened.socketId)}, 'hello from the page')`);
    const textEcho = await waitForPageSocket((entry) => entry.type === 'message' && entry.text === 'hello from the page', 'text echo');
    assert.equal(textEcho.text, 'hello from the page');

    await appPage.executeJavaScript(`window.__OPENCHAMBER_DESKTOP__.directSocketSend(${JSON.stringify(opened.socketId)}, new Uint8Array([1, 2, 3]))`);
    const binaryEcho = await waitForPageSocket((entry) => entry.type === 'message' && Array.isArray(entry.bytes), 'binary echo');
    assert.deepEqual(binaryEcho.bytes, [1, 2, 3]);

    await appPage.executeJavaScript(`window.__OPENCHAMBER_DESKTOP__.directSocketClose(${JSON.stringify(opened.socketId)}, 1000, 'done')`);
    const closedEvent = await waitForPageSocket((entry) => entry.socketId === opened.socketId && entry.type === 'close', 'socket close');
    assert.equal(closedEvent.code, 1000);
    assert.equal(closedEvent.reason, 'done');

    const redirectSocketUrl = `${edgeOrigin}/a/api/event/ws?redirect=1`;
    const redirectOpened = await appPage.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directSocketOpen(${JSON.stringify(redirectSocketUrl)}, [])`,
    );
    assert.equal(redirectOpened.active, true);
    const redirectFailure = await waitForPageSocket((entry) => entry.socketId === redirectOpened.socketId && entry.type === 'close', 'redirect refusal');
    assert.equal(redirectFailure.code, 1006);
    assert.equal(edgeUpgrades.some((entry) => entry.path.startsWith('/login')), false);

    const upgradesBeforeRefusals = edgeUpgrades.length;
    const wrongHost = await appPage.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directSocketOpen(${JSON.stringify(`${edgeOrigin}/c/api/event/ws`)}, [])`,
    );
    assert.deepEqual(wrongHost, { active: false });
    const childFrame = appPage.mainFrame.framesInSubtree.find((frame) => frame.url.includes('/child-page'));
    assert.ok(childFrame);
    const foreignFrame = directSessions.openSocket({
      window: appWindow,
      sender: appPage,
      frame: childFrame,
      runtimeKey: 'host:host-a',
      url: `${edgeOrigin}/a/api/event/ws`,
    });
    assert.deepEqual(foreignFrame, { active: true, error: 'untrusted-sender' });
    assert.equal(edgeUpgrades.length, upgradesBeforeRefusals, 'refused sockets reached no upstream');

    const live = await appPage.executeJavaScript(
      `window.__OPENCHAMBER_DESKTOP__.directSocketOpen(${JSON.stringify(`${edgeOrigin}/a/api/terminal/ws`)}, [])`,
    );
    assert.equal(live.active, true);
    await waitForPageSocket((entry) => entry.socketId === live.socketId && entry.type === 'open', 'live socket open');
    const upgradesBeforeRetire = edgeUpgrades.length;
    const pending = directSessions.openSocket({
      window: appWindow,
      sender: appPage,
      frame: appPage.mainFrame,
      runtimeKey: 'host:host-a',
      url: `${edgeOrigin}/a/api/dictation/ws`,
    });
    assert.equal(pending.active, true);
    await directSessions.retireHost('host-a');
    const liveClose = await waitForPageSocket((entry) => entry.socketId === live.socketId && entry.type === 'close', 'live socket retirement');
    assert.equal(liveClose.code, 1001);
    const pendingClose = await waitForPageSocket((entry) => entry.socketId === pending.socketId && entry.type === 'close', 'pending socket retirement');
    assert.equal(pendingClose.code, 1001);
    assert.equal(edgeUpgrades.length, upgradesBeforeRetire, 'the retired pending socket reached no upstream');

    const upgradesBeforeTunnel = edgeUpgrades.length;
    const tunnel = await directSessions.openDevTunnel({
      sender: appPage,
      frame: appPage.mainFrame,
      runtimeKey: 'host:host-a',
      baseUrl: `${edgeOrigin}/a`,
      port: devPort,
      upstream: 'host',
    });
    assert.equal(tunnel.active, true);
    assert.ok(tunnel.localPort > 0);
    assert.equal(tunnel.url, `http://openchamber-preview.localhost:${tunnel.localPort}/`);
    const tunnelGet = (path) => new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port: tunnel.localPort, path }, (response) => {
        let body = '';
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      });
      request.on('error', reject);
    });
    assert.deepEqual(await tunnelGet('/through-the-preview'), { status: 200, body: 'dev-server:/through-the-preview' });
    const tunnelUpgrade = edgeUpgrades[upgradesBeforeTunnel];
    assert.ok(tunnelUpgrade, 'the preview tunnel upgraded at the edge');
    assert.match(String(tunnelUpgrade.headers.cookie || ''), new RegExp(`${EDGE_COOKIE}=ok`));
    assert.equal(tunnelUpgrade.headers.authorization, undefined);
    assert.equal(tunnelUpgrade.headers['x-proxy-token'], undefined);

    const upgradesBeforeTunnelRefusals = edgeUpgrades.length;
    const wrongTunnelIdentity = await directSessions.openDevTunnel({
      sender: appPage,
      frame: appPage.mainFrame,
      runtimeKey: 'host:host-b',
      baseUrl: `${edgeOrigin}/b`,
      port: devPort,
      upstream: 'host',
    });
    assert.equal(wrongTunnelIdentity.error, 'identity-mismatch');
    const foreignTunnel = await directSessions.openDevTunnel({
      sender: appPage,
      frame: childFrame,
      runtimeKey: 'host:host-a',
      baseUrl: `${edgeOrigin}/a`,
      port: devPort,
      upstream: 'host',
    });
    assert.deepEqual(foreignTunnel, { active: true, error: 'untrusted-sender' });
    const ordinaryTunnel = await directSessions.openDevTunnel({
      sender: appPage,
      frame: appPage.mainFrame,
      runtimeKey: 'host:host-c',
      baseUrl: `${edgeOrigin}/c`,
      port: devPort,
      upstream: 'host',
    });
    assert.equal(ordinaryTunnel, null, 'a non-opted-in host keeps the ordinary path');
    assert.equal(edgeUpgrades.length, upgradesBeforeTunnelRefusals, 'refused preview tunnels reached no upstream');

    const held = nodeNet.connect({ host: '127.0.0.1', port: tunnel.localPort });
    await new Promise((resolve, reject) => { held.once('connect', resolve); held.once('error', reject); });
    await waitFor(() => previewConnections.size > 0, 5_000, 'held preview connection');
    const heldClosed = new Promise((resolve) => held.once('close', resolve));
    directSessions.retireHost('host-a');
    await withTimeout(heldClosed, 5_000, 'preview tunnel retirement');
    await waitFor(() => previewConnections.size === 0, 5_000, 'preview edge connection close');
    await assert.rejects(tunnelGet('/after-retirement'));

    console.log(`PASS: direct-session slice on Electron ${process.versions.electron}: baseline blocked, proxy login verified identity, JSON and SSE streamed through the edge, wrong identity refused without credentials, ordinary Direct untouched, login window saw no app token, the app UI scheme kept its secure context and same-origin fetch beside the direct schemes, and the saved host's session-bound fetch carried the proxy cookie while a non-opted-in host kept the ordinary path; passive image, media and font loaded through the cookie session, the PDF frame loaded and its granted URL answered range 206 and bodyless 416, an SVG document request was refused before upstream, HTML under an image grant was refused, and stranger-window, foreign-partition, child-frame and retired grants reached no upstream; a preview document tree loaded through the unprivileged document scheme with its relative script, stylesheet and image, refused an out-of-grant path before upstream, and read no cookie, a guest package frame ran its script under the server's policy with only the package source translated and could not reach a live sibling grant, and a document grant retired by a host switch reached no upstream; a bridged WebSocket upgraded with the saved connection's cookie and no saved header, echoed text and binary, closed with its code, refused a redirecting upgrade without contacting the login target, refused a wrong host and a child frame before upstream, and retirement closed a live and a pending socket; the dev preview tunnel carried a real HTTP request to a real dev server with the saved cookie and no saved header, refused a wrong identity, a child frame and a non-opted-in host before upstream, and retirement closed its live connection.`);
  } catch (error) {
    console.error(error);
    exitCode = 1;
  } finally {
    try {
      directSessions?.closeAll();
      await directSessions?.flush();
    } catch {
    }
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
    devTunnelClient?.closeAll();
    socketFixture?.stop();
    edgeServer?.close();
    devServer?.close();
    upstreamServer?.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } finally {
      app.exit(exitCode);
    }
  }
};

void run();
