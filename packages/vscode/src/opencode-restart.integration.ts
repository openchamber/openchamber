import assert from 'node:assert/strict';
import { unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { readEnterprisePolicy } from '../../web/server/lib/enterprise-mode.js';
import { readMachineSetting } from './machine-settings';
import { createOpenCodeManager } from './opencode';

export const run = async (): Promise<void> => {
  const directory = process.env.OPENCHAMBER_RESTART_TEST_DIR;
  assert.ok(directory, 'Use a dedicated VS Code test profile and OPENCHAMBER_RESTART_TEST_DIR');
  assert.notEqual(process.platform, 'win32', 'The fixture requires a POSIX shell');
  const binary = path.join(directory, 'opencode');
  assert.equal(readMachineSetting('apiUrl'), '');
  assert.equal(readMachineSetting('opencodeBinary'), binary);
  assert.equal(readEnterprisePolicy().opencodeBinary, null, 'An administrator CLI pin would override the fixture');

  const failStart = path.join(directory, 'fail-start');
  const fixture = path.join(directory, 'server.cjs');

  await writeFile(binary, '#!/bin/sh\nexec node "$(dirname "$0")/server.cjs" "$@"\n', { mode: 0o755 });
  await writeFile(fixture, `
    if (process.argv.includes('--version')) {
      console.log('opencode 2.4.4');
      process.exit(0);
    }
    if (require('node:fs').existsSync(${JSON.stringify(failStart)})) process.exit(1);
    const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
    require('node:http').createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ version: '2.4.4' }));
    }).listen(port, '127.0.0.1', () => console.log('server listening on http://127.0.0.1:' + port));
  `);

  const manager = createOpenCodeManager({
    globalStorageUri: vscode.Uri.file(directory),
    extensionPath: directory,
    extensionMode: vscode.ExtensionMode.Test,
  });
  try {
    await manager.start();
    assert.equal(manager.getStatus(), 'connected');

    await writeFile(failStart, '');
    const failedRestart = await manager.restart();
    assert.equal(manager.getStatus(), 'error');
    assert.equal(failedRestart, false, 'A failed managed startup must report a failed restart');

    await unlink(failStart);
    assert.equal(await manager.restart(), true, 'A ready managed server must report a successful restart');
    assert.equal(manager.getStatus(), 'connected');
    console.log('Managed OpenCode restart test passed');
  } finally {
    await manager.stop();
  }
};
