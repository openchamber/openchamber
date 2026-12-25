import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BROWSER_PANEL_AUTH_EVENT, BROWSER_PANEL_CERTIFICATE_EVENT } from '../ui/src/lib/browser/challenge-events.ts';
import { createBrowserPanelChallenges } from './browser-panel-challenges.mjs';

const panelSession = {};
const agentSession = {};
const previewSession = {};
const otherPreviewSession = {};
const appSession = {};
const panelSessions = [panelSession, agentSession, previewSession, otherPreviewSession];

const fakeHost = () => {
  const sent = [];
  return { sent, isDestroyed: () => false, send: (channel, payload) => sent.push({ channel, payload }) };
};

const fakePage = (host, session = panelSession, id = 7) => Object.assign(new EventEmitter(), {
  id, session, hostWebContents: host, isDestroyed: () => false, reloads: 0,
  reload() { this.reloads++; },
});

const basic = { isProxy: false, scheme: 'basic', host: 'localhost', port: 4747, realm: 'Memory' };
const details = { url: 'http://localhost:4747/', firstAuthAttempt: true };

const challenge = (auth, page, authInfo = basic, responseDetails = details) => {
  const calls = [];
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  auth.app.emit('login', event, page, responseDetails, authInfo, (...args) => calls.push(args));
  return { event, calls };
};

const setup = () => {
  const app = new EventEmitter();
  const challenges = createBrowserPanelChallenges({ app, isPanelSession: (candidate) => panelSessions.includes(candidate), canAnswer: (host) => !host.remote });
  const respond = (sender, args) => challenges.invoke({ webContents: sender }, 'desktop_browser_auth_respond', args).answered;
  const respondToCertificate = (sender, args) => challenges.invoke({ webContents: sender }, 'desktop_browser_certificate_respond', args).answered;
  const host = fakeHost();
  return { auth: { app, respond, respondToCertificate }, host, page: fakePage(host) };
};

test('asks the window that shows the page and passes the typed credentials to the page', () => {
  const { auth, host, page } = setup();
  const { event, calls } = challenge(auth, page);

  assert.equal(event.prevented, true);
  assert.equal(host.sent.length, 1);
  const { event: name, detail } = host.sent[0].payload;
  assert.equal(name, BROWSER_PANEL_AUTH_EVENT);
  assert.match(detail.requestId, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...detail, requestId: 'id' }, { requestId: 'id', webContentsId: 7, url: 'http://localhost:4747/', retry: false });

  assert.equal(auth.respond(host, { requestId: detail.requestId, credentials: { username: 'lab', password: 'secret' } }), true);
  assert.deepEqual(calls, [['lab', 'secret']]);
  assert.equal(auth.respond(host, { requestId: detail.requestId, credentials: null }), false, 'a request is answered once');
});

test('cancel leaves the page with the server error, and only the asked window may answer', () => {
  const { auth, host, page } = setup();
  const { calls } = challenge(auth, page);
  const { requestId } = host.sent[0].payload.detail;

  assert.equal(auth.respond(fakeHost(), { requestId, credentials: { username: 'x', password: 'y' } }), false);
  assert.deepEqual(calls, []);
  assert.equal(auth.respond(host, { requestId, credentials: null }), true);
  assert.deepEqual(calls, [[]]);
});

test('one answer covers every request of the page that hit the same challenge, and a retry is marked', () => {
  const { auth, host, page } = setup();
  const first = challenge(auth, page);
  const second = challenge(auth, page, basic, { url: 'http://localhost:4747/favicon.ico', firstAuthAttempt: false });
  assert.equal(host.sent.length, 1);

  auth.respond(host, { requestId: host.sent[0].payload.detail.requestId, credentials: { username: 'lab', password: 'secret' } });
  assert.deepEqual([first.calls, second.calls], [[['lab', 'secret']], [['lab', 'secret']]]);

  challenge(auth, page, basic, { ...details, firstAuthAttempt: false });
  assert.equal(host.sent[1].payload.detail.retry, true);
});

