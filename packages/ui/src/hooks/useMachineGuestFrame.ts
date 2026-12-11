import React from 'react';
import type { GuestItem, HostMessage, HostReadyContext } from '@openchamber/sdk';
import { guestMessageSchema } from '@openchamber/sdk/schemas';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { guestMay } from '@/lib/guests/capabilities';
import { createGuestFrameSubscriptions } from '@/lib/guests/frame-subscriptions';
import { pushGuestHostState } from '@/lib/guests/host-bridge';
import { answerMachineGuest } from '@/lib/guests/machine-bridge';
import { machineGuestOfMode } from '@/lib/guests/machine-store';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { machinePluginMode } from '@/lib/surfaces/modes';

type PostMessage = (message: HostMessage, transfer?: Transferable[]) => void;
type MachineGuestFrame = {
  nodeId: string;
  guestId: string;
  page: string | null;
  isolated: boolean | null;
  ready: HostReadyContext | null;
  postItem: (item: GuestItem | null, document: symbol, post: PostMessage) => void;
};

export const useMachineGuestFrame = ({ nodeId, guestId, page, isolated, ready, postItem }: MachineGuestFrame) => {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const postRef = React.useRef<PostMessage | null>(null);
  const documentRef = React.useRef(Symbol());
  const readyRef = React.useRef(ready);
  readyRef.current = ready;
  const postItemRef = React.useRef(postItem);
  postItemRef.current = postItem;
  const showChat = useMobileAppActions()?.showChat;
  const showChatRef = React.useRef(showChat);
  showChatRef.current = showChat;

  const pushState = React.useCallback(() => {
    const context = readyRef.current;
    if (!postRef.current || !context) return;
    pushGuestHostState(postRef.current, context, context.directory);
    postItemRef.current(context.item, documentRef.current, postRef.current);
  }, []);

  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || page === null) return;
    const subscriptions = createGuestFrameSubscriptions();
    let open = true;
    const post: PostMessage = (message, transfer) => {
      if (open) frame.contentWindow?.postMessage(message, '*', transfer);
    };
    const close = () => {
      open = false;
      postRef.current = null;
      subscriptions.clearSubscriptions();
    };
    postRef.current = post;
    const onMessage = (event: MessageEvent) => {
      if (!open || event.source !== frame.contentWindow) return;
      const parsed = guestMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      if (parsed.data.type === 'hello') {
        subscriptions.clearSubscriptions();
        documentRef.current = Symbol();
        pushState();
        return;
      }
      void answerMachineGuest(parsed.data, {
        nodeId,
        guestId,
        subscriptions,
        post,
        isOpen: () => open,
        showChat: showChatRef.current,
        clicked: () => navigator.userActivation?.isActive === true && document.activeElement === frame,
        maySeeSessions: () => guestMay(machineGuestOfMode(machinePluginMode(nodeId, guestId)), 'sessions'),
      }).then((reply) => { if (reply) post(reply); });
    };
    window.addEventListener('message', onMessage);
    const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) close();
    });
    return () => {
      close();
      stopRuntime();
      window.removeEventListener('message', onMessage);
    };
  }, [guestId, isolated, nodeId, page, pushState]);

  React.useEffect(pushState, [pushState, ready]);

  return { iframeRef, pushState };
};
