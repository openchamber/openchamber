import * as React from "react";

import { MobileSessionRow } from "@/apps/mobileSidebar/MobileSessionRow";
import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { MobileSidebarActionsProvider, useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useGuestMarksStore } from "@/lib/guests/marks-store";
import { useGuestsStore } from "@/lib/guests/store";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey } from "@/lib/sessionPins";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { applyGlobalBlockingRequestEvents, applyWaitingPageEvent, resetGlobalBlockingRequests } from "@/sync/global-blocking-requests";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { cancelSessionTitleGeneration, runSessionTitleGeneration } from "@/sync/session-title-generation";
import { setSyncRefs } from "@/sync/sync-refs";
import { SyncRuntimeContext, type SyncRuntime } from "@/sync/sync-runtime-context";

import {
  mobileSessionRowColumns,
  mobileSessionRowFixtureGuest,
  mobileSessionRowFixtureMark,
  mobileSessionRowFixtureModel,
  mobileSessionRowFixtureProjects,
  mobileSessionRowStates,
} from "../../../src/ui/mobile-session-row.states";
import { Tagger } from "./tag";

type State = typeof mobileSessionRowStates[number];
const models = new Map(mobileSessionRowStates.map((state) => [state.id, mobileSessionRowFixtureModel(state)]));

function initializeRuntime(): SyncRuntime {
  const runtimeKey = getRuntimeKey();
  const childStores = new ChildStoreManager();
  setSyncRefs(opencodeClient.getSdkClient(), childStores, "");
  useUIStore.setState({ sessionWorkEnabled: true, sessionDoneHintEnabled: true });
  useProjectsStore.setState({ projects: mobileSessionRowFixtureProjects });
  useSessionDisplayStore.setState({ showSubagentSessions: false, pinnedInWork: false });
  useSessionPinnedStore.setState({ ids: new Set() });
  useGlobalSessionsStore.setState({ entityById: new Map() });
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set() });
  useFolderPresenceStore.setState({ missing: new Set() });
  useSessionUIStore.setState({
    currentSessionId: "fixture-current",
    setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id ?? null }); },
    updateSessionTitle: async () => undefined,
  });
  useMobileSidebarRowsStore.setState({ revealedKey: "revealed", renamingKey: "fixture-rename", armedKey: null });
  if (new URLSearchParams(location.search).get("locale") === "ar") useI18nStore.getState().setLocale("ar");
  resetGlobalBlockingRequests();

  const missing = new Set<string>();
  const pinned = new Set<string>();
  const active = new Set<string>();
  const entities = new Map<string, ReturnType<typeof mobileSessionRowFixtureModel>["node"]["session"]>();
  for (const state of mobileSessionRowStates) {
    const row = mobileSessionRowFixtureModel(state);
    const { session, children } = row.node;
    entities.set(session.id, session);
    if (state.gone) missing.add(session.directory);
    const pin = state.pinned ? getPinnedSessionKey(runtimeKey, session.directory, session.id) : null;
    if (pin) pinned.add(pin);
    if (state.activity === "running") active.add(session.id);
    if (state.activity === "generating") {
      void runSessionTitleGeneration({ runtimeKey, directory: session.directory, sessionID: session.id }, (signal) => (
        new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
      ));
    }
    const [child, review] = children;
    const ask = (sessionID: string) => applyGlobalBlockingRequestEvents(session.directory, [{
      type: "permission.asked",
      properties: { id: `permission-${sessionID}`, sessionID, action: "bash", resources: [] },
    }]);
    if (state.request === "permission" || state.request === "both" || state.request === "hidden-and-visible") ask(child.session.id);
    if (state.request === "visible-review" || state.request === "hidden-and-visible" || state.request === "visible-child") ask(review.session.id);
    if (state.request === "form" || state.request === "both") {
      applyWaitingPageEvent({
        type: "openchamber.page-waiting",
        properties: { sessionID: child.session.id, directory: session.directory, page: { id: `page-${state.id}`, title: "Pick a layout" } },
      }, () => session.directory);
    }
    if (state.request === "reconnected") {
      ask(session.id);
      childStores.ensureChild(session.directory, { bootstrap: false }).setState({
        status: "complete", session: [session], requestCoverage: new Set([session.id]),
      });
    }
  }
  useFolderPresenceStore.setState({ runtimeKey, missing });
  useGlobalSessionsStore.setState({ entityById: entities, activeSessions: [...entities.values()] });
  useSessionPinnedStore.setState({ ids: pinned });
  useGlobalSessionStatusStore.setState({ activeSessionIds: active });
  useGuestsStore.setState({ guests: [mobileSessionRowFixtureGuest] });
  useGuestMarksStore.setState({
    guests: [mobileSessionRowFixtureGuest],
    bySession: new Map(mobileSessionRowStates.filter((state) => state.guest).map((state) => [
      mobileSessionRowFixtureModel(state).node.session.id,
      [mobileSessionRowFixtureMark],
    ])),
  });
  // SAFETY: the row's fixture reads the request index and directory stores from this runtime, with no live sync provider.
  return { runtimeKey, childStores } as SyncRuntime;
}

