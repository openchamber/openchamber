import { readFile, readdir } from 'node:fs/promises';
import type { OpenCodeLifecycleState } from '../opencode/lifecycle.js';
import type { SessionActivityOptions } from '../opencode/session-activity.js';
import { isString } from '../shared/object-guards.js';

export type UpdateShellSource = Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
  state: Pick<OpenCodeLifecycleState, 'openCodeProcess' | 'isOpenCodeReady' | 'isRestartingOpenCode' | 'isExternalOpenCode'>;
  skipStart: boolean;
};

export type UpdateShellState = 'idle' | 'busy' | 'unknown';

export function shellUpdateError(state: UpdateShellState) {
  if (state === 'idle') return null;
  return state === 'busy'
    ? { code: 'UPDATE_SHELL_BUSY', error: 'A shell command is running. Let it finish or stop it, then retry the update.' }
    : { code: 'UPDATE_SHELL_UNKNOWN', error: 'Could not check for running shell commands. Check the OpenCode connection and retry the update.' };
}

async function linuxChildren(pid: number) {
  const tasks = `/proc/${pid}/task`;
  const threads = await readdir(tasks);
  const lists = await Promise.all(threads.map(thread => readFile(`${tasks}/${thread}/children`, 'utf8')));
  return lists.flatMap(list => list.trim().split(/\s+/).filter(Boolean).map(Number));
}

async function linuxProcess(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Invalid process ID');
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
  const [status, parent, , , tty] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  if (!status || !tty || !parent) throw new Error('Incomplete process state');
  return { parent: Number(parent), terminal: tty !== '0', exited: status === 'Z' || status === 'X' };
}

async function belongsToLaunch(server: number, launcher: number) {
  const visited = new Set<number>();
  let pid = server;
  while (pid !== launcher) {
    if (pid <= 1 || visited.has(pid)) return false;
    visited.add(pid);
    pid = (await linuxProcess(pid)).parent;
  }
  return true;
}

async function daemonHasCommands(pid: number) {
  for (const child of await linuxChildren(pid)) {
    if ((await readFile(`/proc/${child}/comm`, 'utf8')).trim() !== 'opencode-pty') continue;
    for (const command of await linuxChildren(child)) {
      const { parent, terminal, exited } = await linuxProcess(command);
      if (parent !== child) throw new Error('The shell process changed during the check');
      if (!terminal && !exited) return true;
    }
  }
  return false;
}

export async function readUpdateShells({ state, skipStart, buildOpenCodeUrl, getOpenCodeAuthHeaders }: UpdateShellSource): Promise<UpdateShellState> {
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
      if (!Array.isArray(data)) return 'unknown';
      if (data.some(shell => shell.status === 'running')) return 'busy';
      if (data.length > 0) return 'unknown';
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
}
