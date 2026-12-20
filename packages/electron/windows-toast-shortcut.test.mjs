import assert from 'node:assert/strict';
import test from 'node:test';

import { TOAST_ACTIVATOR_CLSID, ensureToastActivatorShortcut, resolveStartMenuShortcutPath, startMenuShortcutPath } from './windows-toast-shortcut.mjs';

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

test('the shortcut is looked up where Windows keeps this user\'s Start menu, even when it is redirected', async () => {
  const output = '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders\r\n    Programs    REG_SZ    \\\\fileserver\\profiles\\me\\Start Menu\\Programs\r\n\r\n';
  const redirected = await resolveStartMenuShortcutPath({ appDataDir: 'C:\\Users\\me\\AppData\\Roaming', productName: 'OpenChamber', run: (_file, _args, _options, done) => done(null, output) });
  assert.equal(redirected, '\\\\fileserver\\profiles\\me\\Start Menu\\Programs\\OpenChamber.lnk');
  const fallback = await resolveStartMenuShortcutPath({ appDataDir: 'C:\\Users\\me\\AppData\\Roaming', productName: 'OpenChamber', run: (_file, _args, _options, done) => done(new Error('no reg')) });
  assert.equal(fallback, startMenuShortcutPath('C:\\Users\\me\\AppData\\Roaming', 'OpenChamber'));
});
