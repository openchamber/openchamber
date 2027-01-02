// A DNS trap for each worker: every unknown address asks this resolver, fails at once, and is named.
import { spawn, type Subprocess } from 'bun';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type NetGuard = { address: string; log: string; reset(): void; read(): string[]; stop(): void };
export type NetGuards = { at(number: number): NetGuard; stop(): void };

export function startNetGuards(count: number): NetGuards {
  const dir = mkdtempSync(path.join(tmpdir(), 'parity-netguard-'));
  const children: Subprocess[] = [];
  const guards: NetGuard[] = [];
  for (let i = 0; i < count; i += 1) {
    const address = `127.53.1.${i + 1}`;
    const log = path.join(dir, `deny-${i}.log`);
    writeFileSync(log, '');
    const child = spawn(['/usr/bin/node', path.join(import.meta.dir, 'netguard.mjs'), log, address], { stdout: 'ignore', stderr: 'ignore' });
    children.push(child);
    guards.push({
      address, log,
      reset() { try { writeFileSync(log, ''); } catch { /* keep going */ } },
      read() { try { return readFileSync(log, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean); } catch { return []; } },
      stop() { try { child.kill('SIGTERM'); } catch { /* already gone */ } },
    });
  }
  return {
    at(number: number) { return guards[number] as NetGuard; },
    stop() {
      for (const child of children) { try { child.kill('SIGTERM'); } catch { /* already gone */ } }
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* keep going */ }
    },
  };
}