function tagRows(root: HTMLElement) {
  for (const state of mobileSessionRowStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const row = frame?.querySelector("[data-mobile-session-row]");
    const content = row?.querySelector("[data-session-activity]");
    row?.setAttribute("data-testid", state.id);
    const pressTarget = content?.querySelector("button.h-9, button.min-h-9");
    if (state.mode) {
      pressTarget?.parentElement?.setAttribute("data-testid", `${state.id}-content`);
      pressTarget?.setAttribute("data-testid", `${state.id}-content-select`);
    } else {
      pressTarget?.setAttribute("data-testid", `${state.id}-content`);
    }
    content?.querySelector("span[dir=auto].truncate")?.setAttribute("data-testid", `${state.id}-title`);
    content?.querySelector("button[aria-expanded]")?.setAttribute("data-testid", `${state.id}-chevron`);
    content?.querySelector('svg:has(use[href="#oc-server"])')?.setAttribute("data-testid", `${state.id}-machine`);
    content?.querySelector('svg:has(use[href="#oc-code-box"])')?.setAttribute("data-testid", `${state.id}-project`);
    content?.querySelector('svg[role="img"] use[href^="#oc-lead"]')?.parentElement?.setAttribute("data-testid", `${state.id}-lead`);
    content?.querySelector("button[data-pending-request-badge=permission]")?.setAttribute("data-testid", `${state.id}-request-permission`);
    content?.querySelector("button[data-pending-request-badge=form]")?.setAttribute("data-testid", `${state.id}-request-form`);
    content?.querySelector("input")?.setAttribute("data-testid", `${state.id}-rename-input`);
    const swipeControls = row?.firstElementChild?.querySelectorAll("button");
    if (swipeControls?.length) {
      swipeControls[0]?.setAttribute("data-testid", `${state.id}-action-archive`);
      swipeControls[swipeControls.length - 3]?.setAttribute("data-testid", `${state.id}-action-delete`);
      swipeControls[swipeControls.length - 2]?.setAttribute("data-testid", `${state.id}-action-rename`);
      swipeControls[swipeControls.length - 1]?.setAttribute("data-testid", `${state.id}-action-copy`);
    }
  }
}

function Row({ state }: { state: State }) {
  const row = models.get(state.id) ?? mobileSessionRowFixtureModel(state);
  const [expanded, setExpanded] = React.useState(row.expanded);
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width ?? 340 }}>
      <MobileSessionRow row={{ ...row, expanded }} geometry={MOBILE_TREE_GEOMETRY} toggleParent={() => setExpanded(!expanded)} />
    </div>
  );
}

// SAFETY: the fixture's built-in project icon uses the theme context only for custom images.
const theme = {} as React.ContextType<typeof ThemeSystemContext>;
const actions = { close() {}, openProjectEdit() {}, openNewWorktree() {}, requestWorktreeDelete() {}, openId: 1 };

export function MobileSessionRowFixture() {
  const [runtime] = React.useState(initializeRuntime);
  React.useEffect(() => () => cancelSessionTitleGeneration("generating-parent", runtime.runtimeKey), [runtime]);
  return (
    <I18nProvider>
      <ThemeSystemContext.Provider value={theme}>
        <SyncRuntimeContext.Provider value={runtime}>
          <MobileSidebarActionsProvider value={actions}>
            <Tagger apply={tagRows} />
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {mobileSessionRowColumns.map((column) => (
                <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  {column.map((state) => <Row key={state.id} state={state} />)}
                </div>
              ))}
            </div>
          </MobileSidebarActionsProvider>
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
}
