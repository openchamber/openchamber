import React from 'react';
import { GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestItem, type HostMessage, type HostReadyContext } from '@openchamber/sdk';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { useChatColumnIdentity } from '@/components/chat/chatColumnSession';
import { guestComposerReference } from '@/components/chat/composer/composerReferences';
import { usePendingComposerReferences } from '@/components/chat/composer/pendingComposerReferences';
import { usePendingMachineCompose } from '@/components/chat/composer/pendingMachineCompose';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { createChatDraftIdentity, workDraftComposerKey } from '@/lib/chatDraftPersistence';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { machineSessionOf } from '@/lib/guests/machine-workspace';
import { machineDraftOf, type MachineInvocation } from '@/lib/guests/machine-invocation';
import { guestMay, isGuestActive } from '@/lib/guests/capabilities';
import { guardKeyboard } from '@/lib/guests/frame-keyboard';
import { createGuestFrameSubscriptions } from '@/lib/guests/frame-subscriptions';
import { buildSessionMessage, errorResult, okResult, pushGuestHostState } from '@/lib/guests/host-bridge';
import { answerMachineGuest } from '@/lib/guests/machine-bridge';
import { allowMachineGuestChat, MACHINE_FRAME_PRESS_CHECK, machineFrameMessageSchema, machineFramePressReplySchema, machineGuestChatRequest } from '@/lib/guests/machine-client';
import { machineGuestOfMode } from '@/lib/guests/machine-store';
import { createGuestStatusControls, type GuestStatusControlBinding } from '@/lib/guests/status-controls';
import { createGuestStatusSummary, type GuestStatusSummaryHandler } from '@/lib/guests/status-summary';
import { machinePathOf, nodeDirectoryKey } from '@/lib/locations/location';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { machinePluginMode, pluginIdFromMode } from '@/lib/surfaces/modes';

const withoutSession = (context: HostReadyContext) => Object.entries(context).filter(([key]) => key !== 'session');

const sameExceptSession = (a: HostReadyContext, b: HostReadyContext): boolean => {
  const left = withoutSession(a);
  const right = new Map(withoutSession(b));
  return left.length === right.size && left.every(([key, value]) => right.has(key) && Object.is(right.get(key), value));
};

type PostMessage = (message: HostMessage, transfer?: Transferable[]) => void;
type MachineGuestFrame = {
  invocation?: MachineInvocation;
  nodeId: string;
  guestId: string;
  page: string | null;
  isolated: boolean | null;
  ready: HostReadyContext | null;
  postItem: (item: GuestItem | null, document: symbol, post: PostMessage) => void;
  answerBlock?: (text: string) => Promise<void>;
  popoverBlock?: string | null;
  closePopoverBlock?: (reason: 'closed' | 'escape') => void;
  resize?: (height: number) => void;
  onKeyboardTaken: () => void;
  onStatusControls?: (binding: GuestStatusControlBinding | null) => void;
  onStatusSummary?: GuestStatusSummaryHandler;
};

