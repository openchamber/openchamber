import { spawn } from 'node:child_process';
import fs from 'node:fs';

export const notificationLink = (payload) => {
  if (payload.sessionId) return `openchamber://session/${encodeURIComponent(payload.sessionId)}`;
  return payload.clickId ? `openchamber://notification/${encodeURIComponent(payload.clickId)}` : null;
};

export const notifierLine = (payload) => `${JSON.stringify({
  title: payload.title?.trim() || 'OpenChamber',
  body: payload.body ?? '',
  url: payload.url ?? notificationLink(payload),
  tag: payload.tag ?? payload.sessionId ?? null,
  id: payload.id ?? null,
  thread: payload.sessionId ?? payload.tag ?? null,
})}\n`;

export const createNativeNotifier = ({ binary, appId, platform = process.platform, log, spawnProcess = spawn, exists = fs.existsSync }) => {
  const available = Boolean(binary) && exists(binary);
  let kept = null;

  const start = (args = platform === 'darwin' ? ['--post'] : [appId]) => {
    const child = spawnProcess(binary, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    const forget = () => {
      if (kept === child) kept = null;
    };
    child.on('error', (error) => {
      forget();
      log.warn('[service] the notifier could not start:', error?.message || error);
    });
    child.stdin.on('error', forget);
    child.stderr.on('data', (chunk) => log.warn(`[notifier] ${String(chunk).trim()}`));
    child.once('close', forget);
    return child;
  };

  return {
    available,
    show: (payload) => {
      if (!available || payload.toastOnly) return false;
      const line = notifierLine(payload);
      if (platform === 'win32' || platform === 'darwin') {
        start().stdin.end(line);
        return true;
      }
      kept ??= start();
      return kept.stdin.write(line);
    },
    removeSessions: (sessionIds) => {
      if (!available || platform !== 'darwin' || sessionIds.length === 0) return false;
      start(['--remove']).stdin.end(`${sessionIds.join('\n')}\n`);
      return true;
    },
    close: () => kept?.stdin.end(),
  };
};
