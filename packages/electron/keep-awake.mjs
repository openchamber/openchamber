import { spawn as spawnProcess } from 'node:child_process';
import { get } from 'node:http';
import path from 'node:path';

const modes = new Set(['off', 'working', 'plugged', 'working-or-plugged', 'always']);
const IDLE_RELEASE_MS = 5_000;
const DISCONNECT_GRACE_MS = 30_000;
const WORK_STREAM_TIMEOUT_MS = 15_000;
const WORK_STREAM_HEARTBEAT = 3;

export function watchLocalWork(readUrl, readToken, report, getRequest = get) {
  let request;
  let retry;
  let deadline;
  let delay = 1000;
  let stopped = false;
  const disconnected = () => {
    clearTimeout(deadline);
    if (stopped) return;
    report(null);
    retry = setTimeout(connect, delay);
    delay = Math.min(DISCONNECT_GRACE_MS, delay * 2);
  };
  const connect = () => {
    const url = readUrl();
    if (!url) return disconnected();
    const token = readToken();
    const activeRequest = getRequest(new URL('/api/desktop/work', url), {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }, (response) => {
      if (response.statusCode !== 200 || response.headers['content-type'] !== 'application/octet-stream') {
        delay = DISCONNECT_GRACE_MS;
        response.destroy();
        return;
      }
      response.on('data', (bytes) => {
        if (stopped || activeRequest.destroyed) return;
        armDeadline();
        const value = bytes.findLast((byte) => byte !== WORK_STREAM_HEARTBEAT);
        if (value === undefined) return;
        if (value === 0 || value === 1) delay = 1000;
        report(value === 1 ? true : value === 0 ? false : null);
      });
    });
    const armDeadline = () => {
      clearTimeout(deadline);
      deadline = setTimeout(() => activeRequest.destroy(), WORK_STREAM_TIMEOUT_MS);
    };
    request = activeRequest;
    armDeadline();
    activeRequest.on('error', () => activeRequest.destroy());
    activeRequest.on('close', disconnected);
  };
  connect();
  return () => {
    stopped = true;
    clearTimeout(deadline);
    clearTimeout(retry);
    request?.destroy();
  };
}

export function createKeepAwake({ blocker, power, watch, save, platform = process.platform }) {
  const supportsPowerSource = platform === 'darwin' || platform === 'win32';
  const available = (value) => modes.has(value) && (supportsPowerSource || (value !== 'plugged' && value !== 'working-or-plugged'));
  let mode = 'off';
  let blockerId = null;
  let working = false;
  let unwatch;
  let grace;
  let release;
  let disposed = false;
  const active = () => blockerId !== null && blocker.isStarted(blockerId);
  const status = () => ({ supported: true, supportsPowerSource, mode, active: active() });
  const apply = () => {
    const plugged = (mode === 'plugged' || mode === 'working-or-plugged') && !power.isOnBatteryPower();
    const hold = mode === 'always' || plugged || working;
    if (hold === active()) return;
    if (hold) blockerId = blocker.start('prevent-app-suspension');
    else {
      blocker.stop(blockerId);
      blockerId = null;
    }
  };
  const stopHoldingWork = () => {
    clearTimeout(grace);
    clearTimeout(release);
    grace = undefined;
    release = undefined;
    working = false;
    apply();
  };
  const onWork = (value) => {
    if (value === null) {
      if (working && !release && !grace) grace = setTimeout(stopHoldingWork, DISCONNECT_GRACE_MS);
      return;
    }
    clearTimeout(grace);
    grace = undefined;
    if (!value) {
      if (working && !release) release = setTimeout(stopHoldingWork, IDLE_RELEASE_MS);
      return;
    }
    clearTimeout(release);
    release = undefined;
    working = true;
    apply();
  };
  const startWatching = () => {
    let current = true;
    const stop = watch((value) => { if (current) onWork(value); });
    return () => {
      current = false;
      stop();
    };
  };
  const select = (next) => {
    mode = next;
    if (mode === 'working' || mode === 'working-or-plugged') {
      unwatch ??= startWatching();
      apply();
    } else {
      unwatch?.();
      unwatch = undefined;
      stopHoldingWork();
    }
  };
  const resume = () => {
    if (unwatch) {
      unwatch();
      onWork(null);
      unwatch = startWatching();
    }
    apply();
  };
  return {
    start(settings) {
      if (disposed) return;
      power.on('on-ac', apply);
      power.on('on-battery', apply);
      power.on('resume', resume);
      select(available(settings.desktopKeepAwakeMode) ? settings.desktopKeepAwakeMode
        : settings.desktopKeepAwakeEnabled === true ? 'always' : 'off');
    },
    status,
    async set(next) {
      if (!available(next)) throw new Error('Invalid keep-awake mode');
      await save((settings) => {
        settings.desktopKeepAwakeMode = next;
        settings.desktopKeepAwakeEnabled = next === 'always';
      });
      if (!disposed) select(next);
      return status();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      power.off('on-ac', apply);
      power.off('on-battery', apply);
      power.off('resume', resume);
      select('off');
    },
  };
}

const windowsStayAwakeScript = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace OpenChamber -Name Power -MemberDefinition @'
[DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);
public static bool StayAwake() { return SetThreadExecutionState(0x80000001) != 0; }
'@
if (-not [OpenChamber.Power]::StayAwake()) { exit 1 }
[Console]::In.ReadToEnd() | Out-Null
`;

export function createWindowsStayAwake({ log, spawn = spawnProcess }) {
  const helpers = new Map();
  let nextId = 0;
  return {
    start() {
      const id = ++nextId;
      const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      let child;
      try {
        child = spawn(powershell, [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(windowsStayAwakeScript, 'utf16le').toString('base64'),
        ], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      } catch (error) {
        log.warn('[electron] keep-awake helper could not start, the computer can sleep:', error.message);
        return id;
      }
      const ended = (reason) => {
        if (helpers.get(id) !== child) return;
        helpers.delete(id);
        log.warn('[electron] keep-awake helper ended, the computer can sleep:', reason);
      };
      child.on('error', (error) => ended(error.message));
      child.on('exit', (code) => ended(`exit code ${code}`));
      child.stdin.on('error', () => {});
      helpers.set(id, child);
      return id;
    },
    stop(id) {
      const child = helpers.get(id);
      helpers.delete(id);
      child?.kill();
    },
    isStarted: (id) => helpers.has(id),
  };
}
