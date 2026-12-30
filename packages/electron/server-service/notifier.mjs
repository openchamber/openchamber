import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { GUEST_EXTENSION_ID } from '../notification-host-routing.mjs';

const guestExtensionIdSchema = z.string().trim().regex(GUEST_EXTENSION_ID);

const notificationLink = (payload) => {
  if (payload.sessionId) {
    const message = typeof payload.messageId === 'string' && payload.messageId ? `&message=${encodeURIComponent(payload.messageId)}` : '';
    return `openchamber://session/${encodeURIComponent(payload.sessionId)}?host=local${message}`;
  }
  if (payload.clickId) return `openchamber://notification/${encodeURIComponent(payload.clickId)}`;
  if (payload.workflowRunId && payload.directory) {
    return `openchamber://workflow-run/${encodeURIComponent(payload.workflowRunId)}?dir=${encodeURIComponent(payload.directory)}&host=local`;
  }
  const guestId = guestExtensionIdSchema.safeParse(payload.guestId);
  return guestId.success
    ? `openchamber://extension/${encodeURIComponent(guestId.data)}?host=local`
    : null;
};

export const notifierLine = (payload) => `${JSON.stringify({
  title: payload.title?.trim() || 'OpenChamber',
  body: payload.body ?? '',
  url: payload.url ?? notificationLink(payload),
  tag: payload.tag ?? payload.sessionId ?? null,
  id: payload.id ?? null,
  thread: payload.sessionId ?? payload.tag ?? null,
  sound: payload.sound ?? null,
  silent: payload.silent === true,
})}\n`;

const HELPER_TURN_LIMIT_MS = 10_000;
const MAX_UNREAD_BYTES = 256 * 1024;

export const createNativeNotifier = ({ binary, appId, platform = process.platform, log, spawnProcess = spawn, exists = fs.existsSync, onClick = null }) => {
  const available = Boolean(binary) && exists(binary);
  const reportsClicks = platform === 'linux' && onClick !== null;
  let warnedMissing = false;
  let kept = null;
  let turns = Promise.resolve();
  const runInTurn = (args, input) => {
    turns = turns.then(() => new Promise((resolve) => {
      const child = start(args);
      const giveUp = setTimeout(resolve, HELPER_TURN_LIMIT_MS);
      giveUp.unref?.();
      const done = () => {
        clearTimeout(giveUp);
        resolve();
      };
      child.once('close', done);
      child.once('error', done);
      child.stdin.end(input);
    })).catch((error) => {
      // spawn throws when the machine is out of file handles; the next notification still gets its turn.
      log.warn('[service] the notifier could not start:', error?.message || error);
    });
  };

  const start = (args = platform === 'darwin' ? ['--post'] : [appId, ...(reportsClicks ? ['--report-clicks'] : [])]) => {
    const child = spawnProcess(binary, args, { stdio: ['pipe', reportsClicks ? 'pipe' : 'ignore', 'pipe'], windowsHide: true });
    if (reportsClicks && child.stdout) createInterface({ input: child.stdout }).on('line', onClick);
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
      if (payload.toastOnly) return false;
      if (!available) {
        if (platform === 'linux' && !warnedMissing) {
          warnedMissing = true;
          log.warn('[notifier] system notifications are off: the notification helper is missing. In a development checkout build it with `bun run --cwd packages/electron build:notifier`');
        }
        return false;
      }
      const line = notifierLine(reportsClicks ? { ...payload, tag: payload.id } : payload);
      if (platform === 'darwin') {
        runInTurn(['--post'], line);
        return true;
      }
      if (platform === 'win32') {
        start().stdin.end(line);
        return true;
      }
      kept ??= start();
      if (kept.stdin.writableLength > MAX_UNREAD_BYTES) {
        log.warn('[notifier] dropped a notification: the helper is not reading');
        return false;
      }
      return kept.stdin.write(line);
    },
    removeSessions: (sessionIds) => {
      if (!available || platform !== 'darwin' || sessionIds.length === 0) return false;
      runInTurn(['--remove'], `${sessionIds.join('\n')}\n`);
      return true;
    },
    authorize: () => {
      if (!available || platform !== 'darwin') return Promise.resolve(null);
      return new Promise((resolve) => {
        const child = spawnProcess(binary, ['--authorize'], { stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stdout.on('data', (chunk) => { output += String(chunk); });
        child.stderr.on('data', (chunk) => log.warn(`[notifier] ${String(chunk).trim()}`));
        child.once('error', (error) => {
          log.warn('[notifier] could not ask for notification permission:', error?.message || error);
          resolve(null);
        });
        child.once('close', () => {
          const status = output.trim();
          resolve(['authorized', 'denied', 'unavailable'].includes(status) ? status : null);
        });
      });
    },
    settled: () => turns,
    close: () => kept?.stdin.end(),
  };
};

export const createPermissionRequest = ({ notifier, isEnabled, log }) => {
  let pending = null;
  let answered = false;
  return () => {
    if (answered || pending || !notifier?.available || !isEnabled()) return pending;
    pending = notifier.authorize().then((status) => {
      pending = null;
      answered = status !== null;
      if (status !== 'authorized') {
        log.warn(`[notifier] notification permission: ${status ?? 'unknown'}; macOS shows no OpenChamber notifications until they are allowed in System Settings > Notifications`);
      }
      return status;
    });
    return pending;
  };
};

export const requestPermissionWhilePresent = ({ app, focusedWindow, request }) => {
  for (const event of ['browser-window-focus', 'browser-window-blur', 'before-quit']) app.on(event, () => void request());
  if (focusedWindow()) void request();
};