test('proxy challenges, app pages, popups without a panel window and remote-served windows keep the default cancel', () => {
  const { auth, host, page } = setup();
  assert.equal(challenge(auth, page, { ...basic, isProxy: true }).event.prevented, false);
  assert.equal(challenge(auth, fakePage(host, appSession)).event.prevented, false);
  assert.equal(challenge(auth, fakePage(null)).event.prevented, false);
  assert.equal(challenge(auth, fakePage({ ...fakeHost(), remote: true })).event.prevented, false);
  assert.equal(host.sent.length, 0);
});

test('a closed page drops its open questions', () => {
  const { auth, host, page } = setup();
  const { calls } = challenge(auth, page);
  page.emit('destroyed');
  assert.equal(auth.respond(host, { requestId: host.sent[0].payload.detail.requestId, credentials: null }), false);
  assert.deepEqual(calls, []);
});

test('handles only panel challenge commands and refuses a sign-in answer without its request', () => {
  const app = new EventEmitter();
  const challenges = createBrowserPanelChallenges({ app, isPanelSession: () => true, canAnswer: () => true });
  assert.equal(challenges.handles('desktop_browser_auth_respond'), true);
  assert.equal(challenges.handles('desktop_browser_certificate_respond'), true);
  assert.equal(challenges.handles('desktop_browser_drive'), false);
  assert.throws(() => challenges.invoke({ webContents: fakeHost() }, 'desktop_browser_auth_respond', { credentials: null }));
});

test('a panel page with an allowed certificate error loads, every other one is refused', () => {
  const app = new EventEmitter();
  createBrowserPanelChallenges({ app, isPanelSession: (candidate) => candidate === panelSession, canAnswer: () => true });
  const decide = (session, url) => {
    let answer = null;
    app.emit('certificate-error', { preventDefault() {} }, { session }, url, 'net::ERR_CERT_AUTHORITY_INVALID', null, (value) => { answer = value; });
    return answer;
  };
  assert.equal(decide(panelSession, 'https://localhost:4747/'), true);
  assert.equal(decide(appSession, 'https://localhost:4747/'), false);
  assert.equal(decide(panelSession, 'https://example.com/'), false);
});

const authorityInvalid = 'net::ERR_CERT_AUTHORITY_INVALID';
const nameInvalid = 'net::ERR_CERT_COMMON_NAME_INVALID';
const dateInvalid = 'net::ERR_CERT_DATE_INVALID';
const revoked = 'net::ERR_CERT_REVOKED';
const site = 'https://192.0.2.1:4747/';
const certificate = {
  data: `-----BEGIN CERTIFICATE-----
MIIBQjCB9aADAgECAhR092mD5f7r0CYdCa+U6hOOIN3kljAFBgMrZXAwFzEVMBMG
A1UEAwwMUGFuZWwgdGVzdCBBMB4XDTI2MTIwMjIyMTMwN1oXDTI2MTIwNDIyMTMw
N1owFzEVMBMGA1UEAwwMUGFuZWwgdGVzdCBBMCowBQYDK2VwAyEACWwn1vtJAIem
xQ3/SgM/N+9nkabtD3pvh0o3QAz8I4ajUzBRMB0GA1UdDgQWBBQSZANXMnKFST87
WEWhaXwzyUF3pjAfBgNVHSMEGDAWgBQSZANXMnKFST87WEWhaXwzyUF3pjAPBgNV
HRMBAf8EBTADAQH/MAUGAytlcANBAGdscTLUXownCsce4efa5y8D31JO6NLcfcZc
V10aiafAcaaFWEFvzDi9QDUZnREhOXOM6CXU1cBEAX5Dsd1nEg8=
-----END CERTIFICATE-----`,
  fingerprint: 'sha256/hWJ+yCq/I+sHYZ2DZRkiMIHnNDBDVxMbrDMtI4GQfVA=',
  subjectName: 'Test device', issuerName: 'Test issuer', validStart: 1760000000, validExpiry: 1880000000,
};
const hexFingerprint = '85:62:7E:C8:2A:BF:23:EB:07:61:9D:83:65:19:22:30:81:E7:34:30:43:57:13:1B:AC:33:2D:23:81:90:7D:50';
const differentCertificate = {
  ...certificate,
  data: `-----BEGIN CERTIFICATE-----
MIIBQjCB9aADAgECAhQm+p2bZAi74hH9RXha5F3LQPGh7jAFBgMrZXAwFzEVMBMG
A1UEAwwMUGFuZWwgdGVzdCBCMB4XDTI2MTIwMjIyMTMwN1oXDTI2MTIwNDIyMTMw
N1owFzEVMBMGA1UEAwwMUGFuZWwgdGVzdCBCMCowBQYDK2VwAyEAxmiko0Z9f45k
BvYkhZ4lIZ9bFxP2uyk3HRZGPib0CAGjUzBRMB0GA1UdDgQWBBRUKZ9FCBbfPkax
2XLgc4XFRb8wLjAfBgNVHSMEGDAWgBRUKZ9FCBbfPkax2XLgc4XFRb8wLjAPBgNV
HRMBAf8EBTADAQH/MAUGAytlcANBAP1tyO1pQCfxg9A8yb95Rv0omoT5lcowV/2n
HviGDyZ3K5kxUzKELwFqiI/ksVSrP+T5qZeqzc0/P0ZmjA5tugk=
-----END CERTIFICATE-----`,
  fingerprint: 'sha256/YYfxbkKi4HmBp/7/DSdPu3NP3+rRFb24O880a3BbfPY=',
};

