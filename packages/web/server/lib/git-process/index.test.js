import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GitProcessHost, startHelperProcess } from './index.js';
import { simpleGit, simpleGitSpawnsThroughHelper } from '../git/simple-git-loader.js';

const unix = process.platform !== 'win32';
const PARENT_OF_GIT = ['-c', 'alias.parent=!ps -o ppid= -p $PPID', 'parent'];

let repository;
beforeAll(() => {
  repository = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'oc-git-process-')));
  execFileSync('git', ['init', '-q', repository]);
});
afterAll(() => rmSync(repository, { recursive: true, force: true }));

const hostWithHelpers = () => {
  const helpers = [];
  const host = new GitProcessHost(() => {
    const helper = startHelperProcess();
    helpers.push(helper);
    return helper;
  });
  return { host, helpers };
};

describe.skipIf(!unix)('git started by the server', () => {
  it('runs in the helper process, also when simple-git starts it', async () => {
    const { host, helpers } = hostWithHelpers();
    try {
      const { stdout } = await host.execFile('git', ['-C', repository, ...PARENT_OF_GIT], { encoding: 'utf8' });
      expect(Number(stdout.trim())).toBe(helpers[0].pid);
    } finally {
      host.stop();
    }

    expect(simpleGitSpawnsThroughHelper).toBe(true);
    const fromSimpleGit = await simpleGit({ baseDir: repository, unsafe: { allowUnsafeAlias: true } }).raw(PARENT_OF_GIT);
    const parent = Number(fromSimpleGit.trim());
    expect(parent).toBeGreaterThan(1);
    expect(parent).not.toBe(process.pid);
  });
});

describe('git output and failures', () => {
  it('answers the way execFile does', async () => {
    const { host } = hostWithHelpers();
    try {
      const failed = await host.execFile('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).catch((error) => error);
      expect(failed.code).toBe(128);
      expect(String(failed.stderr)).toMatch(/HEAD/);
      expect(failed.stdout).toBe('HEAD\n');

      const missing = await host.execFile(path.join(repository, 'no-such-git'), []).catch((error) => error);
      expect(missing.code).toBe('ENOENT');

      const slow = await host.execFile(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 100, killSignal: 'SIGKILL' }).catch((error) => error);
      expect(slow.killed).toBe(true);
      expect(slow.signal).toBe('SIGKILL');

      const bytes = await host.execFile('git', ['hash-object', '--stdin'], { encoding: 'buffer', input: 'hello\n' });
      expect(Buffer.isBuffer(bytes.stdout)).toBe(true);
      expect(bytes.stdout.toString().trim()).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    } finally {
      host.stop();
    }
  });

  it('starts nothing once its deadline passed, also when the helper starts later than that, and runs a buffered git only for the time left', async () => {
    const { host } = hostWithHelpers();
    const marker = path.join(repository, 'started-late');
    try {
      const late = await host.execFile(process.execPath, ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`], { deadline: Date.now() + 1 }).catch((error) => error);
      expect(late.killed).toBe(true);
      const lateStream = host.spawn(process.execPath, ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`], { deadline: Date.now() - 1 });
      const streamError = new Promise((resolve) => lateStream.on('error', resolve));
      await new Promise((resolve) => lateStream.on('close', resolve));
      expect(await streamError).toMatchObject({ killed: true });
      expect(existsSync(marker)).toBe(false);
      const slow = await host.execFile(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { deadline: Date.now() + 1000, killSignal: 'SIGKILL' }).catch((error) => error);
      expect(slow).toMatchObject({ killed: true, signal: 'SIGKILL' });
    } finally {
      host.stop();
    }
  });

  it('streams a spawned git, takes its input and reports exit before close', async () => {
    const { host } = hostWithHelpers();
    try {
      const child = host.spawn('git', ['hash-object', '--stdin'], { cwd: repository });
      const events = [];
      let output = '';
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.on('exit', (code) => events.push(`exit ${code}`));
      const closed = new Promise((resolve) => child.on('close', (code) => { events.push(`close ${code}`); resolve(); }));
      child.stdin.end('hello\n');
      await closed;
      expect(output.trim()).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
      expect(events).toEqual(['exit 0', 'close 0']);
      expect(child.pid).toBeGreaterThan(0);
    } finally {
      host.stop();
    }
  });

  it('fails what was running when the helper dies and starts a new helper for the next git', async () => {
    const { host, helpers } = hostWithHelpers();
    try {
      const waiting = host.execFile(process.execPath, ['-e', 'setTimeout(() => {}, 10000)']).catch((error) => error);
      const streaming = host.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)']);
      const streamErrors = [];
      streaming.on('error', (error) => streamErrors.push(error.code));
      const streamClosed = new Promise((resolve) => streaming.on('close', resolve));

      helpers[0].kill('SIGKILL');

      expect((await waiting).code).toBe('EGITHELPER');
      await streamClosed;
      expect(streamErrors).toEqual(['EGITHELPER']);
      expect(host.running).toBe(0);

      const { stdout } = await host.execFile('git', ['--version'], { encoding: 'utf8' });
      expect(stdout).toMatch(/^git version/);
      expect(helpers).toHaveLength(2);
    } finally {
      host.stop();
    }
  });
});
