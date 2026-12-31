import { createRequire } from 'node:module';
import { isRecord } from '../shared/object-guards.js';
import { bunVersionRunsBunPty } from './bun-pty-support.js';
import type { TerminalPty, TerminalPtyModule, TerminalPtyProvider } from './runtime.js';

type TerminalBackend = TerminalPtyProvider['backend'];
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

async function importTerminalPty(name: TerminalBackend): Promise<TerminalPtyModule> {
  if (name === 'bun-pty') return import('bun-pty');
  if (process.platform !== 'win32') return import('node-pty');
  const loader = import.meta.url.endsWith('.ts')
    ? '../../../../host-shared/lib/terminal/conpty/loader.cjs'
    : './conpty/loader.cjs';
  return createRequire(import.meta.url)(loader).loadWindowsPty();
}

export async function loadTerminalPtyProvider(
  bunVersion: string | null | undefined = globalThis.Bun?.version,
  importPty: (name: TerminalBackend) => Promise<TerminalPtyModule> = importTerminalPty,
): Promise<TerminalPtyProvider> {
  if (bunVersionRunsBunPty(bunVersion)) {
    try { const pty = await importPty('bun-pty'); return { spawn: pty.spawn, backend: 'bun-pty' }; } catch { void 0; }
  }
  const pty = await importPty('node-pty');
  return { spawn: pty.spawn, backend: 'node-pty' };
}
