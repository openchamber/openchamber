import { GUEST_REQUEST_TIMEOUT_MS, type HostMessage, type HostReadyContext } from "@openchamber/sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useChatSessionSelection } from "@/components/chat/chatColumnSession";
import { usePanelItem } from "@/components/layout/usePanelItem";
import { useShowTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useEffectiveDirectory, useVisibleDirectory } from "@/hooks/useEffectiveDirectory";
import { useGuestPageDirtyToken } from "@/hooks/useGuestPageDirtyToken";
import { usePageColors } from "@/hooks/usePageColors";
import { useTabletLayout } from "@/lib/device";
import { isGuestActive } from "@/lib/guests/capabilities";
import { buildResolveMessage, guestSessionLifecyclePhase, pushGuestHostState, toGuestSessionSnapshot } from "@/lib/guests/host-bridge";
import { useGuestOauthStore } from "@/lib/guests/oauth-store";
import { canUseGuestPageDirtyGuard } from "@/lib/guests/ready-features";
import { registerGuestResolver, type GuestResolveOutcome } from "@/lib/guests/resolve";
import {
  frameContext,
  frameContextLimit,
  frameSessionFields,
  sameFrameContextReading,
  sameFrameSessionFields,
  selectFrameContextReading,
} from "@/lib/guests/session-usage";
import { createGuestStatusControls } from "@/lib/guests/status-controls";
import { useGuestsStore } from "@/lib/guests/store";
import { useGuestFrameUrl } from "@/lib/guests/useGuestFrameUrl";
import { useGuestTracker } from "@/lib/guests/useGuestTracker";
import { useI18n } from "@/lib/i18n/useI18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { pluginIdFromMode } from "@/lib/surfaces/modes";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useSessionMessagesSelector, useSessionSelector, useSessionStatus } from "@/sync/sync-context";

import { createGuestFrameChannel, framePortsOf, type FramePort, type GuestFrameReceived } from "../../host/guest-frame-channel";
import { guestHostDevice, guestHostFeatures, guestHostTheme } from "./ready-context";
import type { GuestFrameHostInput } from "./use-guest-frame-host";

export function useGuestFrameState(input: GuestFrameHostInput) {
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
  const pageDirtyGuard = canUseGuestPageDirtyGuard({ surface, headless, isPopover: Boolean(popover) });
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
      features: guestHostFeatures({ deviceStorage: Boolean(guest?.storageId) && "indexedDB" in globalThis, statusControls: surface === "status" && Boolean(onStatusControls), pageDirtyGuard, headless }),
      device,
    };
    return context;
  }, [block, connection, currentTheme, device, pageColors, directory, guest?.backgroundEntry, guest?.storageId, headless, item, locale, oauthStatus, onStatusControls, pageDirtyGuard, popover, baseSessionSnapshot, surface]);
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
  const pageDirty = useGuestPageDirtyToken({ enabled: pageDirtyGuard, guestEnabled, guestId, frameKey, src, srcDoc });
  const pageDirtyRef = useRef(pageDirty);
  pageDirtyRef.current = pageDirty;

  useEffect(() => {
    if (guest && !guestEnabled) pageDirtyRef.current.clear();
  }, [guest, guestEnabled]);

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

  return {
    guestIdRef, guestRef, attachedFrame, attachedRef, retiredFrameRef, isActiveRef, backgroundAction, surface, directoryRef,
    onStatusControlsRef, postToGuest, statusControlsRef, readyRef, stopOauthPoll, onRetiredRef, frameDocumentRef, pageDirtyRef,
    fileChannelRef, unregisterResolverRef, resolveWaitersRef, onMessageRef, acknowledgeHandshake, pushHostState, connectFileChannel,
    registerResolver, sendBackgroundAction, headless, themeRef, effectiveDirectoryRef, visibleDirectoryRef, guestEnabledRef,
    translateRef, showTrackerItemRef, onAttachRef, onSessionStartedRef, onDismissRef, sessionIdRef, sessionBusyRef, popover,
    onPopoverClosedRef, oauthPollRef, refreshOauth, setOauthStatus, guestAuthRef, tracker, onResizeRef, blockRef, channel, frameKey,
    guestEnabled, guestEntry, src, srcDoc, statusContextKey, frameStatus, directory, ready, sentSessionRef, sessionSnapshot,
    catalogStatus, guest, mode, currentSessionId, lifecyclePhase, setAttachedFrame, recoverRef, retryFrame,
  };
}

export type GuestFrameState = ReturnType<typeof useGuestFrameState>;
