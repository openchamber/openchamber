import { useLayoutEffect, useState } from "react";

import { SessionTabsStrip } from "@/components/layout/SessionTabsStrip";
import { ContextMenuItem } from "@/components/ui/context-menu";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { runSessionTitleGeneration } from "@/sync/session-title-generation";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  SESSION_TABS_ACTIVE_ID,
  SESSION_TABS_ACTIVE_TITLE,
  SESSION_TABS_DIRECTORY,
  SESSION_TABS_PENDING_ID,
  SESSION_TABS_PREVIEW_ID,
  SESSION_TABS_QUESTION_ID,
  SESSION_TABS_RENAMING_ID,
  SESSION_TABS_RUNNING_ID,
  sessionTabsSessions,
  sessionTabsStripStates,
  sessionTabsTabIds,
} from "../../../src/ui/session-tabs-strip.states";
import { Tagger } from "./tag";

let prepared = false;

function prepare() {
  if (prepared) return;
  prepared = true;
  useUIStore.setState({ sessionTabsPerWorkspace: false });
  useGlobalSessionsStore.setState({
    activeSessions: sessionTabsSessions,
    entityById: new Map(sessionTabsSessions.map((entry) => [entry.id, entry])),
    hasLoaded: true,
  });
  useSessionTabsStore.setState({ scope: "global", tabIds: sessionTabsTabIds, previewTabId: SESSION_TABS_PREVIEW_ID });
  useSessionUIStore.setState({ currentSessionId: SESSION_TABS_ACTIVE_ID, currentSessionDirectory: SESSION_TABS_DIRECTORY });
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set([SESSION_TABS_RUNNING_ID]) });
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[SESSION_TABS_PENDING_ID, {
      directory: SESSION_TABS_DIRECTORY,
      permissions: [{ id: "perm_1", sessionID: SESSION_TABS_PENDING_ID, action: "edit", resources: [], save: [] }],
      forms: [],
      pages: [],
    }], [SESSION_TABS_QUESTION_ID, {
      directory: SESSION_TABS_DIRECTORY,
      permissions: [],
      forms: [{ id: "form_1", sessionID: SESSION_TABS_QUESTION_ID, title: "Setup" }],
      pages: [],
    }]]),
  });
  void runSessionTitleGeneration(
    { runtimeKey: getRuntimeKey(), directory: SESSION_TABS_DIRECTORY, sessionID: SESSION_TABS_RENAMING_ID },
    () => new Promise<void>(() => undefined),
  );
}

function makeTag(t: (key: string) => string) {
  return (root: HTMLElement) => {
    for (const { id } of sessionTabsStripStates) {
      const strip = root.querySelector(`[data-testid="${id}-frame"] > [role="tablist"]`);
      if (!strip) continue;
      strip.setAttribute("data-testid", id);
      strip.querySelector(".session-tabs-scroll")?.setAttribute("data-testid", `${id}-scroll`);
      strip.querySelector(`:scope > button[aria-label="${t("sessions.sidebar.header.actions.newSession")}"]`)?.setAttribute("data-testid", `${id}-new`);
      for (const slot of strip.querySelectorAll('.session-tab-slot[role="tab"]')) {
        slot.setAttribute("data-testid", slot.querySelector(".italic") ? `${id}-draft` : `${id}-pending-tab`);
      }
      for (const slot of strip.querySelectorAll("[data-session-tab]")) {
        const tabID = `${id}-tab-${slot.getAttribute("data-session-tab")}`;
        slot.setAttribute("data-testid", tabID);
        const tab = slot.querySelector('[role="tab"]');
        tab?.setAttribute("data-testid", `${tabID}-tab`);
        tab?.querySelector(`button[aria-label="${t("header.sessionTabs.closeTab")}"]`)?.setAttribute("data-testid", `${tabID}-close`);
        tab?.querySelector(":scope > div > div.overflow-hidden")?.setAttribute("data-testid", `${tabID}-title`);
        tab?.querySelector(`[aria-label="${t("sessions.sidebar.session.status.permissionRequired")}"]`)?.setAttribute("data-testid", `${tabID}-pending`);
        tab?.querySelector(`[aria-label="${t("sessions.sidebar.session.status.questionPending")}"]`)?.setAttribute("data-testid", `${tabID}-pending`);
        tab?.querySelector(`[aria-label="${t("sessions.aiRename.generating")}"]`)?.setAttribute("data-testid", `${tabID}-renaming`);
      }
    }
  };
}

function Frames() {
  const { t } = useI18n();
  prepare();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={makeTag(t)} />
      {sessionTabsStripStates.map(({ id, width, direction, suppressActiveTabControls }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: 36, display: "flex", alignItems: "center" }}>
          <SessionTabsStrip
            suppressActiveTabControls={suppressActiveTabControls}
            renderMenu={(args) => <ContextMenuItem onClick={args.closeOtherTabs}>{t("header.sessionTabs.closeTab")}</ContextMenuItem>}
          >
            <span className="block max-w-full text-[0.8125rem] font-medium leading-4">{SESSION_TABS_ACTIVE_TITLE}</span>
          </SessionTabsStrip>
        </div>
      ))}
    </div>
  );
}

export function SessionTabsStripFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    const directory = SESSION_TABS_DIRECTORY;
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <Frames />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
