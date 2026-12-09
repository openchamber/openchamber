import assert from 'node:assert/strict';
import test from 'node:test';

import { createBrowserPanelWindowOpen } from './browser-panel-window-open.mjs';

const createGuest = ({ opener }) => {
  const guest = {
    opener,
    destroyed: false,
    isDestroyed: () => guest.destroyed,
    close: () => { guest.destroyed = true; },
    once: () => {},
    setWindowOpenHandler: () => {},
  };
  return guest;
};

const createHarness = ({ agentSessionId = null } = {}) => {
  const windows = [];
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.webContents = options.webContents;
      windows.push(this);
    }

    static fromWebContents() {
      return null;
    }

    isDestroyed() {
      return false;
    }

    once() {}
  }
  const sent = [];
  let handler = null;
  const contents = {
    id: 7,
    session: {},
    hostWebContents: { isDestroyed: () => false, send: (channel, payload) => sent.push({ channel, payload }) },
    on: () => {},
    setWindowOpenHandler: (next) => { handler = next; },
  };
  const windowOpen = createBrowserPanelWindowOpen({
    BrowserWindow,
    log: { warn: () => {} },
    isBrowsingSession: () => true,
    agentActions: {
      userInput: () => {},
      actingSession: () => (agentSessionId === null ? null : { sessionId: agentSessionId }),
    },
  });
  windowOpen.attach(contents);
  const open = (details) => handler({ referrer: { url: '', policy: 'default' }, postBody: undefined, ...details });
  return { open, windows, sent, windowOpen };
};

test('a bare window.open that keeps its opener opens a popup window holding the same page', () => {
  const { open, windows, sent, windowOpen } = createHarness();
  const answer = open({ url: 'https://example.com/sign-in', disposition: 'foreground-tab', features: '' });
  assert.equal(answer.action, 'allow');
  const guest = createGuest({ opener: { frameToken: 'opener' } });
  const created = answer.createWindow({ ...answer.overrideBrowserWindowOptions, webContents: guest });
  assert.equal(created, guest);
  assert.equal(windows.length, 1);
  assert.equal(windows[0].webContents, guest);
  assert.equal(windows[0].options.webPreferences.sandbox, true);
  assert.equal(windowOpen.isBrowserPanelPopup(windows[0]), true);
  assert.deepEqual(sent, []);
  assert.equal(guest.destroyed, false);
});

test('a target=_blank link or a noopener open becomes a panel tab and its throwaway page is closed', async () => {
  const { open, windows, sent } = createHarness();
  const answer = open({ url: 'https://example.com/docs', disposition: 'background-tab', features: '' });
  assert.equal(answer.action, 'allow');
  const guest = createGuest({ opener: null });
  const created = answer.createWindow({ ...answer.overrideBrowserWindowOptions, webContents: guest });
  assert.equal(created, guest);
  assert.equal(windows.length, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.event, 'openchamber:browser-panel-open-tab');
  assert.equal(sent[0].payload.detail.url, 'https://example.com/docs');
  assert.equal(sent[0].payload.detail.background, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(guest.destroyed, true);
});

test('a window.open while an agent acts still opens a tab owned by its session, without a window', () => {
  const { open, windows, sent } = createHarness({ agentSessionId: 'ses_agent' });
  const answer = open({ url: 'https://example.com/result', disposition: 'foreground-tab', features: '' });
  assert.deepEqual(answer, { action: 'deny' });
  assert.equal(windows.length, 0);
  assert.equal(sent[0].payload.detail.sessionId, 'ses_agent');
});

test('a window.open with popup features opens a window straight away', () => {
  const { open, windows } = createHarness();
  const answer = open({ url: 'https://example.com/auth', disposition: 'new-window', features: 'popup' });
  assert.equal(answer.action, 'allow');
  const guest = createGuest({ opener: { frameToken: 'opener' } });
  answer.createWindow({ ...answer.overrideBrowserWindowOptions, webContents: guest });
  assert.equal(windows.length, 1);
});
