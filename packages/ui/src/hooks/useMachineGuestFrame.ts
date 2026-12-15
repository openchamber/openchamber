import React from 'react';
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestItem, type HostMessage, type HostReadyContext } from '@openchamber/sdk';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { copyTextToClipboard } from '@/lib/clipboard';
import { guestMay, isGuestActive } from '@/lib/guests/capabilities';
import { guardKeyboard } from '@/lib/guests/frame-keyboard';
import { createGuestFrameSubscriptions } from '@/lib/guests/frame-subscriptions';
import { pushGuestHostState } from '@/lib/guests/host-bridge';
import { answerMachineGuest } from '@/lib/guests/machine-bridge';
import { MACHINE_FRAME_CLICKED, machineFrameClickedSchema, machineFrameMessageSchema } from '@/lib/guests/machine-client';
import { machineGuestOfMode } from '@/lib/guests/machine-store';
import { nodeDirectoryKey } from '@/lib/locations/location';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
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
  answerBlock?: (text: string) => Promise<void>;
  resize?: (height: number) => void;
  onKeyboardTaken: () => void;
};

export const useMachineGuestFrame = ({ nodeId, guestId, page, isolated, ready, postItem, answerBlock, resize, onKeyboardTaken }: MachineGuestFrame) => {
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
  const onKeyboardTakenRef = React.useRef(onKeyboardTaken);
  onKeyboardTakenRef.current = onKeyboardTaken;
  const blockRef = React.useRef({ answerBlock, resize });
  blockRef.current = { answerBlock, resize };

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
    const guard = () => guardKeyboard(frame, () => frame.contentWindow?.postMessage(MACHINE_FRAME_CLICKED, '*'), () => onKeyboardTakenRef.current());
    let keyboard = guard();
    const copy = (text: string) => {
      keyboard.stop();
      const copied = copyTextToClipboard(text);
      if (document.activeElement !== frame) frame.focus();
      keyboard = guard();
      return copied;
    };
    const guest = () => machineGuestOfMode(machinePluginMode(nodeId, guestId));
    const onMessage = (event: MessageEvent) => {
      if (!open || event.source !== frame.contentWindow) return;
      const answered = machineFrameClickedSchema.safeParse(event.data);
      if (answered.success) keyboard.answer(answered.data.clicked);
      const parsed = machineFrameMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      const { message, clicked } = parsed.data;
      if (message.type === 'hello') {
        subscriptions.clearSubscriptions();
        documentRef.current = Symbol();
        pushState();
        return;
      }
      void answerMachineGuest(message, {
        nodeId,
        guestId,
        subscriptions,
        post,
        isOpen: () => open,
        showChat: showChatRef.current,
        directory: () => {
          const directory = readyRef.current?.directory;
          return directory ? nodeDirectoryKey(nodeId, directory) : null;
        },
        clicked: clicked && document.activeElement === frame,
        copy,
        ...blockRef.current,
        isActive: () => {
          const current = guest();
          return current !== null && isGuestActive(current);
        },
        maySeeSessions: () => guestMay(guest(), 'sessions'),
      }).then((reply) => { if (reply) post(reply); });
    };
    window.addEventListener('message', onMessage);
    const stopEvents = subscribeOpenchamberEvents((event) => {
      if (event.type !== 'node-guest-service-event' || event.nodeId !== nodeId || event.guestId !== guestId) return;
      post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'service-event', payload: { topic: event.topic, data: event.data } });
    });
    const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) close();
    });
    return () => {
      close();
      keyboard.stop();
      stopRuntime();
      stopEvents();
      window.removeEventListener('message', onMessage);
    };
  }, [guestId, isolated, nodeId, page, pushState]);

  React.useEffect(pushState, [pushState, ready]);

  return { iframeRef, pushState };
};
