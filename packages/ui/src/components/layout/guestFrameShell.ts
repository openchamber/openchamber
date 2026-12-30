import * as React from 'react';
import type { GuestMessage, HostMessage } from '@openchamber/sdk';

import { GUEST_ASSET_CHANNEL } from '@/lib/guests/frame-assets';

const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const guestFrameShell = (src: string, srcDoc?: string) => {
  const url = srcDoc === undefined ? new URL(src, document.baseURI) : null;
  const allowed = url && (url.protocol === 'https:' || url.protocol === 'http:')
    ? `${url.origin}${url.pathname.replaceAll(';', '%3B').replaceAll(',', '%2C')}` : "'none'";
  const source = srcDoc === undefined ? `src="${attribute(src)}"` : `srcdoc="${attribute(srcDoc)}"`;
  return `<!doctype html><meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="frame-src ${attribute(allowed)}">
<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
<iframe sandbox="allow-scripts" ${source}></iframe>
<script>
const guest = document.querySelector('iframe');
let loaded = false;
let connected = false;
let retired = false;
const focusGuest = () => { if (document.hasFocus()) guest.contentWindow?.focus(); };
window.addEventListener('focus', () => setTimeout(focusGuest));
guest.addEventListener('load', () => {
  if (loaded && !retired) {
    retired = true;
    parent.postMessage('oc:guest-retired', '*');
  }
  loaded = true;
  focusGuest();
});
window.addEventListener('message', event => {
  if (retired) return;
  if (event.source === guest.contentWindow) {
    if (event.data?.channel === ${JSON.stringify(GUEST_ASSET_CHANNEL)} && (event.data.type === 'request' || event.data.type === 'cancel')) {
      parent.postMessage(event.data, '*');
      return;
    }
    if (event.data?.channel === 'openchamber.sdk' && event.data.type === 'hello') {
      if (connected) return;
      connected = true;
    }
    if (connected) parent.postMessage(event.data, '*', event.ports);
  } else if (event.source === parent && (connected || (event.data?.channel === ${JSON.stringify(GUEST_ASSET_CHANNEL)} && event.data.type === 'response'))) {
    guest.contentWindow.postMessage(event.data, '*', event.ports);
  }
});
</script>`;
};

const OPAQUE_FRAME_TARGET_ORIGIN = '*';

const withOwnProviderId = (message: GuestMessage, guestId: string): GuestMessage => {
  if (message.type === 'attach' || message.type === 'start-session' || message.type === 'session-link') {
    return message.payload.providerId === guestId
      ? message
      : { ...message, payload: { ...message.payload, providerId: guestId } };
  }
  return message;
};

export const useGuestFrameShell = (iframeRef: React.RefObject<HTMLIFrameElement | null>, src: string, srcDoc?: string) => {
  const shell = React.useMemo(() => src || srcDoc ? guestFrameShell(src, srcDoc) : undefined, [src, srcDoc]);
  const connectedFrame = React.useRef<HTMLIFrameElement | null>(null);
  const retiredFrame = React.useRef<HTMLIFrameElement | null>(null);
  const frameDocumentRef = React.useRef(Symbol());

  const postToGuest = React.useCallback((message: HostMessage, transfer?: Transferable[]) => {
    const frame = iframeRef.current;
    if (frame && frame === connectedFrame.current && frame !== retiredFrame.current) {
      frame.contentWindow?.postMessage(message, OPAQUE_FRAME_TARGET_ORIGIN, transfer);
    }
  }, [iframeRef]);

  const acceptMessage = React.useCallback((frame: HTMLIFrameElement, message: GuestMessage, guestId: string) => {
    const connected = connectedFrame.current === frame;
    if (message.type === 'hello' && connected) {
      frameDocumentRef.current = Symbol();
      return null;
    }
    if (message.type !== 'hello' && !connected) return null;
    return withOwnProviderId(message, guestId);
  }, []);

  return { shell, connectedFrame, retiredFrame, frameDocumentRef, postToGuest, acceptMessage };
};
