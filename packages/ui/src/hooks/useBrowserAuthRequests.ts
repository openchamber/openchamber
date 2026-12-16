import React from 'react';
import { z } from 'zod';

import { readEventPayload } from '@/components/browser/useWebviewNavigation';
import { BROWSER_PANEL_AUTH_EVENT, BROWSER_PANEL_CERTIFICATE_EVENT } from '@/lib/browser/challenge-events';
import { invokeDesktopCommand } from '@/lib/desktopNative';

const authRequestSchema = z.object({
  requestId: z.string().min(1),
  webContentsId: z.number(),
  url: z.string(),
  retry: z.boolean(),
});
const certificateRequestSchema = z.object({
  requestId: z.string().min(1),
  webContentsId: z.number(),
  site: z.string().min(1),
  error: z.enum(['net::ERR_CERT_AUTHORITY_INVALID', 'net::ERR_CERT_COMMON_NAME_INVALID', 'net::ERR_CERT_DATE_INVALID']),
  fingerprint: z.string().min(1),
  subject: z.string(),
  issuer: z.string(),
  validStart: z.number(),
  validExpiry: z.number(),
});

export type BrowserAuthRequest = z.infer<typeof authRequestSchema>;
export type BrowserCertificateRequest = z.infer<typeof certificateRequestSchema>;
export type BrowserCredentials = { username: string; password: string };
const authChallengeSchema = authRequestSchema.transform((data) => ({ ...data, kind: 'auth' as const }));
const certificateChallengeSchema = certificateRequestSchema.transform((data) => ({ ...data, kind: 'certificate' as const }));
type BrowserChallenge = z.infer<typeof authChallengeSchema> | z.infer<typeof certificateChallengeSchema>;
type BrowserChallengeAnswer = { credentials: BrowserCredentials | null } | { trust: boolean };

const sendAnswer = (requestId: string, answer: BrowserChallengeAnswer) => {
  const command = 'trust' in answer ? 'desktop_browser_certificate_respond' : 'desktop_browser_auth_respond';
  void invokeDesktopCommand(command, { requestId, ...answer }).catch(() => undefined);
};

type AuthRequestSource = Pick<WebviewElement, 'getWebContentsId' | 'addEventListener' | 'removeEventListener'>;

export const useBrowserAuthRequests = (webviewElement: AuthRequestSource | null) => {
  const queueRef = React.useRef<BrowserChallenge[]>([]);
  const [request, setRequest] = React.useState<BrowserChallenge | null>(null);

  React.useEffect(() => {
    if (!webviewElement) return;
    const show = () => setRequest(queueRef.current[0] ?? null);
    const cancelAll = () => {
      const open = queueRef.current;
      queueRef.current = [];
      for (const entry of open) sendAnswer(entry.requestId, entry.kind === 'certificate' ? { trust: false } : { credentials: null });
      show();
    };
    const onRequest = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const request = event.type === BROWSER_PANEL_CERTIFICATE_EVENT
        ? certificateChallengeSchema.safeParse(event.detail)
        : authChallengeSchema.safeParse(event.detail);
      if (!request.success) return;
      let ownId = -1;
      try {
        ownId = webviewElement.getWebContentsId();
      } catch {
        return;
      }
      if (request.data.webContentsId !== ownId) return;
      const incoming = request.data;
      const open = queueRef.current.filter((entry) => entry.webContentsId === ownId && (incoming.kind !== 'certificate' || entry.kind !== 'certificate'));
      queueRef.current = [...open, incoming];
      show();
    };
    const dismissCertificate = () => {
      if (!queueRef.current.some((entry) => entry.kind === 'certificate')) return;
      queueRef.current = queueRef.current.filter((entry) => entry.kind === 'auth');
      show();
    };
    const onNavigationStart = (event: Event) => {
      const { isMainFrame, isInPlace, isSameDocument } = readEventPayload<{
        isMainFrame?: boolean;
        isInPlace?: boolean;
        isSameDocument?: boolean;
      }>(event);
      if (!isMainFrame || isInPlace || isSameDocument) return;
      dismissCertificate();
    };
    window.addEventListener(BROWSER_PANEL_AUTH_EVENT, onRequest);
    window.addEventListener(BROWSER_PANEL_CERTIFICATE_EVENT, onRequest);
    webviewElement.addEventListener('did-start-navigation', onNavigationStart);
    webviewElement.addEventListener('did-stop-loading', dismissCertificate);
    webviewElement.addEventListener('did-navigate', cancelAll);
    return () => {
      window.removeEventListener(BROWSER_PANEL_AUTH_EVENT, onRequest);
      window.removeEventListener(BROWSER_PANEL_CERTIFICATE_EVENT, onRequest);
      webviewElement.removeEventListener('did-start-navigation', onNavigationStart);
      webviewElement.removeEventListener('did-stop-loading', dismissCertificate);
      webviewElement.removeEventListener('did-navigate', cancelAll);
      cancelAll();
    };
  }, [webviewElement]);

  const answer = React.useCallback((requestId: string, answer: BrowserChallengeAnswer) => {
    const [current, ...rest] = queueRef.current;
    if (current?.requestId !== requestId) return;
    if ((current.kind === 'certificate') !== ('trust' in answer)) return;
    queueRef.current = rest;
    sendAnswer(requestId, answer);
    setRequest(rest[0] ?? null);
  }, []);

  return { request, answer };
};
