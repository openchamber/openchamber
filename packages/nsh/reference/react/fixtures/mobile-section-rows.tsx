import { useLayoutEffect, useState } from "react";

import { MobileFolderRow, MobileGroupHeader, MobileProjectHeader, MobileProjectsCaption, MobileStatusRow, MobileZoneHeader } from "@/apps/mobileSidebar/MobileSectionRows";
import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { MobileSidebarActionsProvider, useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { I18nProvider } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { mobileSectionCases, mobileSectionColumns, mobileSectionProject } from "../../../src/ui/mobile-section-rows.states";
import type { MobileSectionState } from "../../../src/ui/mobile-section-rows.states";
import { Tag } from "./tag";

const cases = () => mobileSectionCases(new URLSearchParams(location.search).get("case") ?? undefined);
const actions = { close: () => {}, openProjectEdit: () => {}, openNewWorktree: () => {}, requestWorktreeDelete: () => {}, openId: 0 };
const geometry = MOBILE_TREE_GEOMETRY;

function FixtureRow({ state }: { state: MobileSectionState }) {
  const { row } = state;
  const [collapsed, setCollapsed] = useState("collapsed" in row && row.collapsed);
  const folderCollapsed = useSessionFoldersStore((store) => store.collapsedFolderIds.has(row.kind === "folder-header" ? row.folder.id : ""));
  const toggle = () => setCollapsed((value) => !value);
  const noop = () => {};
  switch (row.kind) {
    case "activity-header": return <MobileZoneHeader row={{ ...row, collapsed }} onToggle={toggle} />;
    case "caption": return <MobileProjectsCaption row={{ ...row, collapsed }} onToggle={toggle} />;
    case "project-header": return (
      <MobileProjectHeader
        row={{ ...row, collapsed }}
        label={row.section.project.label ?? row.section.project.normalizedPath}
        isRepo={state.repo ?? false}
        active={state.active ?? false}
        onToggle={toggle}
        onNewSession={noop}
        onNewLead={noop}
        onRemove={state.removable ? noop : undefined}
      />
    );
    case "group-header": return <MobileGroupHeader row={{ ...row, collapsed }} geometry={geometry} onToggle={toggle} />;
    case "folder-header": return <MobileFolderRow row={{ ...row, collapsed: collapsed !== folderCollapsed }} geometry={geometry} />;
    case "status": return <MobileStatusRow row={row} indent={28} onRetry={noop} onGrantAccess={noop} />;
  }
}

function tagControls(root: HTMLElement) {
  for (const { id, repo, removable, row } of cases()) {
    const node = root.querySelector(`[data-testid="${id}"]`);
    const buttons = node?.querySelectorAll("button");
    if (!buttons) continue;
    let parts: string[] = [];
    if (row.kind === "project-header") parts = [
      ...(removable ? ["remove", "edit"] : []), "toggle", ...(repo ? ["new-worktree"] : []), "new-session",
    ];
    if (row.kind === "status") {
      const review = row.status.state === "trust-paused" && row.status.directory;
      parts = [
        ...(row.status.canGrantAccess ? ["grant"] : []),
        ...(review ? ["review-trust"] : row.status.state === "loading" ? [] : ["retry"]),
      ];
    }
    parts.forEach((part, index) => buttons[index]?.setAttribute("data-testid", `${id}-${part}`));
  }
}

function TagControls() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    let menuID: string | undefined;
    const captureMenuTrigger = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest<HTMLElement>('[data-testid$="-new-session"]');
      if (trigger?.dataset.testid) menuID = trigger.dataset.testid.slice(0, -"-new-session".length);
    };
    const tag = () => {
      tagControls(root);
      if (!menuID) return;
      for (const menu of document.querySelectorAll("[role=menu]")) {
        const items = menu.querySelectorAll("[role=menuitem]");
        items[0]?.setAttribute("data-testid", `${menuID}-menu-new-session`);
        items[1]?.setAttribute("data-testid", `${menuID}-menu-new-lead`);
      }
    };
    const events = ["contextmenu", "keydown", "touchstart"];
    for (const name of events) root.addEventListener(name, captureMenuTrigger, true);
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const name of events) root.removeEventListener(name, captureMenuTrigger, true);
    };
  }, []);
  return null;
}

export function MobileSectionRowsFixture() {
  const [runtime] = useState(() => {
    const states = cases();
    useMobileSidebarRowsStore.setState({
      revealedKey: states.find((state) => state.revealed)?.row.key ?? null,
      armedKey: states.find((state) => state.armed)?.row.key ?? null,
    });
    useProjectsStore.setState({ projects: [mobileSectionProject] });
    useSessionFoldersStore.setState({ collapsedFolderIds: new Set() });
    const nodes = states.flatMap(({ row }) => "collapsedNodes" in row ? row.collapsedNodes ?? [] : []);
    useGlobalSessionsStore.setState({ entityById: new Map(nodes.map(({ session }) => [session.id, session])) });
    useNodesStore.getState().applyMarks(parseNodeMarks([{ id: "0123456789ab", name: "Workshop", state: "complete", reach: "online" }]) ?? []);
    const childStores = new ChildStoreManager();
    const runtimeKey = "mobile-section-rows-fixture";
    return {
      childStores,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      sdk: opencodeClient,
      runtimeKey,
      currentDirectory: { get: () => mobileSectionProject.path, subscribe: () => () => {} },
    };
  });
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <MobileSidebarActionsProvider value={actions}>
          <TagControls />
          <div className="flex items-start text-foreground">
            {mobileSectionColumns(cases()).map((column, index) => (
              <div key={index}>
                {column.map((state) => (
                  <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                    <Tag id={state.id}><FixtureRow state={state} /></Tag>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </MobileSidebarActionsProvider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
