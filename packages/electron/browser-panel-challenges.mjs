import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { shouldAllowBrowserPanelCertificateError } from './browser-panel-security.mjs';

export const BROWSER_PANEL_AUTH_EVENT = 'openchamber:browser-panel-auth-request';
const AUTH_RESPOND_COMMAND = 'desktop_browser_auth_respond';

const authAnswerSchema = z.object({
  requestId: z.string().min(1).max(64),
  credentials: z.object({ username: z.string(), password: z.string() }).nullable(),
});

const challengeKey = (authInfo) => `${authInfo.scheme}|${authInfo.host}|${authInfo.port}|${authInfo.realm}`;

export const createBrowserPanelChallenges = ({ app, isPanelSession, canAnswer }) => {
  const pending = new Map();
  const watched = new WeakSet();

  const settle = (contents, key, credentials) => {
    for (const [requestId, entry] of pending) {
      if (entry.contents !== contents || entry.key !== key) continue;
      pending.delete(requestId);
      if (credentials) entry.callback(credentials.username, credentials.password);
      else entry.callback();
    }
  };

  const forget = (contents) => {
    for (const [requestId, entry] of pending) {
      if (entry.contents === contents) pending.delete(requestId);
    }
  };

  const handleLogin = (event, contents, details, authInfo, callback) => {
    if (authInfo.isProxy || !contents || contents.isDestroyed() || !isPanelSession(contents.session)) return;
    const host = contents.hostWebContents;
    if (!host || host.isDestroyed() || !canAnswer(host)) return;
    event.preventDefault();

    if (!watched.has(contents)) {
      watched.add(contents);
      contents.once('destroyed', () => forget(contents));
    }
    const key = challengeKey(authInfo);
    const alreadyAsked = [...pending.values()].some((entry) => entry.contents === contents && entry.key === key);
    const requestId = randomUUID();
    pending.set(requestId, { contents, host, key, callback });
    if (alreadyAsked) return;
    host.send('openchamber:emit', {
      event: BROWSER_PANEL_AUTH_EVENT,
      detail: { requestId, webContentsId: contents.id, url: details.url, retry: details.firstAuthAttempt === false },
    });
  };

  const respond = (sender, args) => {
    const answer = authAnswerSchema.safeParse(args);
    if (!answer.success) throw new Error('A sign-in answer needs its request and the credentials or null');
    const entry = pending.get(answer.data.requestId);
    if (!entry || entry.host !== sender) return { answered: false };
    settle(entry.contents, entry.key, answer.data.credentials);
    return { answered: true };
  };

  // external: https://www.electronjs.org/docs/latest/api/app#event-login Electron has no sign-in prompt and cancels a challenge nobody answers.
  app.on('login', handleLogin);
  app.on('certificate-error', (event, contents, url, error, _certificate, callback) => {
    if (isPanelSession(contents.session) && shouldAllowBrowserPanelCertificateError({ url, error })) {
      event.preventDefault();
      callback(true);
      return;
    }
    callback(false);
  });

  return {
    handles: (command) => command === AUTH_RESPOND_COMMAND,
    invoke: (browserWindow, _command, args) => respond(browserWindow?.webContents ?? null, args),
  };
};