export const useMachineGuestFrame = ({ nodeId, guestId, invocation, page, isolated, ready, postItem, answerBlock, popoverBlock, closePopoverBlock, resize, onKeyboardTaken, onStatusControls, onStatusSummary }: MachineGuestFrame) => {
  const columnId = useChatColumnIdentity();
  const { choose, dialog } = useConfirmDialog();
  const { t } = useI18n();
  const tRef = React.useRef(t);
  tRef.current = t;
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const postRef = React.useRef<PostMessage | null>(null);
  const documentRef = React.useRef(Symbol());
  const readyRef = React.useRef(ready);
  readyRef.current = ready;
  const postItemRef = React.useRef(postItem);
  postItemRef.current = postItem;
  const listening = React.useRef(false);
  const pushed = React.useRef<HostReadyContext | null>(null);
  const showChat = useMobileAppActions()?.showChat;
  const showChatRef = React.useRef(showChat);
  showChatRef.current = showChat;
  const onKeyboardTakenRef = React.useRef(onKeyboardTaken);
  onKeyboardTakenRef.current = onKeyboardTaken;
  const onStatusControlsRef = React.useRef(onStatusControls);
  onStatusControlsRef.current = onStatusControls;
  const onStatusSummaryRef = React.useRef(onStatusSummary);
  onStatusSummaryRef.current = onStatusSummary;
  const statusControlsRef = React.useRef<ReturnType<typeof createGuestStatusControls> | null>(null);
  const statusContextKey = ready?.surface === 'status' ? ready.directory : null;
  React.useLayoutEffect(() => {
    statusControlsRef.current?.retire();
  }, [statusContextKey]);
  const blockRef = React.useRef({ answerBlock, popoverBlock, closePopoverBlock, resize });
  blockRef.current = { answerBlock, popoverBlock, closePopoverBlock, resize };

  const pushState = React.useCallback(() => {
    const context = readyRef.current;
    if (!postRef.current || !context) return;
    const before = pushed.current;
    pushed.current = listening.current ? context : null;
    if (before && listening.current && sameExceptSession(before, context)) {
      postRef.current(buildSessionMessage(context.session));
      return;
    }
    pushGuestHostState(postRef.current, listening.current ? context : { ...context, item: null }, context.directory);
    if (listening.current && context.item && !('action' in context.item)) {
      postItemRef.current(context.item, documentRef.current, postRef.current);
    }
  }, []);

  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || page === null) return;
    const subscriptions = createGuestFrameSubscriptions();
    let open = true;
    let lastWriteGesture = -Infinity;
    const post: PostMessage = (message, transfer) => {
      if (open) frame.contentWindow?.postMessage(message, '*', transfer);
    };
    postRef.current = post;
    const guard = () => guardKeyboard(frame, (check) => {
      frame.contentWindow?.postMessage({ type: MACHINE_FRAME_PRESS_CHECK, ...check }, '*');
    }, () => {
      onKeyboardTakenRef.current();
      invocation?.finish(null);
    });
    let keyboard = guard();
    const copy = (text: string) => {
      keyboard.stop();
      const copied = copyTextToClipboard(text);
      if (document.activeElement !== frame) frame.focus();
      keyboard = guard();
      return copied;
    };
    const guest = () => machineGuestOfMode(machinePluginMode(nodeId, guestId));
    const statusControls = createGuestStatusControls({
      isActive: () => {
        if (!open || readyRef.current?.surface !== 'status') return false;
        const current = guest();
        return current !== null && isGuestActive(current);
      },
      getContext: () => readyRef.current?.directory ?? null,
      onChange: (binding) => onStatusControlsRef.current?.(binding),
      post: (payload) => post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'status-control-event', payload }),
    });
    statusControlsRef.current = statusControls;
    const statusSummary = createGuestStatusSummary({
      isActive: () => open && readyRef.current?.surface === 'status' && readyRef.current.features?.statusSummary === true,
      getOwner: () => onStatusSummaryRef.current,
      getScope: () => readyRef.current?.statusScope ?? 0,
    });
    const close = () => {
      open = false;
      listening.current = false;
      pushed.current = null;
      postRef.current = null;
      subscriptions.clearSubscriptions();
      statusControls.dispose();
      statusSummary.dispose();
      if (statusControlsRef.current === statusControls) statusControlsRef.current = null;
    };
    const onMessage = (event: MessageEvent) => {
      if (!open || event.source !== frame.contentWindow) return;
      const answered = machineFramePressReplySchema.safeParse(event.data);
      if (answered.success) {
        keyboard.answer(answered.data.requestId, answered.data.pressed);
        return;
      }
      const parsed = machineFrameMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      const { message } = parsed.data;
      if (message.type === 'hello') {
        listening.current = true;
        pushed.current = null;
        subscriptions.clearSubscriptions();
        documentRef.current = Symbol();
        statusSummary.reset();
        pushState();
        if (invocation) {
          const origin = guest();
          const machine = useNodesStore.getState().nodes.get(nodeId)?.name ?? nodeId;
          const current = () => open && invocation.current() && readyRef.current?.directory === machinePathOf(invocation.directory)
            && (readyRef.current.session?.id ?? null) === invocation.sessionId;
          if (!origin || !current()) { invocation.finish(null); return; }
          invocation.beginConsent();
          void allowMachineGuestChat(nodeId, guestId, origin.storageId, getRuntimeKey(), current, () => choose({
            title: origin.name, message: tRef.current('machines.extension.chatAccess', { machine, extension: origin.name }),
            action: tRef.current('chat.permissionCard.alwaysAllow'), decline: tRef.current('chat.permissionCard.deny'),
          })).then((allowed) => {
            if (!allowed || !current()) { invocation.finish(null); return; }
            const request = invocation.take();
            if (request) post(request);
          }, () => invocation.finish(null));
        }
        return;
      }
      if (message.type === 'action-result' || message.type === 'resolve-result') {
        if (invocation && message.id === invocation.request.id && message.type === `${invocation.request.type}-result`) invocation.finish(message);
        return;
      }
      const clicked = parsed.data.clicked && document.activeElement === frame;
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
        copy,
        ...blockRef.current,
        setStatusControls: readyRef.current?.surface === 'status' && onStatusControlsRef.current
          ? (controls) => statusControls.set(controls)
          : undefined,
        setStatusSummary: readyRef.current?.surface === 'status' && onStatusSummaryRef.current
          ? (summary, scope) => statusSummary.set(summary, scope)
          : undefined,
        clicked,
        chatRequest: async (message) => {
          const dispatchBy = performance.now() + GUEST_REQUEST_TIMEOUT_MS;
          const origin = guest();
          const sessionId = readyRef.current?.session?.id;
          const directory = readyRef.current?.directory;
          const draft = !sessionId && readyRef.current?.surface !== 'block' ? machineDraftOf(nodeId) : null;
          const sameDraft = () => {
            const now = machineDraftOf(nodeId);
            return draft && now?.workDraftId === draft.workDraftId && now.directory === draft.directory && machinePathOf(now.directory) === directory;
          };
          const runtimeKey = getRuntimeKey();
          const current = () => Boolean(open && (!invocation || invocation.current()) && runtimeKey === getRuntimeKey() && origin && guest() === origin && isGuestActive(origin)
            && useNodesStore.getState().nodes.get(nodeId)?.reach === 'online'
            && readyRef.current?.session?.id === sessionId && readyRef.current?.directory === directory
            && (sessionId ? machineSessionOf(nodeId, sessionId) : sameDraft()));
          const refused = () => errorResult(message.id, 'An extension of another machine cannot do this here yet.', 'UNSUPPORTED');
          if (!origin || !directory || !current()) return refused();
          if (invocation ? !invocation.wasDelivered() : !clicked) return refused();
          if (message.type === 'generate' && !guestMay(origin, 'model')) return refused();
          if (message.type === 'start-session') {
            if (!guestMay(origin, 'sessions') || (message.payload.text && !guestMay(origin, 'prompt'))) return refused();
            if (invocation ? !invocation.takeStart() : performance.now() - lastWriteGesture < 5_000) return refused();
            lastWriteGesture = performance.now();
          }
          const machine = useNodesStore.getState().nodes.get(nodeId)?.name ?? nodeId;
          const allowed = await allowMachineGuestChat(nodeId, guestId, origin.storageId, runtimeKey, current, () => choose({
            title: origin.name, message: tRef.current('machines.extension.chatAccess', { machine, extension: origin.name }),
            action: tRef.current('chat.permissionCard.alwaysAllow'), decline: tRef.current('chat.permissionCard.deny'),
          }));
          if (!allowed || !current() || performance.now() >= dispatchBy) return refused();
          if (message.type === 'generate' || message.type === 'start-session') {
            const done = invocation?.waitForMachine();
            try {
              return okResult(message.id, await machineGuestChatRequest(nodeId, guestId, directory, message));
            } finally {
              done?.();
            }
          }
          const target = sessionId
            ? (columnId ? { kind: 'session' as const, sessionId, columnId } : { kind: 'session' as const, sessionId })
            : draft && (columnId
              ? { kind: 'draft' as const, workDraftId: draft.workDraftId, runtimeKey, columnId }
              : { kind: 'draft' as const, workDraftId: draft.workDraftId, runtimeKey });
          if (!target) return refused();
          if (message.type === 'compose') {
            const identity = target.kind === 'session'
              ? createChatDraftIdentity(runtimeKey, machineSessionOf(nodeId, target.sessionId)?.directory, target.sessionId)
              : createChatDraftIdentity(runtimeKey, draft?.directory, workDraftComposerKey(target.workDraftId));
            if (!identity) return refused();
            usePendingMachineCompose.getState().push(identity, message.payload);
          } else {
            usePendingComposerReferences.getState().push([guestComposerReference(message.payload, pluginIdFromMode(machinePluginMode(nodeId, guestId)))], target);
          }
          return okResult(message.id);
        },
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
  }, [choose, columnId, guestId, invocation, isolated, nodeId, page, pushState]);

  React.useEffect(pushState, [pushState, ready]);

  return { iframeRef, pushState, dialog };
};
