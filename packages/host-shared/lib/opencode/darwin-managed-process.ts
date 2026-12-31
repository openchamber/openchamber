import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ManagedProcessRecovery } from './managed-process-registry.js';

const execute = promisify(execFile);
const probeOptions = { encoding: 'buffer', env: {}, timeout: 3_000, maxBuffer: 2 * 1024 * 1024 } as const;

const readWorkerOutput = (output: Buffer) => {
  let offset = 0;
  const readString = () => {
    const end = output.indexOf(0, offset);
    if (end < 0) throw new Error('Incomplete macOS process probe');
    const value = output.toString('utf8', offset, end);
    offset = end + 1;
    return value;
  };
  const executable = readString();
  const cwd = readString();
  const families = Number(readString());
  if (offset + 4 > output.length) throw new Error('Incomplete macOS process arguments');
  const argc = output.readInt32LE(offset);
  offset += 4;
  if (argc <= 0 || argc > output.length - offset) throw new Error('Invalid macOS process arguments');
  readString();
  while (output[offset] === 0) offset++;
  for (let i = 0; i < argc; i++) readString();
  while (output[offset] === 0) offset++;
  const env: Record<string, string> = Object.create(null);
  while (offset < output.length && output[offset] !== 0) {
    const variable = readString();
    const equals = variable.indexOf('=');
    if (equals > 0) {
      const name = variable.slice(0, equals);
      env[name] ??= variable.slice(equals + 1);
    }
  }
  return { executable, cwd, families, env };
};

const matchesExecutable = async (running: string, expected: string) => {
  if (running === expected) return true;
  const launcher = await fs.open(expected, 'r');
  try {
    const signature = Buffer.alloc(2);
    await launcher.read(signature);
    return signature.toString('ascii') === '#!' && (await fs.stat(running)).isFile();
  } finally {
    await launcher.close();
  }
};

const withRegistryLock = async <T>(helper: string, directory: string, run: () => Promise<T>) => {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const child = spawn(helper, ['lock', path.join(directory, '.lock')], { env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  child.stdin.on('error', () => {});
  try {
    await new Promise<void>((resolve, reject) => {
      const failed = () => reject(new Error('Could not lock macOS managed OpenCode registry'));
      child.once('error', failed);
      child.once('close', failed);
      child.stdout.once('data', () => resolve());
    });
    return await run();
  } finally {
    child.stdin.end();
    await closed;
  }
};

export const createDarwinManagedProcessRecovery = (helper: string, readProcess = execute): ManagedProcessRecovery => ({
  platform: 'darwin',
  async readIdentity(pid) {
    try {
      const { stdout } = await readProcess(helper, ['identity', String(pid)], probeOptions);
      const match = /^([LZ])([a-f0-9-]{36}:\d+:\d+)\n$/i.exec(stdout.toString('ascii'));
      return match?.[2] ? { id: match[2], exited: match[1] === 'Z' } : null;
    } catch {
      return null;
    }
  },
  async readWorker(pid, port, cwd, bindHost, binary) {
    let output;
    try {
      ({ stdout: output } = await readProcess(helper, ['worker', String(pid), String(port)], probeOptions));
    } catch {
      throw new Error('Could not inspect the surviving macOS OpenCode process');
    }
    const worker = readWorkerOutput(output);
    const [expectedDirectory, expectedExecutable] = await Promise.all([fs.realpath(cwd), fs.realpath(binary)]);
    if (worker.cwd !== expectedDirectory || !await matchesExecutable(worker.executable, expectedExecutable)) return null;
    const ipv4 = (worker.families & 1) && ['localhost', '127.0.0.1', '0.0.0.0'].includes(bindHost);
    const ipv6 = (worker.families & 2) && ['localhost', '::1', '[::1]', '::', '[::]'].includes(bindHost);
    if (!ipv4 && !ipv6) throw new Error('Could not verify the surviving macOS OpenCode listener');
    if (!worker.env.OPENCODE_PASSWORD || !worker.env.OPENCHAMBER_MANAGED_USER_ENV_KEYS) {
      throw new Error('Could not read the surviving macOS OpenCode launch environment');
    }
    return { env: worker.env, origin: `http://${ipv4 ? '127.0.0.1' : '[::1]'}:${port}` };
  },
  withLock: (directory, run) => withRegistryLock(helper, directory, run),
});
