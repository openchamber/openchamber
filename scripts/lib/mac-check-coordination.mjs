import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function macCheckDirectory() {
  // TMPDIR can be specific to a stand or a worktree. Ask Darwin for the
  // per-user directory shared by independent invocations on this machine.
  const base = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim();
  if (!path.isAbsolute(base)) throw new Error('Missing macOS user temporary directory');
  return path.join(base, 'oc-checks');
}

function ensurePrivate(directory) {
  fs.mkdirSync(directory, { mode: 0o700, recursive: true });
  const info = fs.lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('The check directory must be private and owned by this user');
  }
}

// Darwin lockf on an existing descriptor uses BSD flock. The lock belongs
// to the open file description, including any copies inherited by a worker.
// Never replace a contended lock file or infer ownership from a saved PID.
export function tryMacLock(directory, name) {
  ensurePrivate(directory);
  const { O_CREAT, O_RDWR, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const fd = fs.openSync(path.join(directory, name), O_RDWR | O_CREAT | O_NOFOLLOW | O_NONBLOCK, 0o600);
  let held = false;
  try {
    const file = fs.fstatSync(fd);
    if (file.nlink === 0) return null; // A stand closed between readdir and fstat.
    if (!file.isFile() || file.nlink !== 1 || file.uid !== process.getuid() || (file.mode & 0o077)) {
      throw new Error('Unsafe local check lock');
    }
    const result = spawnSync('/usr/bin/lockf', ['-s', '-t', '0', '3'], { stdio: ['ignore', 'ignore', 'inherit', fd] });
    if (result.status === 75) return null;
    if (result.status !== 0) throw result.error ?? new Error('Could not acquire the local check lock');
    held = true;
    return { fd, release() { if (held) { held = false; fs.closeSync(fd); } } };
  } finally {
    if (!held) fs.closeSync(fd);
  }
}

const kinds = new Set(['verify', 'react-lab', 'profile']);

// Each stand holds an independent lock. Existing stand slots still decide
// how many can run together. Nested stand launches can enter the same way.
export async function acquireMacHeavyJob(kind, log = console.error, { directory } = {}) {
  if (process.platform !== 'darwin' || process.env.CI || process.env.GITHUB_ACTIONS) return () => {};
  if (!kinds.has(kind)) throw new Error(`Unknown check kind: ${kind}`);
  directory ??= macCheckDirectory();
  let waiting = false;
  for (;;) {
    const gate = tryMacLock(directory, 'gate');
    if (gate) {
      try {
        const name = `${kind}-${randomUUID()}`;
        const lease = tryMacLock(directory, name);
        if (!lease) throw new Error('Could not register the local check');
        if (waiting) log(`[${kind}] Starting now that the fast check has finished.`);
        let released = false;
        return () => {
          if (released) return;
          released = true;
          try { fs.rmSync(path.join(directory, name), { force: true }); } finally { lease.release(); }
        };
      } finally {
        gate.release();
      }
    }
    if (!waiting) log(`[${kind}] Waiting for the local fast check to finish.`);
    waiting = true;
    await delay(300);
  }
}

function activeLease(directory) {
  let active;
  for (const name of fs.readdirSync(directory)) {
    const kind = /^(verify|react-lab|profile)-[a-f0-9-]{36}$/.exec(name)?.[1];
    if (!kind) continue;
    const probe = tryMacLock(directory, name);
    if (!probe) {
      if (kind === 'profile') return kind;
      active = kind;
      continue;
    }
    // A crashed process left a name behind, but the kernel released its lock.
    probe.release();
    fs.rmSync(path.join(directory, name), { force: true });
  }
  return active;
}

// Inspect only the executable and its entry point. A lint target, a shell
// command's text, or a test name mentioning a profiler is not a running job.
export function macJob(command, state = 'R') {
  if (/\/Google Chrome\.app\/Contents\/MacOS\/Google Chrome --remote-debugging-port=\d+ --user-data-dir=/.test(command)
    && command.includes('MacAppCodeSignClone')) return 'automated Chrome';
  const [binary, ...args] = command.trim().split(/\s+/);
  const executable = path.basename(binary);
  if (['xcodebuild', 'rustc', 'electron-builder'].includes(executable)) return 'build or tests';
  const tool = ['vite', 'vitest', 'tsc', 'tsgo'].includes(executable);
  if (!tool && !['bun', 'node', 'nodejs'].includes(executable)) return;
  while (args.length) {
    if (['--import', '--require', '-r', '--cwd', '--conditions'].includes(args[0])) args.splice(0, 2);
    else if (/^--(?:max-old-space-size|import|require|conditions|cwd)=/.test(args[0])) args.shift();
    else break;
  }
  if (executable === 'bun' && args[0] === 'run') {
    args.shift();
    if (args[0] === '--cwd') args.splice(0, 2);
  }
  const [entry = '', ...rest] = tool ? [executable, ...args] : args;
  if (/^profile:/.test(entry) || /(?:^|\/)scripts\/profile-[^/]+\.mjs$/.test(entry)
    || /(?:^|\/)scripts\/perf\/(?:nsh\/run|isolated-server)\.mjs$/.test(entry)) return 'profiling';
  if (entry === 'verify' || /(?:^|\/)scripts\/verify\/run\.mjs$/.test(entry)) return 'verify';
  if (/(?:^|\/)tools\/react-lab\/app\/index\.mjs$/.test(entry)
    || (/(?:^|\/)tools\/react-lab\/lab\.mjs$/.test(entry) && ['app', 'start'].includes(rest[0]))) return 'React Lab';
  if (entry === 'check:changed' || /(?:^|\/)scripts\/check-changed\.mjs$/.test(entry)) {
    if (!rest.includes('--fast')) return 'full check';
    return;
  }
  // A sleeping watcher can live for days. Builds, running suites, dedicated
  // OpenChamber stands and captures remain blockers between their CPU bursts.
  const watcher = /^dev(?:$|:)/.test(entry) || rest.includes('--watch') || rest.includes('-w')
    || (/(?:^|\/)vite(?:\.js)?$/.test(entry) && rest[0] !== 'build')
    || (/(?:^|\/)vitest(?:\.m?js)?$/.test(entry) && !rest.includes('run') && !rest.includes('--run'));
  if (watcher && !state.startsWith('R')) return;
  if (/^(?:build|dev|electron:dev|vscode:dev|type-check|test|check|dead-code)(?:$|:)/.test(entry)
    || /(?:^|\/)(?:vite|vitest|tsc|tsgo|electron-builder)(?:\.m?js)?$/.test(entry)
    || /(?:^|\/)scripts\/(?:dev-web-hmr|dev-vscode|electron-dev|check-workspace|check-server-types|build-[^/]+)\.mjs$/.test(entry)) {
    return 'build or tests';
  }
}

export function competingJob(rows, caller = process.pid) {
  const processes = new Map();
  for (const line of rows.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
    if (!match || match[3].startsWith('Z')) continue;
    processes.set(+match[1], { parent: +match[2], state: match[3], command: match[4] });
  }
  // A test or build spawning this command cannot finish until we return.
  while (processes.has(caller)) {
    const parent = processes.get(caller).parent;
    processes.delete(caller);
    caller = parent;
  }
  let found;
  for (const [pid, { command, state }] of processes) {
    const job = macJob(command, state);
    if (job === 'profiling') return `${job} (PID ${pid})`;
    if (job) found ??= `${job} (PID ${pid})`;
  }
  return found;
}

// `firm` reasons hold a check for as long as they last. The rest only delay it.
function blocker(directory) {
  const lease = activeLease(directory);
  if (lease === 'profile') return { reason: lease, firm: true };
  const pressure = execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }).trim();
  const job = competingJob(execFileSync('/bin/ps', ['-axww', '-o', 'pid=,ppid=,stat=,command='],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  if (job?.startsWith('profiling')) return { reason: job, firm: true };
  if (pressure === '4') return { reason: 'critical memory pressure to pass', firm: true };
  return { reason: lease ?? (pressure === '1' ? job : 'normal memory pressure'), firm: false };
}

// Sessions keep builds, tests and stands running back to back, and swap keeps
// the pressure level up for hours. Waiting for a quiet moment could then last
// until the caller's own time limit, so it ends after `patience`.
export async function acquireMacFastJob(log = console.error, { signal, directory = macCheckDirectory(), patience = 45_000 } = {}) {
  const deadline = Date.now() + patience;
  let waiting;
  let interval = 300;
  for (;;) {
    signal?.throwIfAborted();
    const gate = tryMacLock(directory, 'gate');
    let reason = 'another fast check';
    if (gate) {
      try {
        const found = blocker(directory);
        reason = found.reason;
        const yielding = !!reason && !found.firm && Date.now() >= deadline;
        if (yielding) log(`[fast] Not waiting for ${reason} any longer. Starting at low priority.`);
        else if (!reason && waiting) log('[fast] Starting the queued check.');
        if (!reason || yielding) return Object.assign(gate, { yielding });
      } catch (error) {
        gate.release();
        throw error;
      }
      gate.release();
    }
    if (reason !== waiting) log(`[fast] Waiting for ${reason}.`);
    waiting = reason;
    await delay(interval, undefined, { signal });
    interval = Math.min(interval * 2, 4000);
  }
}
