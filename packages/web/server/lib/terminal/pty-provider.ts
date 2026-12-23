import { createRequire } from 'node:module';
import path from 'node:path';
import { createLinuxMuslCheck } from '../opencode/bundled-opencode-server.js';
import { isRecord } from '../shared/object-guards.js';
import { bunVersionRunsBunPty } from './bun-pty-support.js';
import type { TerminalPty, TerminalPtyModule, TerminalPtyProvider } from './runtime.js';

type TerminalBackend = TerminalPtyProvider['backend'];
type LoadBinding = (file: string) => void;
const isCleanupMethod = (value: unknown): value is () => void => typeof value === 'function';

export const windowsPty = (pty: TerminalPty): TerminalPty => {
  if (!('_agent' in pty) || !isRecord(pty._agent)) return pty;
  const agent = pty._agent;
  const input = agent.inSocket;
  const worker = agent._conoutSocketWorker;
  if (!isRecord(input) || !isCleanupMethod(input.destroy) ||
      !isRecord(worker) || !isCleanupMethod(worker.dispose) || !isCleanupMethod(agent.kill)) return pty;
  const destroy = input.destroy.bind(input);
  const dispose = worker.dispose.bind(worker);
  const kill = agent.kill.bind(agent);
  let closed = false;
  const release = () => {
    if (closed) return;
    closed = true;
    destroy();
    dispose();
  };
  pty.onExit(release);
  return {
    get pid() { return pty.pid; },
    onData: pty.onData.bind(pty),
    onExit: pty.onExit.bind(pty),
    write(data) { if (!closed) pty.write(data); },
    resize(cols, rows) { if (!closed) pty.resize(cols, rows); },
    kill() {
      if (closed) return;
      if ('_deferreds' in pty && Array.isArray(pty._deferreds)) pty._deferreds.length = 0;
      if (agent.exitCode !== undefined) return;
      try { kill(); } finally { release(); }
    },
  };
};

const isLinuxMusl = createLinuxMuslCheck();
const require = createRequire(import.meta.url);

function requireLocalPtyBuild(loadBinding: LoadBinding) {
  const root = path.dirname(require.resolve('node-pty/package.json'));
  for (const mode of ['Release', 'Debug']) {
    try {
      loadBinding(path.join(root, 'build', mode, 'pty.node'));
      return;
    } catch { continue; }
  }
  throw new Error('Terminals on musl Linux need a local build of node-pty. Rebuild node-pty from source on the server and restart OpenChamber.');
}

async function importTerminalPty(name: TerminalBackend): Promise<TerminalPtyModule> {
  if (name === 'bun-pty') return import('bun-pty');
  if (process.platform === 'win32') return require('./conpty/loader.cjs').loadWindowsPty();
  return import('node-pty');
}

export async function loadTerminalPtyProvider(
  bunVersion: string | null | undefined = globalThis.Bun?.version,
  importPty: (name: TerminalBackend) => Promise<TerminalPtyModule> = importTerminalPty,
  isMusl = isLinuxMusl,
  loadBinding: LoadBinding = require,
): Promise<TerminalPtyProvider> {
  if (bunVersionRunsBunPty(bunVersion)) {
    try { const pty = await importPty('bun-pty'); return { spawn: pty.spawn, backend: 'bun-pty' }; } catch { void 0; }
  }
  if (isMusl()) requireLocalPtyBuild(loadBinding);
  const pty = await importPty('node-pty');
  return { spawn: pty.spawn, backend: 'node-pty' };
}
