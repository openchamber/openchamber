import React from 'react';
import { z } from 'zod';

import { invokeDesktopCommand } from '@/lib/desktopNative';

const BROWSER_AUTH_EVENT = 'openchamber:browser-panel-auth-request';

const authRequestSchema = z.object({
  requestId: z.string().min(1),
  webContentsId: z.number(),
  url: z.string(),
  retry: z.boolean(),
});

export type BrowserAuthRequest = z.infer<typeof authRequestSchema>;
export type BrowserCredentials = { username: string; password: string };

const sendAnswer = (requestId: string, credentials: BrowserCredentials | null) => {
  void invokeDesktopCommand('desktop_browser_auth_respond', { requestId, credentials }).catch(() => undefined);
};

type AuthRequestSource = Pick<WebviewElement, 'getWebContentsId' | 'addEventListener' | 'removeEventListener'>;

export const useBrowserAuthRequests = (webviewElement: AuthRequestSource | null) => {
  const queueRef = React.useRef<BrowserAuthRequest[]>([]);
  const [request, setRequest] = React.useState<BrowserAuthRequest | null>(null);

  React.useEffect(() => {
    if (!webviewElement) return;
    const show = () => setRequest(queueRef.current[0] ?? null);
    const cancelAll = () => {
      const open = queueRef.current;
      queueRef.current = [];
      for (const entry of open) sendAnswer(entry.requestId, null);
      show();
    };
    const onRequest = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const parsed = authRequestSchema.safeParse(event.detail);
      if (!parsed.success) return;
      let ownId = -1;
      try {
        ownId = webviewElement.getWebContentsId();
      } catch {
        return;
      }
      if (parsed.data.webContentsId !== ownId) return;
      queueRef.current = [...queueRef.current.filter((entry) => entry.webContentsId === ownId), parsed.data];
      show();
    };
    window.addEventListener(BROWSER_AUTH_EVENT, onRequest);
    webviewElement.addEventListener('did-navigate', cancelAll);
    return () => {
      window.removeEventListener(BROWSER_AUTH_EVENT, onRequest);
      webviewElement.removeEventListener('did-navigate', cancelAll);
      cancelAll();
    };
  }, [webviewElement]);

  const answer = React.useCallback((credentials: BrowserCredentials | null) => {
    const [current, ...rest] = queueRef.current;
    if (!current) return;
    queueRef.current = rest;
    sendAnswer(current.requestId, credentials);
    setRequest(rest[0] ?? null);
  }, []);

  return { request, answer };
};
