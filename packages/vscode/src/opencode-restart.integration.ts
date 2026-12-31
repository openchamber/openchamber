import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { readEnterprisePolicy } from '../../host-shared/lib/enterprise-mode.js';
import { readMachineSetting } from './machine-settings';
import { createOpenCodeManager } from './opencode';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const readLines = async (file: string) => (await readFile(file, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);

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
  const serverPid = path.join(directory, 'server.pid');
  const holderPid = path.join(directory, 'holder.pid');
  const groupChildPids = path.join(directory, 'group-child.pids');
  const groupChildLog = path.join(directory, 'group-child.log');
  const upgradeStarted = path.join(directory, 'upgrade-started');
  const upgradeRelease = path.join(directory, 'upgrade-release');
  const registry = path.join(process.env.OPENCHAMBER_DATA_DIR?.trim() || directory, 'managed-opencode', 'vscode');

  await Promise.all([holderPid, groupChildPids, groupChildLog, upgradeStarted, upgradeRelease].map((file) => rm(file, { force: true })));
  const groupChildScript = `
    const log = (line) => require('node:fs').appendFileSync(${JSON.stringify(groupChildLog)}, process.pid + ' ' + line + '\\n');
    process.on('SIGTERM', () => log('term'));
    process.on('SIGUSR2', () => log('usr2'));
    log('ready');
    setInterval(() => {}, 1000);
  `;
  await writeFile(binary, '#!/bin/sh\nexec node "$(dirname "$0")/server.cjs" "$@"\n', { mode: 0o755 });
  await writeFile(fixture, `
    const fs = require('node:fs');
    const { spawn } = require('node:child_process');
    if (process.argv.includes('--version')) {
      console.log('opencode 2.4.4');
      process.exit(0);
    }
    if (process.argv.includes('upgrade')) {
      fs.writeFileSync(${JSON.stringify(upgradeStarted)}, '');
      setInterval(() => { if (fs.existsSync(${JSON.stringify(upgradeRelease)})) process.exit(0); }, 50);
    } else {
      if (fs.existsSync(${JSON.stringify(failStart)})) process.exit(1);
      const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
      require('node:http').createServer((request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        if (request.url === '/exit-holding-stderr' || request.url === '/hold-stderr') {
          const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: ['ignore', 'ignore', 'inherit'] });
          fs.writeFileSync(${JSON.stringify(holderPid)}, String(holder.pid));
          if (request.url === '/hold-stderr') {
            response.end('{}');
            return;
          }
        }
        if (request.url.startsWith('/exit')) {
          const groupChild = spawn(process.execPath, ['-e', ${JSON.stringify(groupChildScript)}], { stdio: 'ignore' });
          fs.appendFileSync(${JSON.stringify(groupChildPids)}, groupChild.pid + '\\n');
          response.end('{}', () => process.exit(3));
          return;
        }
        response.end(JSON.stringify({ version: '2.4.4' }));
      }).listen(port, '127.0.0.1', () => {
        fs.writeFileSync(${JSON.stringify(serverPid)}, String(process.pid));
        console.log('server listening on http://127.0.0.1:' + port);
      });
    }
  `);

  const createManager = () => createOpenCodeManager({
    globalStorageUri: vscode.Uri.file(directory),
    extensionPath: directory,
    extensionMode: vscode.ExtensionMode.Test,
  });
  const manager = createManager();
  const exitServer = async (route: string) => {
    await fetch(`${manager.getApiUrl()}${route}`);
    for (let attempt = 0; attempt < 50 && manager.getStatus() === 'connected'; attempt++) await sleep(100);
    assert.equal(manager.getStatus(), 'error', 'A managed server that exits on its own must not stay connected');
    assert.equal(await manager.probeHealth(), false);
    assert.equal(manager.getApiUrl(), null, 'Requests must not reach the exited server');
    assert.equal(manager.getDebugInfo().lastExitCode, 3);
  };
  const latestGroupChild = async () => {
    const child = Number((await readLines(groupChildPids)).at(-1));
    for (let attempt = 0; attempt < 20 && !(await readLines(groupChildLog)).includes(`${child} ready`); attempt++) await sleep(100);
    return child;
  };
  const assertUnsignaled = async (child: number) => {
    process.kill(child, 'SIGUSR2');
    for (let attempt = 0; attempt < 20 && !(await readLines(groupChildLog)).includes(`${child} usr2`); attempt++) await sleep(100);
    assert.ok((await readLines(groupChildLog)).includes(`${child} usr2`), 'A child left in the group of the exited server must still run');
    assert.ok(!(await readLines(groupChildLog)).includes(`${child} term`), 'Nothing may signal the group before a stop or restart');
  };
  const assertEnded = async (child: number) => {
    for (let attempt = 0; attempt < 20 && alive(child); attempt++) await sleep(100);
    assert.equal(alive(child), false, 'Stop or Restart must end a child that ignores SIGTERM');
  };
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

    const crashedPid = Number(await readFile(serverPid, 'utf8'));
    await exitServer('/exit');
    const leftover = await latestGroupChild();
    await assertUnsignaled(leftover);
    assert.ok(existsSync(path.join(registry, `${crashedPid}.json`)), 'The exited server stays owned until a stop or restart');
    await manager.start();
    assert.equal(manager.getStatus(), 'connected', 'A start after the exit must replace the exited server');
    assert.equal((await fetch(`${manager.getApiUrl()}/api/info`)).status, 200);
    await assertEnded(leftover);
    assert.ok(!existsSync(path.join(registry, `${crashedPid}.json`)));

    const heldPid = Number(await readFile(serverPid, 'utf8'));
    await exitServer('/exit-holding-stderr');
    const heldLeftover = await latestGroupChild();
    assert.equal(await manager.restart(), true, 'Restart must connect a new server when cleanup of the exited one cannot finish');
    await assertEnded(heldLeftover);
    assert.ok(existsSync(path.join(registry, `${heldPid}.json`)), 'A cleanup that cannot confirm the exit must keep the ownership record');
    process.kill(Number(await readFile(holderPid, 'utf8')), 'SIGKILL');
    await sleep(500);
    assert.equal(manager.getStatus(), 'connected', 'The exited server must not take down its replacement');
    assert.equal((await fetch(`${manager.getApiUrl()}/api/info`)).status, 200);

    const hungPid = Number(await readFile(serverPid, 'utf8'));
    process.kill(hungPid, 'SIGSTOP');
    assert.equal(await manager.probeHealth(), false, 'A managed server that stops answering must not stay connected');
    assert.equal(manager.getStatus(), 'error');
    await manager.start();
    assert.equal(manager.getStatus(), 'error', 'A start must not report a server that stopped answering as connected');
    process.kill(hungPid, 'SIGCONT');
    assert.equal(await manager.probeHealth(), true, 'A managed server that answers again must reconnect');
    assert.equal(manager.getStatus(), 'connected');

    const upgrading = manager.upgradeCli();
    for (let attempt = 0; attempt < 50 && !existsSync(upgradeStarted); attempt++) await sleep(100);
    assert.ok(existsSync(upgradeStarted), 'The upgrade must hold the manager queue');
    const stopping = manager.stop();
    const stoppedPid = Number(await readFile(serverPid, 'utf8'));
    await exitServer('/exit');
    const stoppedLeftover = await latestGroupChild();
    await writeFile(upgradeRelease, '');
    await Promise.all([upgrading, stopping]);
    assert.equal(manager.getStatus(), 'disconnected');
    await assertEnded(stoppedLeftover);
    assert.ok(!existsSync(path.join(registry, `${stoppedPid}.json`)));
  } finally {
    await writeFile(upgradeRelease, '');
    await manager.stop();
    for (const pid of [...await readLines(holderPid), ...await readLines(groupChildPids)].map(Number)) {
      if (alive(pid)) process.kill(pid, 'SIGKILL');
    }
  }

  for (const action of ['restart', 'stop'] as const) {
    const liveManager = createManager();
    let holder: number | undefined;
    try {
      await liveManager.start();
      assert.equal(liveManager.getStatus(), 'connected');
      const livePid = Number(await readFile(serverPid, 'utf8'));
      assert.equal((await fetch(`${liveManager.getApiUrl()}/hold-stderr`)).status, 200);
      holder = Number(await readFile(holderPid, 'utf8'));
      assert.ok(alive(livePid), `The server must still be alive before ${action}`);
      await assert.rejects(liveManager[action](), /Owned process did not close after termination/,
        `${action} must report incomplete cleanup of a server it terminated`);
      assert.equal(alive(livePid), false, 'The root must have exited during termination');
      assert.equal(Number(await readFile(serverPid, 'utf8')), livePid, 'A failed cleanup must not launch a replacement');
      assert.ok(existsSync(path.join(registry, `${livePid}.json`)), 'Incomplete cleanup must keep the ownership record');
    } finally {
      if (holder && alive(holder)) process.kill(holder, 'SIGKILL');
      await liveManager.stop().catch(() => {});
    }
  }
  console.log('Managed OpenCode restart test passed');
};
