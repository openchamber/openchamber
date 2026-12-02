import assert from 'node:assert/strict';
import test from 'node:test';

import { TOAST_ACTIVATOR_CLSID, ensureToastActivatorShortcut, startMenuShortcutPath } from './windows-toast-shortcut.mjs';

const fakeShell = (details) => {
  const writes = [];
  return {
    writes,
    readShortcutLink: () => {
      if (!details) throw new Error('no shortcut');
      return details;
    },
    writeShortcutLink: (file, operation, options) => {
      writes.push({ file, operation, options });
      return true;
    },
  };
};

const shortcut = startMenuShortcutPath('C:\\Users\\me\\AppData\\Roaming', 'OpenChamber');

test('the Start menu shortcut gets the toast activator once, keeping the app id', () => {
  const shell = fakeShell({ target: 'C:\\OpenChamber.exe', appUserModelId: 'dev.openchamber.desktop' });
  assert.equal(ensureToastActivatorShortcut({ shell, shortcutPath: shortcut, appUserModelId: 'dev.openchamber.desktop', log: console }), true);
  assert.deepEqual(shell.writes, [{
    file: 'C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\OpenChamber.lnk',
    operation: 'update',
    options: { toastActivatorClsid: TOAST_ACTIVATOR_CLSID, appUserModelId: 'dev.openchamber.desktop' },
  }]);

  const marked = fakeShell({ toastActivatorClsid: TOAST_ACTIVATOR_CLSID.toLowerCase() });
  assert.equal(ensureToastActivatorShortcut({ shell: marked, shortcutPath: shortcut, appUserModelId: 'x', log: console }), false);
  assert.equal(marked.writes.length, 0);
});

test('a missing shortcut is left alone', () => {
  const shell = fakeShell(null);
  assert.equal(ensureToastActivatorShortcut({ shell, shortcutPath: shortcut, appUserModelId: 'x', log: console }), false);
  assert.equal(shell.writes.length, 0);
});
