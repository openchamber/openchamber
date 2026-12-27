import { effect, signal, untracked } from "nsh";

import { startDiagnosticCapture } from "@/lib/diagnostics/capture";
import { subscribeNodeToolView } from "@/lib/nodeToolView";
import { startAppearanceAutoSave } from "@/lib/appearanceAutoSave";
import { startModelPrefsAutoSave } from "@/lib/modelPrefsAutoSave";
import { initializeAppearancePreferences } from "@/lib/persistence";
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { subscribeAutoReviewSync } from "@/sync/auto-review-sync";
import { resetExtensionWaitsForRuntimeSwitch } from "@/sync/extension-waits";
import { subscribeExtensionWaitsSync } from "@/sync/extension-waits-sync";
import { subscribeLaterPagesSync } from "@/sync/later-pages-sync";
import { subscribeMessageQueueSync } from "@/sync/message-queue-sync";
import { resetPrWatchesForRuntimeSwitch } from "@/sync/pr-watch";
import { subscribePrWatchSync } from "@/sync/pr-watch-sync";
import { subscribeSessionAdmission } from "@/sync/session-admission";
import { subscribeSessionDraftsSync } from "@/sync/session-drafts-sync";
import { subscribeSessionWarmingSync } from "@/sync/session-warming-sync";
import { subscribeSessionFoldersSync } from "@/sync/session-folders-sync";
import { subscribeSessionTodosSync } from "@/sync/session-todos-sync";
import { subscribeSpaceCatalogs } from "@/sync/space-catalog-sync";
import { subscribeSpaceSessionProject } from "@/sync/space-session-project";
import { startTypographyWatcher } from "@/lib/typographyWatcher";
import { getFallbackProjectDirectory } from "@/stores/config/projectDefaults";
import { isAutoReviewAvailable, useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { askDirectlyFromNow } from "../host/fetch";
import { webContextWindowOwner } from "../host/web-context-window";
import { status } from "../sources/desktop-data";
import { select } from "../state/bind";
import { loadReplyUiBlockRenderer } from "../ui/reply-ui-block-renderer";
import type { AppSyncsKind } from "./app-syncs";
import { subscribeCatalogEvents } from "./catalog-events";
import { initializeWithRetries } from "./connection/startup-initialization";
import { subscribeControlStream } from "./control-stream-events";
import { loadSurface } from "./load-surface";

function activateColdProjectCatalog(): void {
  const sameRuntime = captureRuntimeInstance();
  const catalog = select(useConfigStore, (state) => {
    if (!state.isInitialized || !state.isConnected) return "initializing";
    return state.providersLoaded || state.agentsLoaded ? "loaded" : "unscoped";
  });
  const selectedDirectory = select(useSessionUIStore, ({ currentSessionId, currentSessionDirectory, newSessionDraft }) => {
    if (currentSessionId) return currentSessionDirectory;
    if (!newSessionDraft.open) return undefined;
    // A Chats draft owns its catalog even while its root is resolving.
    return newSessionDraft.target === "chat" ? null : newSessionDraft.directoryOverride ?? undefined;
  });
  const fallbackProject = select(useProjectsStore, getFallbackProjectDirectory);
  let settled = false;
  effect(() => {
    if (settled || !sameRuntime() || catalog() === "initializing") return;
    if (catalog() === "loaded") {
      settled = true;
      return;
    }
    const selected = selectedDirectory();
    if (selected === null) return;
    const directory = selected || status().project || fallbackProject();
    if (!directory) return;
    settled = true;
    // The shared bootstrap may finish with no directory before NSH applies its project settings
    // or restores a session. Continue through the same scoped activation as a normal selection.
    untracked(() => void useConfigStore.getState().activateDirectory(directory).catch((error: unknown) => {
      console.error("[test build] project catalog activation failed:", error);
    }));
  });
}

function subscribeServerState(): () => void {
  const runtimeKey = getRuntimeKey();
  const stops = [
    subscribeSessionDraftsSync(runtimeKey),
    subscribeMessageQueueSync(runtimeKey),
    subscribeSessionAdmission(),
    subscribeAutoReviewSync(runtimeKey),
    subscribePrWatchSync(runtimeKey),
    subscribeExtensionWaitsSync(runtimeKey),
    subscribeLaterPagesSync(runtimeKey),
    subscribeSessionWarmingSync(runtimeKey),
    subscribeSessionTodosSync(runtimeKey),
    subscribeSpaceCatalogs(runtimeKey),
    subscribeSpaceSessionProject(runtimeKey),
  ];
  if (isAutoReviewAvailable()) void useAutoReviewStore.getState().hydrate().catch(() => undefined);
  return () => stops.forEach((stop) => stop());
}

function subscribeServerStateAfterChat(opensRequests: boolean): () => void {
  const runtimeKey = getRuntimeKey();
  const stops = [
    subscribeSessionFoldersSync(runtimeKey),
    subscribeControlStream(runtimeKey),
    ...(opensRequests ? [subscribeNodeToolView()] : []),
  ];
  return () => stops.forEach((stop) => stop());
}

// What React's main.tsx and App.tsx start once the app has its server: appearance preferences
// with their autosaves, model preferences, the typography watcher, and the config store
// (providers, agents, defaults), retried with backoff as App.tsx does, and the enterprise policy,
// loaded now and again for each runtime as useEnterprisePolicySync does in App.tsx and MobileApp.tsx.
const NO_CHAT_FALLBACK_MS = 5_000;
let booted = false;
let stopAfterChat: (() => void) | null = null;
export function bootLikeReact(kind: AppSyncsKind): () => void {
  activateColdProjectCatalog();
  const chatShown = signal(false);
  const startAfterChat = () => subscribeServerStateAfterChat(kind !== "panel" || webContextWindowOwner() !== null);
  const markChatShown = () => chatShown.set(true);
  effect(() => {
    const timer = setTimeout(markChatShown, NO_CHAT_FALLBACK_MS);
    return () => clearTimeout(timer);
  });
  const runtimeEpoch = signal(0);
  effect(() => subscribeRuntimeEndpointChanged(() => runtimeEpoch.update((count) => count + 1)));
  const appSyncs = loadSurface(chatShown, () => import("./app-syncs"));
  effect(() => appSyncs()?.startAppSyncs(kind, runtimeEpoch));
  effect(() => {
    if (!chatShown()) return;
    askDirectlyFromNow();
    loadReplyUiBlockRenderer();
    stopAfterChat ??= untracked(startAfterChat);
  });
  if (!booted || !useConfigStore.getState().isInitialized) void initializeWithRetries();
  subscribeCatalogEvents();
  if (booted) return markChatShown;
  booted = true;
  useGitIdentitiesStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  if (kind === "app") startDiagnosticCapture();
  void useEnterprisePolicyStore.getState().load();
  let stopServerState = subscribeServerState();
  subscribeRuntimeEndpointChanged(() => {
    void initializeWithRetries();
    const policy = useEnterprisePolicyStore.getState();
    policy.resetForRuntime();
    void policy.load();
    stopServerState();
    // Revisions count per server. Kept from the last one, they make these stores refuse the new server's data.
    useAutoReviewStore.getState().resetForRuntimeSwitch();
    useGitIdentitiesStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    resetPrWatchesForRuntimeSwitch();
    resetExtensionWaitsForRuntimeSwitch();
    stopServerState = subscribeServerState();
    if (stopAfterChat) {
      stopAfterChat();
      stopAfterChat = startAfterChat();
    }
  });
  void initializeAppearancePreferences()
    .then(() => {
      startAppearanceAutoSave();
      startModelPrefsAutoSave();
      startTypographyWatcher();
    })
    .catch((error: unknown) => console.error("[test build] appearance init failed:", error));
  return markChatShown;
}
