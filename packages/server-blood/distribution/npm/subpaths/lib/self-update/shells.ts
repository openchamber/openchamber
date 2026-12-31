import { readFile, readdir } from 'node:fs/promises';
import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/self-update/shells.js';
export type * from '../../../contracts/lib/self-update/shells.js';

type Process = { parent: number; terminal: boolean; exited: boolean };
const readProcess = binding<(stat: string) => Process>('selfUpdate.process');
const listed = binding<(shells: readonly { status: string }[]) => API.UpdateShellState>('selfUpdate.shells');

const failure = binding<typeof API.shellUpdateError>('selfUpdate.shellError');

export const shellUpdateError: typeof API.shellUpdateError = state => failure(state);

async function children(pid: number) {
  const tasks = `/proc/${pid}/task`;
  const threads = await readdir(tasks);
  const lists = await Promise.all(threads.map(thread => readFile(`${tasks}/${thread}/children`, 'utf8')));
  return lists.flatMap(list => list.trim().split(/\s+/).filter(Boolean).map(Number));
}

async function processOf(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Invalid process ID');
  return readProcess(await readFile(`/proc/${pid}/stat`, 'utf8'));
}

async function belongsToLaunch(server: number, launcher: number) {
  const visited = new Set<number>();
  for (let pid = server; pid !== launcher; pid = (await processOf(pid)).parent) {
    if (pid <= 1 || visited.has(pid)) return false;
    visited.add(pid);
  }
  return true;
}

async function daemonHasCommands(server: number) {
  for (const daemon of await children(server)) {
    if ((await readFile(`/proc/${daemon}/comm`, 'utf8')).trim() !== 'opencode-pty') continue;
    for (const command of await children(daemon)) {
      const { parent, terminal, exited } = await processOf(command);
      if (parent !== daemon) throw new Error('The shell process changed during the check');
      if (!terminal && !exited) return true;
    }
  }
  return false;
}

export const readUpdateShells: typeof API.readUpdateShells = async ({ state, skipStart, buildOpenCodeUrl, getOpenCodeAuthHeaders }) => {
  if (state.isExternalOpenCode || skipStart) return 'idle';
  const owner = state.openCodeProcess;
  if (!owner || !state.isOpenCodeReady || state.isRestartingOpenCode) return 'unknown';
  try {
    const { OpenCode } = await import('@opencode/client');
    const client = OpenCode.make({ baseUrl: String(buildOpenCodeUrl('/', '')).replace(/\/$/, ''), headers: getOpenCodeAuthHeaders() });
    const options = { signal: AbortSignal.timeout(3000) };
    const locations = await client.debug.location.list(options);
    if (!Array.isArray(locations)) return 'unknown';
    for (const { directory } of locations) {
      if (!isString(directory) || !directory) return 'unknown';
      const { data } = await client.shell.list({ location: { directory } }, options);
      const shells = listed(data);
      if (shells !== 'idle') return shells;
    }
    if (process.platform === 'linux') {
      const { pid } = await client.server.info(options);
      if (!owner.pid || !await belongsToLaunch(pid, owner.pid)) return 'unknown';
      if (await daemonHasCommands(pid)) return 'busy';
    }
    return owner === state.openCodeProcess && state.isOpenCodeReady && !state.isRestartingOpenCode ? 'idle' : 'unknown';
  } catch {
    return 'unknown';
  }
};
