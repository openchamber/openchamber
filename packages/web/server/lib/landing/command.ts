import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { readWorkflowProcessStart } from '../workflows/process-owner.js';

const KEEP_LOGS_MS = 14 * 24 * 60 * 60_000;
const TAIL_LINES = 60;
const TAIL_CHARS = 4000;
const TAIL_BYTES = 64 * 1024;
const STOP_MS = 8000;
const LEFTOVER_MS = 1000;
const missing = z.object({ code: z.literal('ESRCH') });

export type Child = { pid: number; start: string | null };
export interface CommandResult { ok: boolean; why: string; tail: string }
interface Command {
  command: string; args?: string[]; directory: string; log: string; minutes: number;
  env: NodeJS.ProcessEnv; signal: AbortSignal; killLeftovers: boolean;
  started: (child: Child) => void;
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

function groupAlive(pid: number) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return !missing.safeParse(error).success;
  }
}

async function killGroup(pid: number, grace: number) {
  const send = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch (error) {
      if (!missing.safeParse(error).success) console.warn('[landing] Could not stop a command:', error);
    }
  };
  send('SIGTERM');
  for (let waited = 0; waited < grace; waited += 100) {
    if (!groupAlive(pid)) return;
    await pause(100);
  }
  send('SIGKILL');
}

export async function stopOrphan({ pid, start }: Child) {
  if (start && await readWorkflowProcessStart(pid) === start) await killGroup(pid, STOP_MS);
}

async function readTail(file: string) {
  const handle = await fsp.open(file, 'r').catch(() => null);
  if (!handle) return '';
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, TAIL_BYTES);
    const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    const text = stripVTControlCharacters(buffer.toString('utf8')).replace(/\r\n?/g, '\n').trimEnd();
    return text.split('\n').slice(-TAIL_LINES).join('\n').slice(-TAIL_CHARS);
  } finally {
    await handle.close();
  }
}

export async function runCommand({ command, args = [], directory, log, minutes, env, signal, killLeftovers, started }: Command): Promise<CommandResult> {
  await fsp.mkdir(path.dirname(log), { recursive: true });
  const output = await fsp.open(log, 'w', 0o600);
  let why = '';
  try {
    await output.write(`$ ${command}${args.map((arg) => ` ${JSON.stringify(arg)}`).join('')}\n# in ${directory}\n\n`);
    const child = spawn('sh', ['-c', args.length ? `${command} "$@"` : command, 'sh', ...args], {
      cwd: directory, env, detached: true, stdio: ['ignore', output.fd, output.fd],
    });
    const ended = new Promise<string>((resolve) => {
      child.once('error', (error) => resolve(`could not start: ${error.message}`));
      child.once('exit', (code, killed) => resolve(code === 0 ? '' : killed ? `was stopped by ${killed}` : `ended with exit code ${code}`));
    });
    const { pid } = child;
    if (pid) {
      started({ pid, start: null });
      void readWorkflowProcessStart(pid).then((start) => { if (child.exitCode === null) started({ pid, start }); });
      let stopping: Promise<void> | undefined;
      const stop = (reason: string) => {
        why ||= reason;
        stopping ??= killGroup(pid, STOP_MS);
      };
      const timer = setTimeout(() => stop(`did not finish in ${minutes} minutes`), minutes * 60_000);
      const abort = () => stop('was stopped');
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      const result = await ended;
      why ||= result;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      await stopping;
      if (killLeftovers && groupAlive(pid)) await killGroup(pid, LEFTOVER_MS);
    } else why = await ended;
  } finally {
    await output.close();
  }
  return { ok: !why, why, tail: await readTail(log) };
}

export async function pruneLogs(directory: string, now: number) {
  for (const name of await fsp.readdir(directory).catch(() => [])) {
    const file = path.join(directory, name);
    const stat = await fsp.stat(file).catch(() => null);
    if (stat?.isFile() && now - stat.mtimeMs > KEEP_LOGS_MS) await fsp.rm(file, { force: true });
  }
}
