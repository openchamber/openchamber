import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  EMPTY_GUEST_CONNECTION,
  GUEST_REQUEST_TIMEOUT_MS,
  HostRequestError,
  OPENCHAMBER_SDK_API_VERSION,
  OPENCHAMBER_SDK_CHANNEL,
  guestFileScope,
  type HostMessage,
  type HostReadyContext,
  type ResolveResultPayload,
} from "@openchamber/sdk";

import { useShowTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { useChatSessionSelection } from "@/components/chat/chatColumnSession";
import { isForegroundShellStopping } from "@/components/chat/message/parts/foregroundShellStop";
import { openGuestFrameSurface } from "@/components/layout/openGuestFrameSurface";
import { usePanelItem } from "@/components/layout/usePanelItem";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useEffectiveDirectory, useVisibleDirectory } from "@/hooks/useEffectiveDirectory";
import { usePageColors } from "@/hooks/usePageColors";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useTabletLayout } from "@/lib/device";
import { useGuestBadgeStore } from "@/lib/guests/badge-store";
import { guestMay, isGuestActive, NOT_GRANTED_MESSAGE } from "@/lib/guests/capabilities";
import { isGuestFileMessage } from "@/lib/guests/file-editor-channel";
import { guestFileOperation } from "@/lib/guests/files";
import { createGuestFrameSubscriptions } from "@/lib/guests/frame-subscriptions";
import { guestGenerate } from "@/lib/guests/generate";
import { guestGenerateResults, lateGenerateResult, type GenerateOwner } from "@/lib/guests/generate-results";
import {
  answerGuestMessage,
  buildGenerateLateMessage,
  buildResolveMessage,
  buildSessionLifecycleMessage,
  buildSessionMessage,
  guestSessionLifecyclePhase,
  pushGuestHostState,
  toGuestSessionSnapshot,
} from "@/lib/guests/host-bridge";
import { fetchHostLinearIssueGet } from "@/lib/guests/host-linear-request";
import { guestNavigationEffects } from "@/lib/guests/navigation";
import { guestNotifyEffect } from "@/lib/guests/notify";
import {
  AUTHORIZATION_POLL_MS,
  AUTHORIZATION_WATCH_MS,
  disconnectGuestOauth,
  guestAuthorizationCompleted,
  proxyGuestRequest,
  startGuestOauth,
} from "@/lib/guests/oauth";
import { useGuestOauthStore } from "@/lib/guests/oauth-store";
import { guestOpenCodePluginEffects, pushGuestOpenCodePluginOptions } from "@/lib/guests/opencode-plugin-effects";
import { openGuestLink } from "@/lib/guests/open-url";
import { registerGuestResolver, type GuestResolveOutcome } from "@/lib/guests/resolve";
import { loadGuestServiceStatus, proxyPanelServiceRequest } from "@/lib/guests/service";
import { frameContext, frameContextLimit, frameSessionFields, sameFrameContextReading, sameFrameSessionFields, selectFrameContextReading } from "@/lib/guests/session-usage";
import { observeGuestShells, readGuestShellOutput } from "@/lib/guests/shells";
import { guestSessionLinkEffects, promptGuestSession, startGuestSession } from "@/lib/guests/start-session";
import { createGuestStatusControls } from "@/lib/guests/status-controls";
import { guestStorageOperation } from "@/lib/guests/storage";
import { useGuestsStore } from "@/lib/guests/store";
import { getSurfaceViewerId } from "@/lib/guests/surface-viewers";
import { closeGuestTabsEverywhere } from "@/lib/guests/tabs";
import { useGuestFrameUrl } from "@/lib/guests/useGuestFrameUrl";
import { useGuestTracker } from "@/lib/guests/useGuestTracker";
import { openGuestSessionFromFrame } from "@/lib/guests/workspace";
import { guestReadEffects } from "@/lib/guests/workflows-effects";
import { guestWorkspaceEffects } from "@/lib/guests/workspace-effects";
import { useI18n } from "@/lib/i18n/useI18n";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { openExternalUrl } from "@/lib/url";
import { pluginIdFromMode } from "@/lib/surfaces/modes";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useBackgroundShellsStore } from "@/sync/background-shells";
import { useInputStore } from "@/sync/input-store";
import { useSessionMessagesSelector, useSessionSelector, useSessionStatus } from "@/sync/sync-context";

import { createGuestFrameChannel, framePortsOf, type FramePort, type GuestFrameReceived } from "../../host/guest-frame-channel";
import { openGuestPageMessage } from "../../host/guest-frame-page";
import type { PluginPaneProps } from "../../ui/plugin-pane";
import { answerGuestBlock } from "./block-answer";
import { readGuestFrameMessage } from "./read-message";
import { guestHostDevice, guestHostFeatures, guestHostTheme } from "./ready-context";
import { showGuestToast } from "./toast";