const certificateChallenge = (app, page, { url = site, error = authorityInvalid, cert = certificate, isMainFrame = true } = {}) => {
  const calls = [];
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  app.emit('certificate-error', event, page, url, error, cert, (allow) => calls.push(allow), isMainFrame);
  return { calls, event };
};

const certificateError = (...args) => certificateChallenge(...args).calls[0];

test('a certificate error holds the original load and only the owning window can cancel it', () => {
  const { auth, host, page } = setup();
  const { calls, event: certificateEvent } = certificateChallenge(auth.app, page);
  assert.equal(certificateEvent.prevented, true);
  assert.deepEqual(calls, []);
  assert.equal(host.sent.length, 1);
  const { channel, payload: { event, detail } } = host.sent[0];
  assert.equal(channel, 'openchamber:emit');
  assert.equal(event, BROWSER_PANEL_CERTIFICATE_EVENT);
  assert.deepEqual({ ...detail, requestId: 'id' }, {
    requestId: 'id', webContentsId: page.id, site: '192.0.2.1:4747', error: authorityInvalid,
    fingerprint: hexFingerprint, subject: 'Test device', issuer: 'Test issuer',
    validStart: 1760000000, validExpiry: 1880000000,
  });
  assert.equal(auth.respondToCertificate(fakeHost(), { requestId: detail.requestId, trust: true }), false);
  assert.deepEqual(calls, []);
  assert.equal(auth.respondToCertificate(host, { requestId: detail.requestId, trust: false }), true);
  assert.equal(auth.respondToCertificate(host, { requestId: detail.requestId, trust: true }), false);
  assert.deepEqual(calls, [false]);
  assert.equal(page.reloads, 0);
  assert.equal(certificateError(auth.app, page), undefined);
  assert.equal(host.sent.length, 2);
});

