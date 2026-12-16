import { spawn } from 'node:child_process';
import os from 'node:os';
import readline from 'node:readline';
import { PROCESS_TITLES, processTitleArgs, titledExecutable } from '../process-title.js';

const PROBE_THREADS = '256';

const STOP_WITH_PARENT = `
const end = () => process.kill(process.pid, 'SIGKILL');
const fromParent = require('readline').createInterface({ input: process.stdin }).on('close', end);
process.stdout.on('error', end);
`;

const PROBE_PROGRAM = `
const fs = require('fs');
fromParent.on('line', (line) => {
  const { id, path } = JSON.parse(line);
  const answer = (error) => process.stdout.write(JSON.stringify({ id, code: error ? error.code || 'UNKNOWN' : null }) + '\\n');
  const touch = process.platform === 'win32'
    ? fs.promises.open(path, 'r').then((handle) => handle.close())
    : fs.promises.opendir(path, { bufferSize: 1 }).then(async (directory) => {
      try { await directory.read(); } finally { await directory.close(); }
    });
  touch.then(() => answer(null), (error) => (error.code === 'ENOTDIR' ? fs.stat(path, answer) : answer(error)));
});
`;

export const startFilesProcess = (program: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = {}) => {
  const child = spawn(titledExecutable(PROCESS_TITLES.files), [...processTitleArgs(PROCESS_TITLES.files), '-e', STOP_WITH_PARENT + program, ...args], {
    cwd,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '', BUN_OPTIONS: '', ...env },
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  child.unref();
  child.stdin?.on('error', () => {});
  return child;
};

interface ProbeAnswer {
  id: number;
  code: string | null;
}

const isProbeAnswer = (value: unknown): value is ProbeAnswer => (
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'number'
  && 'code' in value && (value.code === null || typeof value.code === 'string')
);

export interface ProbeProcess {
  touch: (path: string) => Promise<string | null | undefined>;
  stop: () => void;
}

export type StartProbeProcess = (onExit: (failed: boolean) => void) => ProbeProcess;

export const startProbeProcess: StartProbeProcess = (onExit) => {
  const pending = new Map<number, (code: string | null | undefined) => void>();
  let nextId = 1;
  let stopped = false;
  const child = startFilesProcess(PROBE_PROGRAM, [], os.tmpdir(), { UV_THREADPOOL_SIZE: PROBE_THREADS });
  const killWithParent = () => { child.kill('SIGKILL'); };
  process.once('exit', killWithParent);

  const finish = (failed: boolean) => {
    if (stopped) return;
    stopped = true;
    process.off('exit', killWithParent);
    for (const resolve of pending.values()) resolve(undefined);
    pending.clear();
    onExit(failed);
  };
  child.on('error', () => finish(true));
  child.on('exit', () => finish(true));
  if (child.stdout) readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const answer: unknown = JSON.parse(line);
    if (!isProbeAnswer(answer)) return;
    pending.get(answer.id)?.(answer.code);
    pending.delete(answer.id);
  });

  return {
    touch: (path) => new Promise((resolve) => {
      if (stopped) {
        resolve(undefined);
        return;
      }
      const id = nextId;
      nextId += 1;
      pending.set(id, resolve);
      child.stdin?.write(`${JSON.stringify({ id, path })}\n`);
    }),
    stop: () => {
      child.kill('SIGKILL');
      finish(false);
    },
  };
};
