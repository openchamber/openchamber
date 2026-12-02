import { spawn } from 'node:child_process';
import fs from 'node:fs';

export const notificationLink = (payload) => (
  payload.sessionId ? `openchamber://session/${encodeURIComponent(payload.sessionId)}` : null
);

export const notifierLine = (payload) => `${JSON.stringify({
  title: payload.title?.trim() || 'OpenChamber',
  body: payload.body ?? '',
  url: notificationLink(payload),
  tag: payload.tag ?? payload.sessionId ?? null,
})}\n`;

export const createNativeNotifier = ({ binary, appId, platform = process.platform, log }) => {
  const available = Boolean(binary) && fs.existsSync(binary);
  let kept = null;

  const start = () => {
    const child = spawn(binary, platform === 'darwin' ? ['--post'] : [appId], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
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
    close: () => kept?.stdin.end(),
  };
};
