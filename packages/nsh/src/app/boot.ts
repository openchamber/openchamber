import { effect, untracked } from "nsh";

import { startAppearanceAutoSave } from "@/lib/appearanceAutoSave";
import { startModelPrefsAutoSave } from "@/lib/modelPrefsAutoSave";
import { initializeAppearancePreferences } from "@/lib/persistence";
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { subscribeSessionDraftsSync } from "@/sync/session-drafts-sync";
import { startTypographyWatcher } from "@/lib/typographyWatcher";
import { getFallbackProjectDirectory } from "@/stores/config/projectDefaults";
import { useConfigStore } from "@/stores/useConfigStore";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { status } from "../sources/desktop-data";
import { select } from "../state/bind";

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

// What React's main.tsx and App.tsx start once the app has its server: appearance preferences
// with their autosaves, model preferences, the typography watcher, and the config store
// (providers, agents, defaults), retried with backoff as App.tsx does, and the enterprise policy,
// loaded now and again for each runtime as useEnterprisePolicySync does in App.tsx and MobileApp.tsx.
let booted = false;
export function bootLikeReact(): void {
  activateColdProjectCatalog();
  if (booted) return;
  booted = true;
  void useEnterprisePolicyStore.getState().load();
  // React keeps the saved session drafts in a store fed by this subscription (sync-context); without it
  // NSH knows no drafts at all, so the sidebar cannot list them and the composer shows no "N drafts" chip.
  let stopSessionDrafts = subscribeSessionDraftsSync(getRuntimeKey());
  subscribeRuntimeEndpointChanged(() => {
    const policy = useEnterprisePolicyStore.getState();
    policy.resetForRuntime();
    void policy.load();
    stopSessionDrafts();
    stopSessionDrafts = subscribeSessionDraftsSync(getRuntimeKey());
  });
  void initializeAppearancePreferences()
    .then(() => {
      startAppearanceAutoSave();
      startModelPrefsAutoSave();
      startTypographyWatcher();
    })
    .catch((error: unknown) => console.error("[test build] appearance init failed:", error));
  const initialize = async (attempt: number): Promise<void> => {
    await useConfigStore.getState().initializeApp();
    if (useConfigStore.getState().isInitialized || attempt >= 10) return;
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** attempt, 4000)));
    await initialize(attempt + 1);
  };
  void initialize(0).catch((error: unknown) => console.error("[test build] config init failed:", error));
}
