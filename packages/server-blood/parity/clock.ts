// A stable wall clock for parity runs. The stand, the servers and the player
// see the same fixed day, so a day boundary never falls in the middle of a
// scene and recorded days and dates stay comparable whenever the check runs.
// The servers keep the monotonic clock for their timers.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const CLOCK_ANCHOR = process.env.PARITY_CLOCK_ANCHOR ?? '2027-01-01T12:00:00Z';

export function clockDir(): string {
  return process.env.PARITY_CLOCK_DIR ?? '';
}
// The library and its shift file as the sandboxed program sees them.
export function clockMount(): string[] {
  const dir = clockDir();
  return dir ? ['--ro-bind', dir, '/parity-clock'] : [];
}
export function clockEnv(): Record<string, string> {
  return clockDir() ? { LD_PRELOAD: '/parity-clock/clock.so', PARITY_CLOCK: '/parity-clock/clock' } : {};
}
export function clockShift(): number {
  return Number(process.env.PARITY_CLOCK_SHIFT_MS ?? 0);
}

function library(): string {
  const source = path.join(import.meta.dir, 'chat/clock.c');
  const cache = path.join(process.env.XDG_CACHE_HOME ?? path.join(process.env.HOME ?? '', '.cache'), 'openchamber-parity');
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const so = path.join(cache, `clock-${Bun.hash(readFileSync(source)).toString(16)}.so`);
  if (existsSync(so)) return so;
  const fresh = mkdtempSync(path.join(cache, 'clock-'));
  const made = Bun.spawnSync(['cc', '-shared', '-fPIC', '-O1', '-o', path.join(fresh, 'clock.so'), source]);
  if (!made.success) throw new Error(`clock.c did not compile:\n${made.stderr}`);
  renameSync(path.join(fresh, 'clock.so'), so);
  rmSync(fresh, { recursive: true, force: true });
  return so;
}

export function setupClock(): void {
  mkdirSync('/tmp/opencode', { recursive: true });
  const dir = mkdtempSync('/tmp/opencode/parity-clock-');
  cpSync(library(), path.join(dir, 'clock.so'));
  const shift = Date.parse(CLOCK_ANCHOR) - Date.now();
  const cell = Buffer.alloc(8);
  cell.writeBigInt64LE(BigInt(shift));
  writeFileSync(path.join(dir, 'clock'), cell, { mode: 0o600 });
  process.stdout.write(`export PARITY_CLOCK_DIR=${dir}\nexport PARITY_CLOCK_SHIFT_MS=${shift}\nexport LD_PRELOAD=${dir}/clock.so\nexport PARITY_CLOCK=${dir}/clock\n`);
}

if (import.meta.main && process.argv[2] === 'env') setupClock();