export type GuestFrameHostInput = Omit<PluginPaneProps, "frame" | "bridge" | "guestActive" | "testID">;

export type GuestFrameHost = {
  src: string;
  srcDoc: string | undefined;
  instanceKey: string;
  status: "loading" | "ready" | "error";
  retry: () => void;
  guestActive: boolean;
  attach: (send: ((data: string) => void) | null) => void;
  onLoad: () => void;
  onMessage: (data: string) => void;
};

const unsupported = (message: string) => new HostRequestError("UNSUPPORTED", message);

export function useGuestFrameHost(input: GuestFrameHostInput): GuestFrameHost {
  const {
    mode,
    surface = "panel",
    item: itemProp,
    panelOpen = true,
    headless = false,
    backgroundAction,
    onDismiss,
    onAttach,
    onSessionStarted,
    block,
    onResize,
    onStatusControls,
    statusDirectory,
    fileEditor,
    pinnedDirectory, pinnedSessionId,
    popover,
    isActive,
    onPopoverClosed,
  } = input;
  const { t, locale } = useI18n();
  const { currentTheme } = useThemeSystem();
  const effectiveDirectory = useEffectiveDirectory();
  const showTrackerItem = useShowTrackerItem();
  const tablet = useTabletLayout().enabled;
  const { sessionId: selectedSessionId } = useChatSessionSelection();
  const directory = pinnedDirectory ?? (backgroundAction ? backgroundAction.item.directory ?? ""
    : surface === "status" && statusDirectory !== undefined ? statusDirectory ?? "" : effectiveDirectory);
  const statusContextKey = surface === "status" ? directory : null;
  const actionItem = backgroundAction?.item;
  const currentSessionId = actionItem && "sessionId" in actionItem ? actionItem.sessionId : pinnedSessionId ?? selectedSessionId;
  const session = useSessionSelector(currentSessionId, directory || undefined, frameSessionFields, sameFrameSessionFields);
  const sessionStatus = useSessionStatus(currentSessionId ?? "", directory || undefined);
  const contextReading = useSessionMessagesSelector(currentSessionId ?? "", directory || undefined, selectFrameContextReading, sameFrameContextReading);
  const contextLimit = useConfigStore((state) => frameContextLimit(contextReading, selectProvidersForDirectory(state, directory || undefined)));
  const context = useMemo(() => frameContext(contextReading, contextLimit), [contextReading, contextLimit]);
  const guestId = pluginIdFromMode(mode);
  const guest = useGuestsStore((state) => state.guests.find((entry) => entry.id === guestId) ?? null);
  const catalogStatus = useGuestsStore((state) => state.status);
  const guestEnabled = guest ? isGuestActive(guest) : true;
  const oauthStatus = useGuestOauthStore((state) => state.byId[guestId]);
  const setOauthStatus = useGuestOauthStore((state) => state.setStatus);
  const refreshOauth = useGuestOauthStore((state) => state.refresh);
  const tracker = useGuestTracker(guest, guestId, oauthStatus?.connection);
  const connection = tracker.connection;
  const { item: railItem, postItem } = usePanelItem({ guestId, guest, directory, surface, headless, itemProp, panelOpen });
  const item = headless ? null : itemProp !== undefined ? itemProp : railItem;
  const sessionBusy = sessionStatus?.type === "busy" || sessionStatus?.type === "retry";
  const lifecyclePhase = guestSessionLifecyclePhase(sessionStatus);
  const sessionTitle = session?.title ?? (actionItem && "sessionTitle" in actionItem ? actionItem.sessionTitle : undefined);
  const baseSessionSnapshot = useMemo(
    () => toGuestSessionSnapshot(
      currentSessionId
        ? { id: session?.id ?? currentSessionId, title: sessionTitle, busy: sessionBusy, model: session?.model, agent: session?.agent }
        : null,
    ),
    [currentSessionId, session?.agent, session?.id, session?.model, sessionBusy, sessionTitle],
  );
  const sessionTokens = session?.tokens ?? null;
  const sessionSnapshot = useMemo(
    () => (baseSessionSnapshot ? { ...baseSessionSnapshot, context, tokens: sessionTokens } : null),
    [baseSessionSnapshot, context, sessionTokens],
  );

  const pageColors = usePageColors();
  const device = useMemo(() => guestHostDevice(isMobileSurfaceRuntime(), tablet), [tablet]);
  const ready = useMemo<HostReadyContext>(() => {
    const context: HostReadyContext = {
      theme: guestHostTheme(currentTheme, pageColors),
      locale,
      directory: directory || null,
      session: baseSessionSnapshot,
      surface: headless && guest?.backgroundEntry ? "background" : surface,
      block: block?.call,
      connection,
      settings: oauthStatus?.settings ?? {},
      item,
      popover,
      features: guestHostFeatures({ deviceStorage: Boolean(guest?.storageId) && "indexedDB" in globalThis, statusControls: surface === "status" && Boolean(onStatusControls), headless }),
      device,
    };
    return context;
  }, [block, connection, currentTheme, device, pageColors, directory, guest?.backgroundEntry, guest?.storageId, headless, item, locale, oauthStatus, onStatusControls, popover, baseSessionSnapshot, surface]);
  const hostState = useMemo<HostReadyContext>(() => ({ ...ready, session: sessionSnapshot }), [ready, sessionSnapshot]);

  const fileEditorEntry = surface === "file" && fileEditor
    ? guest?.fileEditors?.find((editor) => editor.id === fileEditor.editorId)?.entry ?? null
    : null;
  const approvedOrigins = guest?.capabilities.granted.includes("origins") ? guest.origins ?? [] : [];
  const revision = surface === "file" ? 0 : guest?.revision ?? 0;
  const frameKey = `${guestId}:${guest?.storageId ?? ""}:${guest?.version ?? ""}:rev-${revision}:${guestEnabled}:grants-${guest?.capabilities.granted.join(",") ?? ""}:service-${guest?.service?.granted ? "1" : "0"}:origins-${approvedOrigins.join(",")}:${guest?.entry ?? ""}:${guest?.backgroundEntry ?? ""}:${guest?.statusEntry ?? ""}:${guest?.pageEntry ?? ""}:${guest?.attachEntry ?? ""}:${fileEditorEntry ?? ""}:${block?.entry ?? ""}:popover-${popover?.id ?? ""}`;

  const guestEntry = guest
    ? headless ? guest.backgroundEntry ?? guest.entry ?? null
      : surface === "page" ? guest.pageEntry ?? null
        : surface === "status" ? guest.statusEntry ?? null
        : surface === "block" ? block?.entry ?? null
        : surface === "file" ? fileEditorEntry
        : surface === "dialog" && guest.attachEntry ? guest.attachEntry : guest.entry ?? null
    : null;
  const { src, srcDoc, status: frameStatus, retry: retryFrame, recoverExpiredNavigation, acknowledgeHandshake } = useGuestFrameUrl({
    guestId, entry: guestEntry, instanceKey: frameKey, enabled: guestEnabled, origins: approvedOrigins, reuseDocument: surface === "block" || headless,
  });

  const channel = useMemo(() => createGuestFrameChannel(), []);
  const [attachedFrame, setAttachedFrame] = useState<((data: string) => void) | null>(null);
  const attachedRef = useRef<((data: string) => void) | null>(null);
  const retiredFrameRef = useRef<((data: string) => void) | null>(null);
  const onRetiredRef = useRef<(() => void) | null>(null);
  const onMessageRef = useRef<((received: GuestFrameReceived & { clicked?: boolean }) => void) | null>(null);
  const recoverRef = useRef(recoverExpiredNavigation);
  recoverRef.current = recoverExpiredNavigation;
  const readyRef = useRef(hostState);
  readyRef.current = hostState;
  const postItemRef = useRef(postItem);
  postItemRef.current = postItem;
  const sentSessionRef = useRef<HostReadyContext["session"] | undefined>(undefined);
  const directoryRef = useRef(directory);
  directoryRef.current = directory;
  const themeRef = useRef(currentTheme);
  themeRef.current = currentTheme;
  const effectiveDirectoryRef = useRef(effectiveDirectory);
  effectiveDirectoryRef.current = effectiveDirectory;
  const visibleDirectory = useVisibleDirectory();
  const visibleDirectoryRef = useRef(visibleDirectory);
  visibleDirectoryRef.current = visibleDirectory;
  const showTrackerItemRef = useRef(showTrackerItem);
  showTrackerItemRef.current = showTrackerItem;
  const sessionIdRef = useRef(currentSessionId);
  sessionIdRef.current = currentSessionId;
  const sessionBusyRef = useRef(sessionBusy);
  sessionBusyRef.current = sessionBusy;
  const guestIdRef = useRef(guestId);
  guestIdRef.current = guestId;
  const guestEnabledRef = useRef(guestEnabled);
  guestEnabledRef.current = guestEnabled;
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const onPopoverClosedRef = useRef(onPopoverClosed);
  onPopoverClosedRef.current = onPopoverClosed;
  const guestRef = useRef(guest);
  guestRef.current = guest;
  const guestAuthRef = useRef(guest?.integration?.auth);
  guestAuthRef.current = guest?.integration?.auth;
  const translateRef = useRef(t);
  translateRef.current = t;
  const onAttachRef = useRef(onAttach);
  onAttachRef.current = onAttach;
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onSessionStartedRef = useRef(onSessionStarted);
  onSessionStartedRef.current = onSessionStarted;
  const blockRef = useRef(block);
  blockRef.current = block;
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;
  const onStatusControlsRef = useRef(onStatusControls);
  onStatusControlsRef.current = onStatusControls;
  const statusControlsRef = useRef<ReturnType<typeof createGuestStatusControls> | null>(null);
  const fileChannel = fileEditor?.channel ?? null;
  const fileChannelRef = useRef(fileChannel);
  fileChannelRef.current = fileChannel;
  const oauthPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resolveWaitersRef = useRef(new Map<string, (outcome: GuestResolveOutcome) => void>());
  const resolveIdsRef = useRef(0);
  const frameDocumentRef = useRef(Symbol());

  const stopOauthPoll = useCallback(() => {
    if (oauthPollRef.current != null) {
      clearInterval(oauthPollRef.current);
      oauthPollRef.current = null;
    }
  }, []);

  const postToGuest = useCallback((message: HostMessage, transfer?: readonly FramePort[]) => {
    channel.post(message, transfer);
  }, [channel]);

  const sendBackgroundAction = useCallback(() => {
    const message = backgroundAction?.takeMessage();
    if (message) postToGuest(message);
  }, [backgroundAction, postToGuest]);

  const connectFileChannel = useCallback(() => {
    fileChannelRef.current?.connect(postToGuest);
  }, [postToGuest]);
  useEffect(() => {
    if (!fileChannel) return;
    return () => fileChannel.disconnect();
  }, [fileChannel, frameKey, src, srcDoc]);

  const resolverReadyRef = useRef(false);
  const unregisterResolverRef = useRef<(() => void) | null>(null);
  const registerResolver = useCallback(() => {
    if (resolverReadyRef.current || surface !== "panel" || (!headless && guestRef.current?.backgroundEntry)) return;
    resolverReadyRef.current = true;
    const registeredGuest = guestRef.current;
    const runtimeKey = getRuntimeKey();
    unregisterResolverRef.current = registerGuestResolver(guestIdRef.current, (request) => {
      const currentGuest = useGuestsStore.getState().guests.find((candidate) => candidate.id === registeredGuest?.id);
      if (getRuntimeKey() !== runtimeKey || !currentGuest || !isGuestActive(currentGuest)
        || currentGuest.version !== registeredGuest?.version || currentGuest.entry !== registeredGuest?.entry
        || currentGuest.backgroundEntry !== registeredGuest?.backgroundEntry) {
        return Promise.resolve({ ok: false, reason: "unavailable" });
      }
      return new Promise((resolve) => {
        resolveIdsRef.current += 1;
        const id = `resolve-${resolveIdsRef.current}`;
        const timer = setTimeout(() => {
          resolveWaitersRef.current.delete(id);
          resolve({ ok: false, reason: "timeout" });
        }, GUEST_REQUEST_TIMEOUT_MS);
        resolveWaitersRef.current.set(id, (outcome) => {
          clearTimeout(timer);
          resolveWaitersRef.current.delete(id);
          resolve(outcome);
        });
        postToGuest(buildResolveMessage(id, request.command, request.args));
      });
    });
  }, [headless, postToGuest, surface]);
  useEffect(() => () => {
    unregisterResolverRef.current?.();
    unregisterResolverRef.current = null;
    resolverReadyRef.current = false;
    for (const waiter of resolveWaitersRef.current.values()) waiter({ ok: false, reason: "unavailable" });
    resolveWaitersRef.current.clear();
  }, [frameKey, src, srcDoc]);

  const pushHostState = useCallback(() => {
    const current = readyRef.current;
    pushGuestHostState(postToGuest, current, directoryRef.current || null);
    sentSessionRef.current = current.session;
    postItemRef.current(current.item, frameDocumentRef.current, (message, transfer) => postToGuest(message, framePortsOf(transfer)));
  }, [postToGuest]);

  const hasIntegration = Boolean(guest?.integration);
  const guestRevision = guest?.revision;
  const refreshTracker = tracker.refresh;
  useEffect(() => {
    if (!hasIntegration) return;
    void refreshOauth(guestId);
  }, [guestId, guestRevision, hasIntegration, refreshOauth]);

  useEffect(() => {
    refreshTracker();
  }, [refreshTracker]);

  useEffect(() => {
    const subscriptions = createGuestFrameSubscriptions();
    const { subscribeTo, unsubscribeFrom, clearSubscriptions } = subscriptions;
    let disposed = false;
    const runtimeKey = getRuntimeKey();
    const requestingGuestId = guestIdRef.current;
    const installation = guestRef.current;
    const authorizationSignature = (candidate: typeof installation) => JSON.stringify({
      storageId: candidate?.storageId,
      version: candidate?.version,
      entry: candidate?.entry,
      statusEntry: candidate?.statusEntry,
      pageEntry: candidate?.pageEntry,
      attachEntry: candidate?.attachEntry,
      origins: candidate?.origins ?? [],
      grants: candidate?.capabilities.granted ?? [],
      service: candidate?.service?.granted ?? false,
    });
    const installationAuthorization = authorizationSignature(installation);
    const ownerFrame = attachedFrame;
    const currentGuest = () => useGuestsStore.getState().guests.find((entry) => entry.id === requestingGuestId) ?? null;
    const ownsFrame = () => {
      const catalog = useGuestsStore.getState();
      const current = currentGuest();
      return !disposed && getRuntimeKey() === runtimeKey && catalog.runtimeKey === runtimeKey
        && catalog.status === "ready" && Boolean(current && installation && isGuestActive(current)
          && authorizationSignature(current) === installationAuthorization)
        && attachedRef.current === ownerFrame && (ownerFrame === null || ownerFrame !== retiredFrameRef.current)
        && (!isActiveRef.current || isActiveRef.current())
        && (!backgroundAction || backgroundAction.isActive());
    };
    const statusControls = createGuestStatusControls({
      isActive: () => ownsFrame() && surface === "status",
      getContext: () => directoryRef.current || null,
      onChange: (binding) => onStatusControlsRef.current?.(binding),
      post: (payload) => postToGuest({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "status-control-event", payload }),
    });
    statusControlsRef.current = statusControls;
    const generateOwner = (): GenerateOwner => ({
      runtimeKey,
      guestId: requestingGuestId,
      storageId: installation?.storageId ?? null,
      surface: readyRef.current.surface,
      directory: directoryRef.current || null,
    });
    let stopLateGenerate: (() => void) | null = null;
    const stopLateGenerateListening = () => {
      stopLateGenerate?.();
      stopLateGenerate = null;
    };
    const runtimeUnsubscribe = subscribeRuntimeEndpointWillChange(({ runtimeKey: next, previousRuntimeKey }) => {
      if (next === previousRuntimeKey) return;
      disposed = true;
      statusControls.dispose();
      clearSubscriptions();
      stopOauthPoll();
    });
    const unsubscribeEvents = ownerFrame && subscribeOpenchamberEvents((event) => {
      if (event.type === "guest-plugin-options-changed" && event.guestId === requestingGuestId && ownsFrame()) {
        pushGuestOpenCodePluginOptions({ guestId: requestingGuestId, currentGuest, canDeliver: ownsFrame, postToGuest });
        return;
      }
      if (event.type !== "guest-service-event" || event.guestId !== requestingGuestId || !ownsFrame()) return;
      postToGuest({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "service-event", payload: { topic: event.topic, data: event.data } });
    });
    const requireSessions = () => {
      if (!guestMay(currentGuest(), "sessions")) throw new HostRequestError("NOT_GRANTED", NOT_GRANTED_MESSAGE);
    };
    const requireShells = () => {
      if (!guestMay(currentGuest(), "shells")) throw new HostRequestError("NOT_GRANTED", NOT_GRANTED_MESSAGE);
    };
    const disabled = { ok: false as const, code: "DISABLED" as const, message: "This extension is disabled in Settings → Extensions." };

    onRetiredRef.current = () => {
      retiredFrameRef.current = attachedRef.current;
      disposed = true;
      frameDocumentRef.current = Symbol();
      clearSubscriptions();
      stopLateGenerateListening();
      stopOauthPoll();
      fileChannelRef.current?.disconnect();
      unregisterResolverRef.current?.();
      unregisterResolverRef.current = null;
      for (const waiter of resolveWaitersRef.current.values()) waiter({ ok: false, reason: "unavailable" });
      statusControls.dispose();
    };

    onMessageRef.current = (received) => {
      const frame = attachedRef.current;
      for (const port of received.ports) port.close();
      if (!frame) return;
      const read = readGuestFrameMessage(received, guestIdRef.current);
      if (!read.ok) {
        if (read.reply) postToGuest(read.reply);
        return;
      }
      if (disposed || getRuntimeKey() !== runtimeKey || (backgroundAction && !backgroundAction.isActive())
        || (isActiveRef.current && !isActiveRef.current())) return;
      const message = read.message;
      const activeGuest = currentGuest();
      if (!activeGuest || !isGuestActive(activeGuest)) {
        clearSubscriptions();
        if ("id" in message) postToGuest({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
          type: "result", id: message.id, ok: false, error: "Extension is unavailable.", code: "DISABLED" });
        return;
      }
      if (!ownsFrame()) return;

      if (message.type === "hello") {
        frameDocumentRef.current = Symbol();
        stopLateGenerateListening();
        acknowledgeHandshake();
        clearSubscriptions();
        pushHostState();
        connectFileChannel();
        registerResolver();
        sendBackgroundAction();
        return;
      }

      if (message.type === "action-result") {
        if (message.id === backgroundAction?.id) backgroundAction.complete(message.payload);
        return;
      }

      if (message.type === "generate-late-listen") {
        if (headless) return;
        stopLateGenerateListening();
        stopLateGenerate = guestGenerateResults.listen({
          owner: generateOwner,
          deliver: (result) => {
            if (!ownsFrame() || attachedRef.current !== frame) return false;
            postToGuest(buildGenerateLateMessage(result));
            return true;
          },
        });
        return;
      }

      if (isGuestFileMessage(message)) {
        fileChannelRef.current?.receive(message);
        return;
      }

      const requestOwner = message.type === "generate" && !headless ? generateOwner() : null;
      const requestDocument = frameDocumentRef.current;
      const isCurrentDocument = () => frameDocumentRef.current === requestDocument;

      void answerGuestMessage(message, {
        ...guestWorkspaceEffects({
          requireSessions,
          guestId: () => guestIdRef.current,
          subscriptions,
          ownsFrame,
          mayPostSessions: () => guestMay(guestRef.current, "sessions"),
          post: postToGuest,
          theme: () => ({ variant: themeRef.current.metadata.variant, iconColor: themeRef.current.colors.surface.foreground }),
        }),
        shellsSubscribe: ({ subscriptionId, scope }) => {
          requireShells();
          subscribeTo(subscriptionId, () => observeGuestShells(scope, (snapshot) => {
            if (ownsFrame() && guestMay(guestRef.current, "shells")) postToGuest({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
              type: "shells", payload: { subscriptionId, snapshot } });
          }));
        },
        shellsUnsubscribe: unsubscribeFrom,
        shellOutput: async ({ shellId, cursor, tailBytes }) => {
          requireShells();
          return readGuestShellOutput(shellId, cursor, tailBytes);
        },
        shellStop: async ({ shellId }) => {
          requireShells();
          const shell = useBackgroundShellsStore.getState().byId.get(shellId);
          if (!shell) throw new HostRequestError("NOT_FOUND", "That shell is not running.");
          if (isForegroundShellStopping(shellId)) throw new HostRequestError("HOST_REJECTED", "That shell is already being stopped.");
          const owner = useGlobalSessionsStore.getState().entityById.get(shell.sessionID);
          await opencodeClient.stopBackgroundShells({
            sessionID: shell.sessionID,
            sessionDirectory: owner?.directory ?? shell.directory,
            shells: [{ shellID: shell.id, shellDirectory: shell.directory, command: shell.command }],
          });
          return { stopped: true as const };
        },
        ...guestReadEffects({
          currentGuest, ownsFrame, isCurrentDocument, postToGuest, subscribeTo, unsubscribeFrom, directoryRef, effectiveDirectoryRef, visibleDirectoryRef,
          workflowIdentity: installation?.storageId ? { guestId: requestingGuestId, storageId: installation.storageId } : null,
        }),
        ...guestNotifyEffect(() => ({ guestId: guestIdRef.current, enabled: guestEnabledRef.current, guest: guestRef.current })),
        ...guestOpenCodePluginEffects({ guestId: requestingGuestId, currentGuest }),
        microphoneOpen: async () => {
          if (!guestMay(currentGuest(), "microphone")) throw new HostRequestError("NOT_GRANTED", NOT_GRANTED_MESSAGE);
          throw unsupported("This app cannot open the microphone for an extension.");
        },
        microphoneClose: () => {},
        storage: (request) => guestStorageOperation(requestingGuestId, request,
          installation?.storageId && "indexedDB" in globalThis ? { runtimeKey, storageId: installation.storageId, authorize: ownsFrame } : undefined),
        setStatusControls: (controls) => {
          if (surface !== "status" || !onStatusControlsRef.current) throw unsupported("This frame has no status header.");
          statusControls.set(controls);
        },
        openSession: async (id, messageId) => {
          requireSessions();
          await openGuestSessionFromFrame(id, messageId);
        },
        toast: (request) => {
          if (!guestEnabledRef.current) return;
          showGuestToast(request, guestIdRef.current, translateRef.current);
        },
        openUrl: (url) => openGuestLink(url, directoryRef.current || effectiveDirectoryRef.current || null, !isMobileSurfaceRuntime(), showTrackerItemRef.current, activeGuest),
        openSurface: (surfaceMode, options) => openGuestFrameSurface(surfaceMode, directoryRef.current || effectiveDirectoryRef.current || null, activeGuest, options),
        writeClipboard: async (text) => (await copyTextToClipboard(text)).ok,
        compose: (text, composeMode) => {
          useInputStore.getState().setPendingInputText(text, composeMode);
        },
        attach: (issue) => {
          if (onAttachRef.current) {
            onAttachRef.current(issue);
            return;
          }
          useInputStore.getState().setPendingGuestIssue(issue);
        },
        startSession: async (request) => {
          if (!guestMay(guestRef.current, "sessions") || (request.text && !guestMay(guestRef.current, "prompt"))) {
            return { ok: false, code: "NOT_GRANTED", message: NOT_GRANTED_MESSAGE };
          }
          const started = await startGuestSession({
            extension: activeGuest,
            request,
            directory: directoryRef.current || null,
            t: translateRef.current,
            assertAuthorized: () => {
              requireSessions();
              if (request.text && !guestMay(currentGuest(), "prompt")) throw new HostRequestError("NOT_GRANTED", NOT_GRANTED_MESSAGE);
            },
          });
          if (started?.sessionId && request.navigation === "open") {
            onSessionStartedRef.current?.();
            onDismissRef.current?.();
          }
          return started;
        },
        prompt: (request) => {
          if (request.send && !guestMay(guestRef.current, "prompt")) {
            return Promise.resolve({ ok: false as const, code: "NOT_GRANTED" as const, message: NOT_GRANTED_MESSAGE });
          }
          return promptGuestSession({
            request,
            sessionId: sessionIdRef.current,
            directory: directoryRef.current || null,
            busy: sessionBusyRef.current,
            compose: (text, composeMode) => {
              useInputStore.getState().setPendingInputText(text, composeMode);
            },
            t: translateRef.current,
          });
        },
        ...guestSessionLinkEffects({ extension: activeGuest, sessionId: sessionIdRef.current, directory: directoryRef.current || null, t: translateRef.current }),
        close: () => {
          if (popover) {
            onPopoverClosedRef.current?.({ id: popover.id, reason: "closed" });
            return;
          }
          onDismissRef.current?.();
        },
        oauthStart: async () => {
          if (!guestEnabledRef.current) return false;
          const id = guestIdRef.current;
          const previous = useGuestOauthStore.getState().byId[id]?.connection ?? EMPTY_GUEST_CONNECTION;
          const authorizationUrl = await startGuestOauth(id);
          if (!authorizationUrl || disposed || getRuntimeKey() !== runtimeKey) return false;
          void openExternalUrl(authorizationUrl);
          stopOauthPoll();
          const deadline = Date.now() + AUTHORIZATION_WATCH_MS;
          oauthPollRef.current = setInterval(() => {
            void (async () => {
              if (Date.now() > deadline) {
                stopOauthPoll();
                return;
              }
              const next = await refreshOauth(id);
              if (next && guestAuthorizationCompleted(previous, next.connection)) stopOauthPoll();
            })();
          }, AUTHORIZATION_POLL_MS);
          return true;
        },
        oauthDisconnect: async () => {
          const next = await disconnectGuestOauth(requestingGuestId);
          if (!next || disposed || getRuntimeKey() !== runtimeKey) return false;
          setOauthStatus(requestingGuestId, next);
          return true;
        },
        request: async (request) => {
          if (!guestEnabledRef.current) return disabled;
          const hosted = await fetchHostLinearIssueGet(guestAuthRef.current, request);
          if (hosted !== undefined) {
            if (!hosted) return { ok: false, code: "HOST_REJECTED", message: "Request failed." };
            return { ok: true, result: hosted };
          }
          const result = await proxyGuestRequest(guestIdRef.current, request);
          if (!result.ok) void refreshOauth(guestIdRef.current);
          return result;
        },
        serviceRequest: (request) => {
          if (!guestEnabledRef.current) return Promise.resolve(disabled);
          return proxyPanelServiceRequest(guestIdRef.current, request, getSurfaceViewerId(guestIdRef.current));
        },
        serviceStatus: () => loadGuestServiceStatus(guestIdRef.current),
        trackerRead: tracker.read,
        file: (request) => {
          if (!guestEnabledRef.current) return Promise.resolve(disabled);
          const scope = guestFileScope(request.path);
          if (!guestMay(guestRef.current, scope === "project" ? "files" : "filesystem")) {
            return Promise.resolve({ ok: false as const, code: "NOT_GRANTED" as const, message: NOT_GRANTED_MESSAGE });
          }
          const frameDirectory = directoryRef.current || null;
          if (scope === "project" && !frameDirectory) {
            return Promise.resolve({ ok: false as const, code: "NO_DIRECTORY" as const, message: "No project is open." });
          }
          return guestFileOperation(guestIdRef.current, request, frameDirectory);
        },
        generate: (request) => {
          if (!guestEnabledRef.current) return Promise.resolve(disabled);
          if (!guestMay(guestRef.current, "model")) {
            return Promise.resolve({ ok: false as const, code: "NOT_GRANTED" as const, message: NOT_GRANTED_MESSAGE });
          }
          return guestGenerate(guestIdRef.current, request, directoryRef.current || null, {
            providerID: useConfigStore.getState().currentProviderId || null,
            modelID: useConfigStore.getState().currentModelId || null,
          });
        },
        setBadge: (count) => {
          if (!guestEnabledRef.current) return;
          useGuestBadgeStore.getState().setBadge(guestIdRef.current, count);
        },
        ...guestNavigationEffects(() => directoryRef.current || null, { guestId: requestingGuestId, holds: subscriptions.holds, supported: () => false, clicked: () => false }),
        resize: (height) => {
          onResizeRef.current?.(height);
        },
        answerBlock: (text) => answerGuestBlock(blockRef.current, received.clicked, text),
        resolveResult: (id, payload: ResolveResultPayload) => {
          const waiter = resolveWaitersRef.current.get(id);
          if (!waiter) return;
          if ("error" in payload) {
            waiter({ ok: false, reason: "error", message: payload.error });
            return;
          }
          waiter({ ok: true, item: payload.item });
        },
      }).then((reply) => {
        if (!reply) return;
        const deliverable = ownsFrame() && frame === attachedRef.current && isCurrentDocument();
        if (message.type === "generate" && requestOwner && !deliverable) {
          const late = lateGenerateResult(message.payload, reply);
          if (late) guestGenerateResults.keep(requestOwner, late);
          return;
        }
        if (deliverable) postToGuest(reply);
      });
    };

    return () => {
      disposed = true;
      onMessageRef.current = null;
      onRetiredRef.current = null;
      statusControls.dispose();
      if (statusControlsRef.current === statusControls) statusControlsRef.current = null;
      clearSubscriptions();
      stopLateGenerateListening();
      runtimeUnsubscribe();
      unsubscribeEvents?.();
    };
  }, [acknowledgeHandshake, attachedFrame, backgroundAction, channel, connectFileChannel, frameKey, guestEnabled, guestEntry, headless, popover, postToGuest, pushHostState, refreshOauth, registerResolver, sendBackgroundAction, setOauthStatus, src, srcDoc, stopOauthPoll, surface, tracker.read]);
  useLayoutEffect(() => {
    statusControlsRef.current?.retire();
  }, [statusContextKey]);

  useEffect(() => {
    if (backgroundAction && (frameStatus === "error" || !guestEnabled)) backgroundAction.complete({ ok: false, reason: "unavailable" });
  }, [backgroundAction, frameStatus, guestEnabled]);

  const backgroundMountedRef = useRef(false);
  useEffect(() => {
    backgroundMountedRef.current = true;
    return () => {
      backgroundMountedRef.current = false;
      queueMicrotask(() => {
        if (!backgroundMountedRef.current) backgroundAction?.complete({ ok: false, reason: "unavailable" });
      });
    };
  }, [backgroundAction]);

  useEffect(() => () => stopOauthPoll(), [frameKey, stopOauthPoll]);

  const pushedReadyRef = useRef<{ ready: HostReadyContext; directory: typeof directory } | null>(null);
  useEffect(() => {
    const pushed = pushedReadyRef.current;
    if (pushed?.ready !== ready || pushed.directory !== directory) {
      pushedReadyRef.current = { ready, directory };
      pushHostState();
    } else if (sentSessionRef.current !== sessionSnapshot) {
      sentSessionRef.current = sessionSnapshot;
      postToGuest(buildSessionMessage(sessionSnapshot));
    }
  }, [pushHostState, postToGuest, ready, directory, sessionSnapshot]);

  useEffect(() => {
    if (headless || surface === "status" || surface === "file" || surface === "popover" || surface === "block" || surface === "page" || catalogStatus !== "ready" || guest?.entry) return;
    closeGuestTabsEverywhere(mode);
  }, [catalogStatus, guest?.entry, headless, mode, surface]);

  useEffect(() => {
    if (!currentSessionId || !lifecyclePhase) return;
    postToGuest(buildSessionLifecycleMessage({ sessionId: currentSessionId, phase: lifecyclePhase }));
  }, [currentSessionId, lifecyclePhase, postToGuest]);

  useEffect(() => () => channel.attach(null), [channel]);

  const attach = useCallback((send: ((data: string) => void) | null) => {
    if (attachedRef.current === send) return;
    attachedRef.current = send;
    channel.attach(send);
    if (send) setAttachedFrame(() => send);
  }, [channel]);

  const onLoad = useCallback(() => {
    if (recoverRef.current()) return;
    pushHostState();
    connectFileChannel();
    registerResolver();
    sendBackgroundAction();
  }, [connectFileChannel, pushHostState, registerResolver, sendBackgroundAction]);

  const onMessage = useCallback((data: string) => {
    const opened = openGuestPageMessage(channel.receive(data), { srcDoc });
    if (opened === "retired") onRetiredRef.current?.();
    else if (opened) onMessageRef.current?.(opened);
  }, [channel, srcDoc]);

  return useMemo(
    () => ({ src, srcDoc, instanceKey: frameKey, status: frameStatus, retry: retryFrame, guestActive: guestEnabled, attach, onLoad, onMessage }),
    [attach, frameKey, frameStatus, guestEnabled, onLoad, onMessage, retryFrame, src, srcDoc],
  );
}
