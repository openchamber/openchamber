// The wall clock of a scene. The server under test and its OpenCode stand-in share it.
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { clockShift } from '../clock.ts';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

export class Timeline {
  shift: number;
  // When each stretch of the wall clock began.
  private starts: number[] = [];
  constructor(start: string, private file: string) { this.starts.push(Date.parse(start)); this.shift = Date.parse(start) - Date.now(); writeFileSync(file, Buffer.alloc(8), { mode: 0o600 }); this.write(); }
  // In place: the servers have the file mapped.
  private write() { const cell = Buffer.alloc(8); cell.writeBigInt64LE(BigInt(this.shift + clockShift())); const file = openSync(this.file, 'r+'); writeSync(file, cell, 0, 8, 0); closeSync(file); }
  set(at: string) { this.starts.push(Date.parse(at)); this.shift = Date.parse(at) - Date.now(); this.write(); }
  // A whole minute was chosen by a schedule and has to be the same on both servers. Any other moment is when something happened.
  number(value: number): string {
    const away = value - Date.now() - this.shift;
    if (!Number.isInteger(value) || Math.abs(away) > 800 * DAY) return String(value);
    if (value % MINUTE === 0) return `<${new Date(value).toISOString()}>`;
    if (Math.abs(away) > 40 * DAY) return String(value);
    // Between two stretches the exact distance hangs on how long the steps took.
    const stretch = this.starts.slice(0, -1).findLastIndex((start, i) => value >= start && value < Math.min(start + 3 * MINUTE, this.starts[i + 1]));
    if (stretch >= 0) return `<clock ${stretch}>`;
    // "Now" plus the time left until a minute, with the clock read twice.
    const whole = Math.round(value / MINUTE) * MINUTE;
    if (away > 0 && Math.abs(value - whole) < 20) return `<${new Date(whole).toISOString()}>`;
    // What is still a few seconds ahead is not over yet.
    // Retries come after 30 s, so a minute ends 45 s past the whole one.
    const minutes = away > 2000 && away < 90_000 ? 1 : away > 0 ? Math.ceil((away - 15_000) / MINUTE) : Math.round(away / MINUTE);
    if (minutes === 0 || minutes === -1) return '<now>';
    return `<now ${minutes > 0 ? '+' : ''}${minutes} min>`;
  }
  iso(text: string): string { const shown = this.number(Date.parse(text)); return /^<(now|clock)/.test(shown) ? `${shown.slice(0, -1)} iso>` : text; }
}

let library = '';
// Compiled once per version of clock.c.
export function clockLibrary(): string {
  if (library) return library;
  const source = path.join(import.meta.dir, 'clock.c');
  const cache = path.join(process.env.XDG_CACHE_HOME ?? path.join(homedir(), '.cache'), 'openchamber-parity');
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  library = path.join(cache, `clock-${Bun.hash(readFileSync(source)).toString(16)}.so`);
  if (existsSync(library)) return library;
  const fresh = mkdtempSync(path.join(cache, 'clock-'));
  const made = Bun.spawnSync(['cc', '-shared', '-fPIC', '-O1', '-o', path.join(fresh, 'clock.so'), source]);
  if (!made.success) throw new Error(`clock.c did not compile:\n${made.stderr}`);
  renameSync(path.join(fresh, 'clock.so'), library);
  rmSync(fresh, { recursive: true, force: true });
  return library;
}
