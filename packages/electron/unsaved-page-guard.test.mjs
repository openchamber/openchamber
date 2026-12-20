import assert from 'node:assert/strict';
import test from 'node:test';

import { COMMANDS_SAFE_FOR_REMOTE } from './remote-page-policy.mjs';
import { createUnsavedPageGuard, sanitizeUnsavedPageTitle } from './unsaved-page-guard.mjs';

const createMockWebContents = () => {
  const listeners = new Map();
  let destroyed = false;
  return {
    on(event, handler) {
      const list = listeners.get(event) ?? [];
      list.push(handler);
      listeners.set(event, list);
    },
    emit(event) {
      for (const handler of listeners.get(event) ?? []) handler();
    },
    isDestroyed: () => destroyed,
    destroy() {
      destroyed = true;
      this.emit('destroyed');
    },
  };
};

const createMockWindow = (contents) => ({
  webContents: contents,
  isDestroyed: () => contents.isDestroyed(),
});

test('desktop_set_unsaved_page_guard is permitted for remote pages', () => {
  assert.equal(COMMANDS_SAFE_FOR_REMOTE.has('desktop_set_unsaved_page_guard'), true);
});

test('sanitizeUnsavedPageTitle strips control/bidi characters and falls back cleanly', () => {
  assert.equal(sanitizeUnsavedPageTitle('  Config\u202e\nEditor  '), 'Config Editor');
  assert.equal(sanitizeUnsavedPageTitle('   '), 'OpenChamber');
  assert.equal(sanitizeUnsavedPageTitle(null), 'OpenChamber');
});

test('per-window registration clears automatically on did-navigate, render-process-gone, and destroy', () => {
  const contents = createMockWebContents();
  const win = createMockWindow(contents);
  const guard = createUnsavedPageGuard({
    getWindows: () => [win],
    showMessageBoxSync: () => 1,
  });

  guard.set(contents, { dirty: true, title: 'Rules Editor' });
  assert.equal(guard.has(contents), true);
  assert.equal(guard.hasAny(), true);

  contents.emit('did-navigate');
  assert.equal(guard.has(contents), false);
  assert.equal(guard.hasAny(), false);

  guard.set(contents, { dirty: true, title: 'Rules Editor' });
  contents.emit('render-process-gone');
  assert.equal(guard.has(contents), false);

  guard.set(contents, { dirty: true, title: 'Rules Editor' });
  contents.destroy();
  assert.equal(guard.has(contents), false);
});

test('handleWillPreventUnload prompts only for guarded windows, keeps guard until real unload/destroy, and permits forceBypass', () => {
  const contents = createMockWebContents();
  const otherContents = createMockWebContents();
  const win = createMockWindow(contents);
  const otherWin = createMockWindow(otherContents);
  const prompts = [];
  let nextResponse = 1; // Stay

  const guard = createUnsavedPageGuard({
    getLocale: () => 'en',
    getWindows: () => [win, otherWin],
    showMessageBoxSync: (_window, options) => {
      prompts.push(options);
      return nextResponse;
    },
  });

  // Unrelated unload veto without guard does not show a dirty-page prompt.
  let prevented = false;
  assert.equal(guard.handleWillPreventUnload({ preventDefault: () => { prevented = true; } }, otherWin), false);
  assert.equal(prevented, false);
  assert.equal(prompts.length, 0);

  guard.set(contents, { dirty: true, title: 'Rules Editor' });

  // Stay leaves unload cancelled and keeps the guard active.
  prevented = false;
  assert.equal(guard.handleWillPreventUnload({ preventDefault: () => { prevented = true; } }, win), false);
  assert.equal(prevented, false);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].detail, /Rules Editor/);
  assert.equal(guard.has(contents), true);

  // Leave calls event.preventDefault() (Electron permits unload) but keeps the
  // guard armed until did-navigate/destroyed/clear so a hide-to-tray window
  // that stayed alive still guards a subsequent quit.
  nextResponse = 0;
  prevented = false;
  assert.equal(guard.handleWillPreventUnload({ preventDefault: () => { prevented = true; } }, win), true);
  assert.equal(prevented, true);
  assert.equal(guard.has(contents), true);
  assert.equal(guard.hasAny(), true);

  // Actual navigation clears the guard.
  contents.emit('did-navigate');
  assert.equal(guard.has(contents), false);

  // Force bypass permits unload without prompting even while dirty.
  guard.set(contents, { dirty: true, title: 'Rules Editor' });
  prevented = false;
  assert.equal(guard.handleWillPreventUnload({ preventDefault: () => { prevented = true; } }, win, { forceBypass: true }), true);
  assert.equal(prevented, true);
  assert.equal(prompts.length, 2);
});

