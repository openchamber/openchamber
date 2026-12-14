import React from 'react';
import type { HostMessage, HostReadyContext } from '@openchamber/sdk';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { guestMay } from '@/lib/guests/capabilities';
import { guardKeyboard } from '@/lib/guests/frame-keyboard';
import { createGuestFrameSubscriptions } from '@/lib/guests/frame-subscriptions';
import { pushGuestHostState } from '@/lib/guests/host-bridge';
import { answerMachineGuest } from '@/lib/guests/machine-bridge';
import { MACHINE_FRAME_CLICKED, machineFrameClickedSchema, machineFrameMessageSchema } from '@/lib/guests/machine-client';
import { machineGuestOfMode } from '@/lib/guests/machine-store';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { machinePluginMode } from '@/lib/surfaces/modes';

type MachineGuestFrame = { nodeId: string; guestId: string; page: string | null; isolated: boolean | null; ready: HostReadyContext | null; onKeyboardTaken: () => void };

export const useMachineGuestFrame = ({ nodeId, guestId, page, isolated, ready, onKeyboardTaken }: MachineGuestFrame) => {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const postRef = React.useRef<((message: HostMessage) => void) | null>(null);
  const readyRef = React.useRef(ready);
  readyRef.current = ready;
  const showChat = useMobileAppActions()?.showChat;
  const showChatRef = React.useRef(showChat);
  showChatRef.current = showChat;
  const onKeyboardTakenRef = React.useRef(onKeyboardTaken);
  onKeyboardTakenRef.current = onKeyboardTaken;

  const pushState = React.useCallback(() => {
    const context = readyRef.current;
    if (postRef.current && context) pushGuestHostState(postRef.current, context, context.directory);
  }, []);

  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || page === null) return;
    const subscriptions = createGuestFrameSubscriptions();
    let open = true;
    const post = (message: HostMessage) => {
      if (open) frame.contentWindow?.postMessage(message, '*');
    };
    const close = () => {
      open = false;
      postRef.current = null;
      subscriptions.clearSubscriptions();
    };
    postRef.current = post;
    const keyboard = guardKeyboard(frame, () => frame.contentWindow?.postMessage(MACHINE_FRAME_CLICKED, '*'), () => onKeyboardTakenRef.current());
    const onMessage = (event: MessageEvent) => {
      if (!open || event.source !== frame.contentWindow) return;
      const answered = machineFrameClickedSchema.safeParse(event.data);
      if (answered.success) keyboard.answer(answered.data.clicked);
      const parsed = machineFrameMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      const { message, clicked } = parsed.data;
      if (message.type === 'hello') {
        subscriptions.clearSubscriptions();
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
        clicked: clicked && document.activeElement === frame,
        maySeeSessions: () => guestMay(machineGuestOfMode(machinePluginMode(nodeId, guestId)), 'sessions'),
      }).then((reply) => { if (reply) post(reply); });
    };
    window.addEventListener('message', onMessage);
    const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) close();
    });
    return () => {
      close();
      keyboard.stop();
      stopRuntime();
      window.removeEventListener('message', onMessage);
    };
  }, [guestId, isolated, nodeId, page, pushState]);

  React.useEffect(pushState, [pushState, ready]);

  return { iframeRef, pushState };
};
