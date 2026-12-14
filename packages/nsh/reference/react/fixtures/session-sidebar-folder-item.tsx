import * as React from "react";

import { SessionSidebarFolderItem } from "@/components/session/sidebar/folders/SessionSidebarFolderItem";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import type { PendingBlockingRequests } from "@/sync/global-blocking-requests";
import { replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import {
  folderActivitySteps,
  sessionSidebarFolderFixtureData,
  sessionSidebarFolderItemStates,
  sessionSidebarFolderItemUnit,
} from "../../../src/ui/session-sidebar-folder-item.states";
import type { SessionSidebarFolderItemState } from "../../../src/ui/session-sidebar-folder-item.states";

function seedStores(states: readonly SessionSidebarFolderItemState[]) {
  const previousSessions = useGlobalSessionsStore.getState();
  const previousStatus = useGlobalSessionStatusStore.getState();
  const previousBlocking = useGlobalBlockingRequestsStore.getState();
  const { animatedActivityIndicators } = useSessionDisplayStore.getState();
  const sessions: Session[] = [];
  const statuses: Parameters<typeof replaceGlobalSessionStatusById>[0] = new Map();
  const blocking = new Map<string, PendingBlockingRequests>();
  for (const state of states) {
    if (!state.activity) continue;
    const { parent, child } = sessionSidebarFolderFixtureData(state);
    const parentFinished = state.activity === "parent-unread" || state.activity === "parent-failed";
    sessions.push(
      parentFinished ? {
        ...parent,
        outcome: state.activity === "parent-failed" ? "failed" : "succeeded",
        time: { ...parent.time, updated: 3, idle: 3 },
      } : parent,
      state.activity === "child-finished" ? { ...child, time: { ...child.time, updated: 2, idle: 2 } } : child,
    );
    if (state.activity === "child-busy") {
      statuses.set(child.id, { status: { type: "busy" }, directory: "/repo" });
    }
    if (state.activity === "child-permission" || state.activity === "child-form") {
      blocking.set(child.id, {
        directory: "/repo",
        permissions: state.activity === "child-permission"
          ? [{ id: "permission", sessionID: child.id, action: "read", resources: ["/repo"], save: [] }]
          : [],
        forms: state.activity === "child-form" ? [{ id: "form", sessionID: child.id, title: "Choose a plan" }] : [],
        pages: [],
      });
    }
  }
  useGlobalSessionsStore.getState().applySnapshot(sessions, []);
  replaceGlobalSessionStatusById(statuses);
  useGlobalBlockingRequestsStore.setState({ bySession: blocking });
  useSessionDisplayStore.setState({ animatedActivityIndicators: false });
  return () => {
    useGlobalBlockingRequestsStore.setState(previousBlocking);
    useGlobalSessionStatusStore.setState(previousStatus);
    useGlobalSessionsStore.setState(previousSessions);
    useSessionDisplayStore.setState({ animatedActivityIndicators });
  };
}

function FolderFrame({ state, advanceActivity }: { state: SessionSidebarFolderItemState; advanceActivity?: () => void }) {
  const { id, props, width, direction, body, newSession } = state;
  const { t } = useI18n();
  const data = React.useMemo(() => sessionSidebarFolderFixtureData(state), [state]);
  const [collapsed, setCollapsed] = React.useState(props.isCollapsed);
  const [name, setName] = React.useState(data.folder.name);
  const [renaming, setRenaming] = React.useState(props.isRenaming ?? false);
  const [draft, setDraft] = React.useState(props.renameDraft ?? "");
  const frame = React.useRef<HTMLDivElement>(null);
  const folderName = { folderName: name };

  React.useLayoutEffect(() => {
    const tag = (element: Element | null | undefined, suffix?: string) =>
      element?.setAttribute("data-testid", suffix ? `${id}-${suffix}` : id);
    const apply = () => {
      const folder = frame.current?.firstElementChild;
      const header = folder?.firstElementChild;
      if (!header) return;
      tag(folder);
      tag(header, "toggle");
      const title = header.querySelector("span.truncate");
      tag(title, "title");
      tag(header.querySelector("input"), "rename-input");
      tag(header.querySelector('form button[type="submit"]'), "rename-save");
      tag(header.querySelector('form button[type="button"]'), "rename-cancel");
      for (const [part, label] of [
        ["new", t("sessions.sidebar.folderItem.newSessionAria", folderName)],
        ["rename", t("sessions.sidebar.folderItem.renameAria", folderName)],
        ["delete", t(props.archivedBucket ? "sessions.sidebar.folderItem.deleteArchivedInFolderAria" : "sessions.sidebar.folderItem.deleteFolderAria", folderName)],
      ]) {
        tag([...header.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === label), part);
      }
      const description = title?.getAttribute("aria-describedby");
      const tooltip = description ? document.getElementById(description) : null;
      if (!tooltip) return;
      tag(tooltip, "tooltip");
      let portal = tooltip;
      while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement.id !== "fixture") {
        portal = portal.parentElement;
      }
      if (portal.parentElement === document.body) document.getElementById("fixture")?.append(portal);
    };
    const observer = new MutationObserver(apply);
    apply();
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    return () => observer.disconnect();
  }, [id, name, props.archivedBucket, t]);

  const bodyStyle = { fontSize: 13, lineHeight: "20px" };
  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <SessionSidebarFolderItem
        {...props}
        folder={{ ...data.folder, name }}
        displayName={props.archivedBucket ? t("sessions.sidebar.grouping.archived") : undefined}
        sessions={data.sessions}
        activityNodes={data.activityNodes}
        isCollapsed={collapsed}
        isRenaming={renaming}
        renameDraft={draft}
        onToggle={() => setCollapsed((value) => !value)}
        onRename={setName}
        onRenameDraftChange={setDraft}
        onRenameSave={() => setRenaming(false)}
        onRenameCancel={() => setRenaming(false)}
        onNewSession={newSession ? () => undefined : undefined}
        onDelete={() => undefined}
        subFolderItems={body === "subfolder" || body === "both"
          ? <div data-testid={`${id}-subfolder`} style={bodyStyle}>Release plans</div>
          : undefined}
      >
        <div data-testid={`${id}-session`} style={bodyStyle}>Child session</div>
      </SessionSidebarFolderItem>
      {advanceActivity ? (
        <button type="button" data-testid={`${id}-advance`} style={{ ...bodyStyle, height: 28 }} onClick={advanceActivity}>
          Advance activity
        </button>
      ) : null}
    </div>
  );
}

export function SessionSidebarFolderItemFixture() {
  const requested = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  const selected = sessionSidebarFolderItemStates.find(({ id }) => id === requested);
  const states = React.useMemo(() => selected ? [selected] : sessionSidebarFolderItemStates, [selected]);
  const [activityStep, setActivityStep] = React.useState(0);
  React.useLayoutEffect(() => {
    const resetStores = seedStores(states.map((state) => state.activity === "child-busy"
      ? { ...state, ...folderActivitySteps[activityStep] }
      : state));
    return resetStores;
  }, [activityStep, states]);
  React.useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    if (selected?.id === `${sessionSidebarFolderItemUnit}-rtl`) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    return () => useI18nStore.setState({ locale, dictionary });
  }, [selected]);

  const advanceActivity = () => setActivityStep((step) => Math.min(step + 1, folderActivitySteps.length - 1));

  return (
    <I18nProvider>
      <TooltipProvider>
        <div className="bg-background text-foreground" style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: "48px 16px 16px" }}>
          {states.map((state) => (
            <FolderFrame key={state.id} state={state} advanceActivity={state.activity === "child-busy" ? advanceActivity : undefined} />
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
