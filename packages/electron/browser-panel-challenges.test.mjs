import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { BROWSER_PANEL_AUTH_EVENT, createBrowserPanelChallenges } from './browser-panel-challenges.mjs';

const panelSession = {};
const appSession = {};

const fakeHost = () => {
  const sent = [];
  return { sent, isDestroyed: () => false, send: (channel, payload) => sent.push({ channel, payload }) };
};

const fakePage = (host, session = panelSession, id = 7) => Object.assign(new EventEmitter(), {
  id, session, hostWebContents: host, isDestroyed: () => false,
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
  const challenges = createBrowserPanelChallenges({ app, isPanelSession: (candidate) => candidate === panelSession, canAnswer: (host) => !host.remote });
  const respond = (sender, args) => challenges.invoke({ webContents: sender }, 'desktop_browser_auth_respond', args).answered;
  const host = fakeHost();
  return { auth: { app, respond }, host, page: fakePage(host) };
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

test('answers only sign-in commands and refuses an answer without its request', () => {
  const app = new EventEmitter();
  const challenges = createBrowserPanelChallenges({ app, isPanelSession: () => true, canAnswer: () => true });
  assert.equal(challenges.handles('desktop_browser_auth_respond'), true);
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
