import { randomUUID, X509Certificate } from 'node:crypto';
import { z } from 'zod';

import { BROWSER_PANEL_AUTH_EVENT, BROWSER_PANEL_CERTIFICATE_EVENT } from '../ui/src/lib/browser/challenge-events.ts';
import { browserPanelCertificateExceptionSite, shouldAllowBrowserPanelCertificateError } from './browser-panel-security.mjs';

export { BROWSER_PANEL_AUTH_EVENT, BROWSER_PANEL_CERTIFICATE_EVENT };
const AUTH_RESPOND_COMMAND = 'desktop_browser_auth_respond';
const CERTIFICATE_RESPOND_COMMAND = 'desktop_browser_certificate_respond';

const authAnswerSchema = z.object({
  requestId: z.string().min(1).max(64),
  credentials: z.object({ username: z.string(), password: z.string() }).nullable(),
});
const certificateAnswerSchema = z.object({
  requestId: z.string().min(1).max(64),
  trust: z.boolean(),
});

const challengeKey = (authInfo) => `${authInfo.scheme}|${authInfo.host}|${authInfo.port}|${authInfo.realm}`;

export const createBrowserPanelChallenges = ({ app, isPanelSession, canAnswer }) => {
  const pending = new Map();
  const watchedAuth = new WeakSet();
  const pendingCertificates = new Map();
  const watchedCertificates = new WeakSet();
  const trustedCertificates = new WeakMap();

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

    if (!watchedAuth.has(contents)) {
      watchedAuth.add(contents);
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

  const denyCertificate = (id) => {
    const entry = pendingCertificates.get(id);
    if (!entry) return;
    pendingCertificates.delete(id);
    entry.callback(false);
  };

  const handleCertificateError = (event, contents, url, error, certificate, callback, isMainFrame) => {
    if (!contents || !isPanelSession(contents.session)) {
      callback(false);
      return;
    }
    if (shouldAllowBrowserPanelCertificateError({ url, error })) {
      event.preventDefault();
      callback(true);
      return;
    }

    const site = isMainFrame === true && browserPanelCertificateExceptionSite({ url, error });
    if (!site || contents.isDestroyed() || !certificate?.data) {
      callback(false);
      return;
    }
    let fingerprint;
    try {
      fingerprint = new X509Certificate(certificate.data).fingerprint256;
    } catch {
      callback(false);
      return;
    }
    const panelSession = contents.session;
    const key = JSON.stringify([site, fingerprint]);
    if (trustedCertificates.get(panelSession)?.has(key)) {
      event.preventDefault();
      callback(true);
      return;
    }
    const host = contents.hostWebContents;
    if (!host || host.isDestroyed() || !canAnswer(host)) {
      callback(false);
      return;
    }
    event.preventDefault();
    const { id } = contents;
    if (!watchedCertificates.has(contents)) {
      watchedCertificates.add(contents);
      contents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) denyCertificate(id);
      });
      contents.on('did-stop-loading', () => denyCertificate(id));
      contents.once('destroyed', () => denyCertificate(id));
    }
    denyCertificate(id);
    const requestId = randomUUID();
    pendingCertificates.set(id, { requestId, contents, host, panelSession, key, callback });
    host.send('openchamber:emit', {
      event: BROWSER_PANEL_CERTIFICATE_EVENT,
      detail: {
        requestId, webContentsId: contents.id, site, error,
        fingerprint, subject: certificate.subjectName, issuer: certificate.issuerName,
        validStart: certificate.validStart, validExpiry: certificate.validExpiry,
      },
    });
  };

  const respondToCertificate = (sender, args) => {
    const answer = certificateAnswerSchema.safeParse(args);
    if (!answer.success) throw new Error('A certificate answer needs its request and a trust decision');
    for (const [id, entry] of pendingCertificates) {
      if (entry.requestId !== answer.data.requestId || entry.host !== sender || !canAnswer(sender)) continue;
      if (entry.contents.isDestroyed()) {
        denyCertificate(id);
        return { answered: false };
      }
      pendingCertificates.delete(id);
      if (answer.data.trust) {
        const trusted = trustedCertificates.get(entry.panelSession) ?? new Set();
        trusted.add(entry.key);
        trustedCertificates.set(entry.panelSession, trusted);
      }
      entry.callback(answer.data.trust);
      return { answered: true };
    }
    return { answered: false };
  };

  // external: https://www.electronjs.org/docs/latest/api/app#event-login Electron has no sign-in prompt and cancels a challenge nobody answers.
  app.on('login', handleLogin);
  app.on('certificate-error', handleCertificateError);

  return {
    handles: (command) => command === AUTH_RESPOND_COMMAND || command === CERTIFICATE_RESPOND_COMMAND,
    invoke: (browserWindow, command, args) => command === CERTIFICATE_RESPOND_COMMAND
      ? respondToCertificate(browserWindow?.webContents ?? null, args)
      : respond(browserWindow?.webContents ?? null, args),
  };
};
