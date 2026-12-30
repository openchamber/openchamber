import * as React from 'react';
import type { GuestMessage, HostMessage } from '@openchamber/sdk';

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
    if (event.data?.channel === 'openchamber.sdk' && event.data.type === 'hello') {
      if (connected) return;
      connected = true;
    }
    if (connected) parent.postMessage(event.data, '*', event.ports);
  } else if (connected && event.source === parent) {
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

export const useGuestFrameShell = (iframeRef: React.RefObject<HTMLIFrameElement | null>, src: string, srcDoc: string | undefined, reconnectBlocks: boolean) => {
  const shell = React.useMemo(() => src || srcDoc ? guestFrameShell(src, srcDoc) : undefined, [src, srcDoc]);
  // A chat block reconnects through its shell window after a page move. Other surfaces
  // keep the element rule, so their second hello gets no answer. A missing window never
  // counts as connected.
  const connectedWindow = React.useRef<Window | null>(null);
  const connectedFrame = React.useRef<HTMLIFrameElement | null>(null);
  const retiredFrame = React.useRef<HTMLIFrameElement | null>(null);
  const frameDocumentRef = React.useRef(Symbol());

  const postToGuest = React.useCallback((message: HostMessage, transfer?: Transferable[]) => {
    const frame = iframeRef.current;
    const frameWindow = frame?.contentWindow ?? null;
    if (frame && frameWindow && frame !== retiredFrame.current
      && (reconnectBlocks ? frameWindow === connectedWindow.current : frame === connectedFrame.current)) {
      frameWindow.postMessage(message, OPAQUE_FRAME_TARGET_ORIGIN, transfer);
    }
  }, [iframeRef, reconnectBlocks]);

  const acceptMessage = React.useCallback((frame: HTMLIFrameElement, message: GuestMessage, guestId: string) => {
    const frameWindow = frame.contentWindow;
    if (frameWindow === null) return null;
    const connected = reconnectBlocks ? connectedWindow.current === frameWindow : connectedFrame.current === frame;
    if (message.type === 'hello' && connected) {
      frameDocumentRef.current = Symbol();
      return null;
    }
    if (message.type !== 'hello' && !connected) return null;
    return withOwnProviderId(message, guestId);
  }, [reconnectBlocks]);

  return { shell, connectedWindow, connectedFrame, retiredFrame, frameDocumentRef, postToGuest, acceptMessage };
};
