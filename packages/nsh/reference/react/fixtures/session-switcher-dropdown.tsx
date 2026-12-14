import * as React from "react";

import { SessionSwitcherDropdown } from "@/components/session/SessionSwitcherDropdown";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { useBackgroundImagesStore } from "@/sync/background-images";
import { useBackgroundShellsStore } from "@/sync/background-shells";
import { useExtensionWaitsStore } from "@/sync/extension-waits";
import { setSessionParentResolver, useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { usePrWatchStore } from "@/sync/pr-watch";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { setWorkflowRunningSessions } from "@/sync/workflow-activity";

import {
  SWITCHER_BRANCHES, SWITCHER_CHATS_ROOT, SWITCHER_FRAME, SWITCHER_PROJECTS, switcherRecords, switcherSession, switcherStateOf,
} from "../../../src/ui/session-switcher-dropdown.states";

function Fixture({ state }: { state: ReturnType<typeof switcherStateOf> }) {
  const { t } = useI18n();
  return (
    <div style={{ ...SWITCHER_FRAME, width: state.width ?? SWITCHER_FRAME.width, padding: 16, position: "relative" }}>
      <SessionSwitcherDropdown variant={state.variant} align={state.align} scopeProjectId={state.scoped ? "app" : null} recentOnly={state.recentOnly}>
        <button type="button" disabled={state.disabled} data-testid={`${state.id}-trigger`} className="h-8 rounded-md px-3 focus-visible:bg-interactive-hover">
          <span>{t("sessions.sidebar.header.actions.newSession")}</span>
        </button>
      </SessionSwitcherDropdown>
      <div data-testid={`${state.id}-outside`} className="absolute bottom-4 start-4 h-8 w-8" />
    </div>
  );
}

export function SessionSwitcherDropdownFixture() {
  const state = switcherStateOf(new URLSearchParams(window.location.search).get("state"));
  React.useState(() => {
    if (state.locale) useI18nStore.setState({ locale: state.locale, dictionary: arabic });
    if (state.projectless) {
      localStorage.setItem(`oc.chats-roots.v1.${getRuntimeKey()}`, JSON.stringify({
        configured: SWITCHER_CHATS_ROOT, canonicalConfigured: SWITCHER_CHATS_ROOT,
        legacy: SWITCHER_CHATS_ROOT, canonicalLegacy: SWITCHER_CHATS_ROOT,
      }));
    }
    const now = Date.now();
    const records = switcherRecords(state);
    const sessions = records.map((record) => switcherSession(record, now));
    const active = sessions.filter((session) => session.time.archived === undefined);
    const archived = sessions.filter((session) => session.time.archived !== undefined);
    useProjectsStore.setState({ projects: SWITCHER_PROJECTS });
    useGlobalSessionsStore.getState().applySnapshot(active, archived);
    useGlobalSessionsStore.setState({
      loadSessions: async () => ({ activeSessions: active, archivedSessions: archived }),
      refreshRecentSessions: async () => true,
    });
    for (const [directory, current] of SWITCHER_BRANCHES) {
      const store = useGitStore.getState();
      store.setActiveDirectory(directory);
      const dir = useGitStore.getState().directories.get(directory);
      if (dir) useGitStore.setState(({ directories }) => ({
        directories: new Map(directories).set(directory, {
          ...dir, status: { current, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
        }),
      }));
    }
    const ids = (kind: string) => records.filter((record) => record.status?.activity === kind).map(({ id }) => id);
    const waits = (kind: string) => new Map<string, never[]>(ids(kind).map((id) => [id, []]));
    const byId = new Map(sessions.map((session) => [session.id, session]));
    setSessionParentResolver((id) => byId.get(id)?.parentID ?? null);
    useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(ids("running")) });
    setWorkflowRunningSessions(ids("workflow"));
    useBackgroundShellsStore.setState({ sessionIds: new Set(ids("shell")) });
    useBackgroundImagesStore.setState({ sessionIds: new Set(ids("image")) });
    usePrWatchStore.setState({ bySession: waits("pullRequest") });
    useExtensionWaitsStore.setState({ bySession: waits("extensionWait") });
    useSessionDisplayStore.setState({ animatedActivityIndicators: false });
    useSessionUIStore.setState({
      currentSessionId: state.current ?? null,
      newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: state.draft ?? false },
    });
    useUIStore.setState({ isSessionDropdownOpen: state.open ?? true });
    return null;
  });
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      const menu = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
      if (!menu) return;
      menu.querySelector(".overlay-scrollbar-wrapper")?.setAttribute("data-testid", `${state.id}-content`);
      const newItem = menu.querySelector('[data-switcher-item-id="new-session"]');
      const empty = newItem?.nextElementSibling;
      if (empty && !empty.hasAttribute("data-switcher-item-id")) empty.setAttribute("data-testid", `${state.id}-empty`);
      for (const row of menu.querySelectorAll<HTMLElement>("[data-switcher-item-id]")) {
        const rowId = `${state.id}-${row.dataset.switcherItemId}`;
        row.dataset.testid = rowId;
        row.querySelector("[data-switcher-expand]")?.setAttribute("data-testid", `${rowId}-expand`);
        row.querySelector("[data-session-activity-indicator]")?.parentElement?.setAttribute("data-testid", `${rowId}-activity`);
      }
      let portal = menu;
      while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
        portal = portal.parentElement;
      }
      if (portal.parentElement === document.body) fixture.append(portal);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [state.id]);
  return <I18nProvider><Fixture state={state} /></I18nProvider>;
}
