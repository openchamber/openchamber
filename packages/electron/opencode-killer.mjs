import { spawn } from 'node:child_process';
import path from 'node:path';

const OPENCODE_SHUTDOWN_GRACE_MS = 100;

export const launchDetachedOpenCodeKiller = (processInfo) => {
  if (!processInfo?.managed) return;
  const pid = Number(processInfo.pid);
  const port = Number(processInfo.port);
  const hasPid = Number.isFinite(pid) && pid > 0;
  const hasPort = Number.isFinite(port) && port > 0;
  if (!hasPid && !hasPort) return;
  const normalizedPid = hasPid ? String(Math.trunc(pid)) : '0';
  const normalizedPort = Number.isFinite(port) && port > 0 ? String(Math.trunc(port)) : '0';

  if (process.platform === 'win32') {
    const startedBefore = Number(processInfo.startedBefore);
    if (!hasPid || !Number.isFinite(startedBefore)) return;
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
function Get-ProcessTree($process) {
  $process
  # Windows keeps an exited parent's ID as its children's ParentProcessId, so a child created before this process is another process's.
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($process.ProcessId)" | Where-Object { $_.CreationDate -ge $process.CreationDate } | ForEach-Object { Get-ProcessTree $_ }
}
$target = Get-CimInstance Win32_Process -Filter "ProcessId=${normalizedPid}"
# A process created after OpenCode started has an ID Windows reused.
if ($target.CreationDate -and $target.CreationDate.ToUniversalTime() -le [DateTimeOffset]::FromUnixTimeMilliseconds(${startedBefore + 1000}).UtcDateTime) {
  $tree = @(Get-ProcessTree $target)
  [array]::Reverse($tree)
  foreach ($process in $tree) {
    if ((Get-CimInstance Win32_Process -Filter "ProcessId=$($process.ProcessId)").CreationDate -eq $process.CreationDate) {
      Stop-Process -Id $process.ProcessId -Force
    }
  }
}
`;
    const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const args = [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encodedScript,
    ];
    const child = spawn(process.execPath, ['-e', `require('node:child_process').spawnSync(${JSON.stringify(powershell)}, ${JSON.stringify(args)}, { stdio: 'ignore', windowsHide: true })`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    child.unref();
    return;
  }

  if (hasPid) {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
    }
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
    }
  }

  const script = [
    'pid="$1"',
    'port="$2"',
    'grace="$3"',
    'if [ "$pid" -gt 0 ] 2>/dev/null; then kill -TERM "$pid" 2>/dev/null; kill -TERM "-$pid" 2>/dev/null; fi',
    'sleep "$grace"',
    'if [ "$pid" -gt 0 ] 2>/dev/null; then kill -KILL "-$pid" 2>/dev/null; kill -KILL "$pid" 2>/dev/null; fi',
    'if [ "$port" -gt 0 ] 2>/dev/null && command -v lsof >/dev/null 2>&1; then for target in $(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null; lsof -ti ":$port" 2>/dev/null); do [ "$target" = "$$" ] || kill -KILL "$target" 2>/dev/null; done; fi',
  ].join('; ');
  const child = spawn('/bin/sh', ['-c', script, 'openchamber-opencode-killer', normalizedPid, normalizedPort, String(OPENCODE_SHUTDOWN_GRACE_MS / 1000)], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
};
