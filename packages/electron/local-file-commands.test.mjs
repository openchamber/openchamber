import assert from 'node:assert/strict';
import test from 'node:test';
import { isLocalFileCommand, requireLocalFileWindow } from './local-file-commands.mjs';

test('a window showing another machine cannot open or reveal files on this computer', () => {
  for (const command of ['desktop_open_path', 'desktop_reveal_path', 'desktop_open_file_in_app']) assert.ok(isLocalFileCommand(command));
  const refused = (window, local = false) => assert.throws(() => requireLocalFileWindow(window, () => local), /Local desktop window/);
  refused(null, true);
  refused({ __ocRuntimeKey: 'host:saved' }, true);
  refused({ __ocRuntimeKey: 'local', __ocPrivateRelay: true }, true);
  refused({});
  requireLocalFileWindow({ __ocRuntimeKey: 'local' }, () => false);
  requireLocalFileWindow({}, () => true);
});