test('trust resumes the original request without replaying a POST and pins only the same host, port and certificate', () => {
  const { auth, host, page } = setup();
  const allowedErrors = [authorityInvalid, nameInvalid, dateInvalid];
  const attempts = [];
  for (const error of allowedErrors) {
    const { calls } = certificateChallenge(auth.app, page, { error });
    assert.deepEqual(calls, [], error);
    attempts.push(calls);
    assert.equal(host.sent.at(-1).payload.detail.error, error);
  }
  const { requestId } = host.sent.at(-1).payload.detail;
  assert.equal(auth.respondToCertificate(host, { requestId, trust: true }), true);
  assert.deepEqual(attempts, [[false], [false], [true]]);
  assert.equal(page.reloads, 0);

  for (const error of allowedErrors) {
    assert.equal(certificateError(auth.app, page, { error }), true, error);
  }
  assert.equal(host.sent.length, 3);
  assert.equal(certificateError(auth.app, page, { isMainFrame: false }), false);
  assert.equal(certificateError(auth.app, page, { error: revoked }), false);
  assert.equal(certificateError(auth.app, page, { url: 'http://192.0.2.1:4747/' }), false);
  assert.equal(certificateError(auth.app, fakePage(host, appSession)), false);
  assert.equal(host.sent.length, 3);
  assert.equal(certificateError(auth.app, page, { cert: differentCertificate }), undefined);
  assert.equal(certificateError(auth.app, page, { url: 'https://192.0.2.1:4748/' }), undefined);
  assert.equal(certificateError(auth.app, page, { url: 'https://192.0.2.2:4747/' }), undefined);
  assert.equal(host.sent.length, 6);
  const fresh = setup();
  assert.equal(certificateError(fresh.auth.app, fresh.page), undefined);
  assert.equal(fresh.host.sent.length, 1);
});

test('only an active top-level challenge can be answered, and starting another navigation revokes that request', () => {
  const { auth, host, page } = setup();
  assert.equal(certificateError(auth.app, page, { isMainFrame: false }), false);
  assert.equal(certificateError(auth.app, page, { cert: null }), false);
  assert.equal(certificateError(auth.app, fakePage(null)), false);
  assert.equal(certificateError(auth.app, fakePage({ ...fakeHost(), remote: true })), false);
  assert.equal(host.sent.length, 0);

  for (const [event, details] of [
    ['did-start-navigation', { isMainFrame: true, isSameDocument: false }],
    ['did-stop-loading'],
    ['destroyed'],
  ]) {
    const { calls } = certificateChallenge(auth.app, page);
    const { requestId } = host.sent.at(-1).payload.detail;
    page.emit(event, details);
    assert.deepEqual(calls, [false], event);
    assert.equal(auth.respondToCertificate(host, { requestId, trust: true }), false, event);
  }
  assert.equal(page.reloads, 0);
});

test('the default HTTPS port is 443 and may be explicit', () => {
  const { auth, host, page } = setup();
  assert.equal(certificateError(auth.app, page, { url: 'https://192.0.2.1/' }), undefined);
  const { requestId, site: requestedSite } = host.sent[0].payload.detail;
  assert.equal(requestedSite, '192.0.2.1:443');
  assert.equal(auth.respondToCertificate(host, { requestId, trust: true }), true);
  assert.equal(certificateError(auth.app, page, { url: 'https://192.0.2.1:443/new-page' }), true);
  assert.equal(certificateError(auth.app, page, { url: 'https://192.0.2.1:444/' }), undefined);
});

