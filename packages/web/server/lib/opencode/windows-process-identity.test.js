import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';

import { createManagedProcessRegistry } from './managed-process-registry.js';
import { createGuestServiceRegistry } from '../guests/service-registry.js';
import { reapWindowsLaunch, windowsLaunchProofSchema } from './windows-process-identity.js';

const guard = path.resolve(import.meta.dirname, '../../../../../scripts/verify/network-guard.cjs');
const fixture = ['--preload', guard, '-e', 'setTimeout(() => {}, 30_000)'];
const running = (pid) => {
  try { return process.kill(pid, 0); } catch { return false; }
};

for (const kind of ['managed', 'guest']) {
  test.skipIf(process.platform !== 'win32')(`${kind}: reaps its real leftover and preserves a substituted live PID and its record`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), `oc-win-${kind}-`));
    const foreign = spawn(process.execPath, fixture, { stdio: 'ignore', windowsHide: true });
    const foreignExit = once(foreign, 'exit');
    let ownRecord;
    try {
      const managed = new URL('./managed-process-registry.ts', import.meta.url).href;
      const guest = new URL('../guests/service-registry.ts', import.meta.url).href;
      const script = `
        import { spawn } from 'node:child_process';
        import { readFile } from 'node:fs/promises';
        import { join } from 'node:path';
        import { createManagedProcessRegistry } from ${JSON.stringify(managed)};
        import { createGuestServiceRegistry } from ${JSON.stringify(guest)};
        const directory = ${JSON.stringify(dir)};
        const child = spawn(process.execPath, ${JSON.stringify(fixture)}, {
          detached: true, windowsHide: true, stdio: 'ignore',
        });
        child.unref();
        if (${JSON.stringify(kind)} === 'managed') {
          await createManagedProcessRegistry({ directory }).registerManagedProcess({ child });
        } else {
          await createGuestServiceRegistry().recordGuestService(directory, {
            child, pid: child.pid, token: 'fixture-only', guestId: 'fixture', entry: 'fixture', execPath: process.execPath,
          });
        }
        console.log(await readFile(join(directory, child.pid + '.json'), 'utf8'));
      `;
      const host = spawn(process.execPath, ['--preload', guard, '-e', script], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
      let output = '';
      host.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
      expect((await once(host, 'close'))[0]).toBe(0);
      ownRecord = JSON.parse(output);
      expect(ownRecord.identity).toMatch(/^[a-f0-9]{32}:\d+$/);
      expect(ownRecord.ownerIdentity).toMatch(/^[a-f0-9]{32}:\d+$/);
      expect(running(ownRecord.pid)).toBe(true);
      expect(running(ownRecord.ownerPid)).toBe(false);

      const foreignPath = path.join(dir, `${foreign.pid}.json`);
      const substituted = JSON.stringify({ ...ownRecord, pid: foreign.pid });
      await fs.writeFile(foreignPath, substituted);
      const signal = AbortSignal.timeout(10_000);
      const result = kind === 'managed'
        ? await createManagedProcessRegistry({ directory: dir }).reapOrphanedProcesses({ signal })
        : await createGuestServiceRegistry().reapOrphanedGuestServices(dir, { signal });

      expect(result).toEqual({ inspected: 2, reaped: 1 });
      expect(running(ownRecord.pid)).toBe(false);
      expect(running(foreign.pid)).toBe(true);
      expect(await fs.readdir(dir)).toEqual([`${foreign.pid}.json`]);
      expect(await fs.readFile(foreignPath, 'utf8')).toBe(substituted);
    } finally {
      if (ownRecord && running(ownRecord.pid)) {
        await reapWindowsLaunch(ownRecord.pid, windowsLaunchProofSchema.parse(ownRecord));
      }
      foreign.kill();
      await foreignExit;
      await fs.rm(dir, { recursive: true, force: true });
    }
  }, 25_000);
}
