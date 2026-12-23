import React from 'react';

import { toast } from '@/components/ui';
import { fetchSharePagePreview, isSharingTurnedOff } from '@/lib/share-pages/api';
import { SHARE_VIEWER_SOURCE, shareSubmitMessageSchema, type ViewerMessage } from '@/share-document/protocol';

export function useSentPagePreview(sessionId: string, callId: string, ready: boolean, turnOff: (error: Error) => void) {
  const [html, setHtml] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, retry] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    if (!ready) {
      setHtml(null);
      return;
    }
    let live = true;
    setFailed(false);
    fetchSharePagePreview(sessionId, callId).then((value) => {
      if (live) setHtml(value);
    }, (error) => {
      if (!live) return;
      if (error instanceof Error && isSharingTurnedOff(error)) turnOff(error);
      else setFailed(true);
    });
    return () => { live = false; };
  }, [attempt, callId, ready, sessionId, turnOff]);
  return { html, failed, retry };
}

export function useReadOnlyPreview(refusal: string) {
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const reply = React.useCallback((message: ViewerMessage) => {
    // external: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage Opaque-origin frames require "*" as the target origin.
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, []);
  React.useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      if (!shareSubmitMessageSchema.safeParse(event.data).success) return;
      reply({ source: SHARE_VIEWER_SOURCE, type: 'submit-result', ok: false, error: refusal });
      toast.info(refusal);
    };
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, [refusal, reply]);
  return { frameRef, reply };
}
