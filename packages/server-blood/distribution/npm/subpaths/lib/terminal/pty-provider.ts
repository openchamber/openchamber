import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createLinuxMuslCheck } from '../opencode/bundled-opencode-server.js';
import { isRecord } from '../shared/object-guards.js';
import { bunVersionRunsBunPty } from './bun-pty-support.js';
import type { TerminalPty, TerminalPtyModule, TerminalPtyProvider } from './runtime.js';

const require = createRequire(import.meta.url);
const linuxMusl = createLinuxMuslCheck();
type Backend = TerminalPtyProvider['backend'];

async function load(backend: Backend): Promise<TerminalPtyModule> {
  if (backend === 'node-pty' && process.platform === 'win32') {
    return require('./conpty/loader.cjs').loadWindowsPty();
  }
  return import(backend);
}

function localBinding(open: (path: string) => void) {
  const root = dirname(require.resolve('node-pty/package.json'));
  for (const mode of ['Release', 'Debug']) {
    try {
      open(join(root, 'build', mode, 'pty.node'));
      return;
    } catch { continue; }
  }
  throw new Error('Terminals on musl Linux need a local build of node-pty. Rebuild node-pty from source on the server and restart OpenChamber.');
}

export async function loadTerminalPtyProvider(
  version: string | null | undefined = globalThis.Bun?.version,
  importer = load,
  isMusl = linuxMusl,
  open: (path: string) => void = require,
): Promise<TerminalPtyProvider> {
  async function nodePty(): Promise<TerminalPtyProvider> {
    if (isMusl()) localBinding(open);
    return { spawn: (await importer('node-pty')).spawn, backend: 'node-pty' };
  }
  if (!bunVersionRunsBunPty(version)) return nodePty();
  try {
    return { spawn: (await importer('bun-pty')).spawn, backend: 'bun-pty' };
  } catch { return nodePty(); }
}

export function windowsPty(pty: TerminalPty): TerminalPty {
  if (!('_agent' in pty) || !isRecord(pty._agent)) return pty;
  const agent = pty._agent;
  const socket = agent.inSocket;
  const worker = agent._conoutSocketWorker;
  if (!isRecord(socket) || !isRecord(worker) || typeof socket.destroy !== 'function'
    || typeof worker.dispose !== 'function' || typeof agent.kill !== 'function') return pty;

  const destroy = socket.destroy.bind(socket);
  const dispose = worker.dispose.bind(worker);
  const terminate = agent.kill.bind(agent);
  let closed = false;
  function release() {
    if (closed) return;
    closed = true;
    destroy();
    dispose();
  }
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
      try { terminate(); } finally { release(); }
    },
  };
}