test('formatQuitPrompt aggregates multiple dirty windows and combines with quit risk detail', () => {
  const c1 = createMockWebContents();
  const c2 = createMockWebContents();
  const w1 = createMockWindow(c1);
  const w2 = createMockWindow(c2);
  const guard = createUnsavedPageGuard({
    getLocale: () => 'en',
    getWindows: () => [w1, w2],
    showMessageBoxSync: () => 1,
  });

  guard.set(c1, { dirty: true, title: 'Page One' });
  guard.set(c2, { dirty: true, title: 'Page Two' });

  const combined = guard.formatQuitPrompt({ quitRiskDetail: 'Quitting stops an active tunnel.' });
  assert.ok(combined);
  assert.match(combined.detail, /Page One, Page Two/);
  assert.match(combined.detail, /active tunnel/);
  assert.equal(combined.dirtyWindows.length, 2);
});

test('confirmUserExit keeps Window A guarded if quit is cancelled on a newly dirtied Window B', async () => {
  const c1 = createMockWebContents();
  const c2 = createMockWebContents();
  const w1 = { ...createMockWindow(c1), isVisible: () => true };
  const w2 = { ...createMockWindow(c2), isVisible: () => true };
  const prompts = [];
  let allowSecondQuit = false;

  const guard = createUnsavedPageGuard({
    getLocale: () => 'en',
    getWindows: () => [w1, w2],
    showMessageBoxSync: () => 1,
    showMessageBox: async (_window, options) => {
      prompts.push(options.detail);
      if (prompts.length === 1) {
        // Window B becomes dirty while Window A's prompt is open.
        guard.set(c2, { dirty: true, title: 'Window B' });
        return { response: 0 }; // Leave Window A
      }
      if (prompts.length === 2) {
        return { response: 1 }; // Stay on Window B (cancels entire quit)
      }
      return { response: allowSecondQuit ? 0 : 1 };
    },
  });

  guard.set(c1, { dirty: true, title: 'Window A' });
  const state = { quitConfirmationPending: false, quitInProgress: false };
  const quitRisk = { refresh: async () => {}, requiresConfirmation: () => false, message: () => '' };

  const firstAttempt = await guard.confirmUserExit({ state, quitRisk, shouldCheckRisk: false });
  assert.equal(firstAttempt, false);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Window A/);
  assert.match(prompts[1], /Window B/);
  // Both guards remain registered after cancelled quit.
  assert.equal(guard.has(c1), true);
  assert.equal(guard.has(c2), true);
  assert.equal(state.quitConfirmationPending, false);

  // Saving Window B and quitting again must still prompt for Window A.
  guard.set(c2, { dirty: false });
  allowSecondQuit = true;
  const secondAttempt = await guard.confirmUserExit({ state, quitRisk, shouldCheckRisk: false });
  assert.equal(secondAttempt, true);
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /Window A/);
  assert.equal(guard.has(c1), false);
});

test('confirmUserExit prompts again if a confirmed window saves and starts a new dirty draft during the prompt', async () => {
  const c1 = createMockWebContents();
  const c2 = createMockWebContents();
  const w1 = { ...createMockWindow(c1), isVisible: () => true };
  const w2 = { ...createMockWindow(c2), isVisible: () => true };
  const prompts = [];

  const guard = createUnsavedPageGuard({
    getLocale: () => 'en',
    getWindows: () => [w1, w2],
    showMessageBoxSync: () => 1,
    showMessageBox: async (_window, options) => {
      prompts.push(options.detail);
      if (prompts.length === 1) {
        // Window B saves old page and makes new edits on another page while prompt 1 is open.
        guard.set(c2, { dirty: false });
        guard.set(c2, { dirty: true, title: 'New Page in B' });
        return { response: 0 };
      }
      return { response: 1 }; // Stay on New Page in B
    },
  });

  guard.set(c1, { dirty: true, title: 'Page A' });
  guard.set(c2, { dirty: true, title: 'Old Page B' });
  const state = { quitConfirmationPending: false, quitInProgress: false };
  const quitRisk = { refresh: async () => {}, requiresConfirmation: () => false, message: () => '' };

  const confirmed = await guard.confirmUserExit({ state, quitRisk, shouldCheckRisk: false });
  assert.equal(confirmed, false);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Page A, Old Page B/);
  assert.match(prompts[1], /New Page in B/);
  assert.equal(guard.has(c1), true);
  assert.equal(guard.has(c2), true);
});

test('handleWillPreventUnload ignores destroyed windows without reading webContents', () => {
  const destroyedWindow = {
    isDestroyed: () => true,
    get webContents() {
      throw new TypeError('Object has been destroyed');
    },
  };
  const guard = createUnsavedPageGuard({
    getWindows: () => [destroyedWindow],
    showMessageBoxSync: () => 1,
  });

  let prevented = false;
  assert.equal(
    guard.handleWillPreventUnload({ preventDefault: () => { prevented = true; } }, destroyedWindow),
    false,
  );
  assert.equal(prevented, false);
  assert.equal(guard.hasAny(), false);
});