test('only IP literals can prompt or receive trust, every DNS name fails closed', () => {
  const { auth, host, page } = setup();
  for (const hostname of ['192.0.2.1', '192.168.1.1', '[2001:db8::1]', '[fd00::1]']) {
    const url = `https://${hostname}:4747/`;
    const count = host.sent.length;
    assert.equal(certificateError(auth.app, page, { url, error: nameInvalid }), undefined, hostname);
    assert.equal(host.sent.length, count + 1, hostname);
    const { requestId } = host.sent.at(-1).payload.detail;
    assert.equal(auth.respondToCertificate(host, { requestId, trust: true }), true, hostname);
    assert.equal(certificateError(auth.app, page, { url, error: nameInvalid }), true, hostname);
  }
  const count = host.sent.length;
  for (const hostname of [
    'router.lan', 'nas.local', 'host.home.arpa', 'printer', 'r.localhost', 'r.internal', 'r.test', 'RouteR.HoMe.ArPa.',
    'github.com', 'example.dev', '192.168.0.1.nip.io', 'GITHUB.COM.', 'router.local.example.com', 'notlocal.com',
  ]) {
    for (const error of [authorityInvalid, nameInvalid, dateInvalid]) {
      assert.equal(certificateError(auth.app, page, { url: `https://${hostname}:4747/`, error }), false, hostname);
      assert.equal(host.sent.length, count, hostname);
    }
  }
  // loopback keeps its own rule (an untrusted issuer loads), but its other errors get no prompt either
  for (const error of [nameInvalid, dateInvalid]) {
    assert.equal(certificateError(auth.app, page, { url: 'https://localhost:4747/', error }), false, error);
  }
  for (const url of ['https://router.lan/', 'https://printer/']) {
    assert.equal(certificateError(auth.app, page, { url }), false, url);
    assert.equal(host.sent.length, count, url);
  }
  assert.equal(certificateError(auth.app, page, { url: 'https://192.168.1.1/' }), undefined);
  assert.equal(certificateError(auth.app, page, { url: 'https://[fd00::1]/' }), undefined);
  assert.equal(host.sent.length, count + 2);
});

test('no panel partition inherits another panel partition’s trust', () => {
  for (const allowed of panelSessions) {
    const { auth, host } = setup();
    const page = fakePage(host, allowed);
    assert.equal(certificateError(auth.app, page), undefined);
    assert.equal(auth.respondToCertificate(host, { requestId: host.sent[0].payload.detail.requestId, trust: true }), true);
    assert.equal(certificateError(auth.app, fakePage(host, allowed, 8)), true);
    for (const isolated of panelSessions.filter((session) => session !== allowed)) {
      const count = host.sent.length;
      assert.equal(certificateError(auth.app, fakePage(host, isolated, 9 + count)), undefined);
      assert.equal(host.sent.length, count + 1);
    }
  }
});

test('trust uses the same leaf fingerprint the prompt displays', () => {
  const { auth, host, page } = setup();
  const reportedFingerprint = differentCertificate.fingerprint;
  assert.equal(certificateError(auth.app, page, { cert: { ...certificate, fingerprint: reportedFingerprint } }), undefined);
  const { requestId, fingerprint } = host.sent[0].payload.detail;
  assert.equal(fingerprint, hexFingerprint);
  assert.equal(auth.respondToCertificate(host, { requestId, trust: true }), true);
  assert.equal(certificateError(auth.app, page), true);
  assert.equal(certificateError(auth.app, page, { cert: differentCertificate }), undefined);
  assert.equal(certificateError(auth.app, page, { cert: { ...certificate, data: 'junk' } }), false);
  assert.equal(host.sent.length, 2);
});

test('an unparseable certificate is refused without a prompt', () => {
  const { auth, host, page } = setup();
  assert.equal(certificateError(auth.app, page, { cert: { ...certificate, data: 'junk' } }), false);
  assert.equal(host.sent.length, 0);
});

test('the latest certificate request wins in one tab and a second tab keeps its own request', () => {
  const { auth, host, page } = setup();
  const secondTab = fakePage(host, panelSession, 8);
  const first = certificateChallenge(auth.app, page);
  const second = certificateChallenge(auth.app, secondTab, { url: 'https://192.0.2.9/' });
  const replacement = certificateChallenge(auth.app, page, { cert: differentCertificate });
  const [stale, independent, latest] = host.sent.map(({ payload }) => payload.detail.requestId);
  assert.equal(auth.respondToCertificate(host, { requestId: stale, trust: true }), false);
  assert.deepEqual(first.calls, [false]);
  assert.equal(auth.respondToCertificate(host, { requestId: latest, trust: true }), true);
  assert.deepEqual(replacement.calls, [true]);
  assert.deepEqual(second.calls, []);
  secondTab.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(auth.respondToCertificate(host, { requestId: independent, trust: true }), true);
  assert.deepEqual(second.calls, [true]);
});
