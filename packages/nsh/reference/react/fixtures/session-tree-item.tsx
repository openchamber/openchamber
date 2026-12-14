import * as React from "react";
import { OpenCode } from "@opencode/client";

import { SessionTreeItem } from "@/components/session/sidebar/sessions/SessionTreeItem";
import type { SessionTreeItemProps } from "@/components/session/sidebar/sessions/SessionTreeItem";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { child, DIRECTORY, SESSION_TREE, treeState } from "../../../src/ui/session-tree-item.states";
import { Tagger } from "./tag";

const state = treeState(new URLSearchParams(location.search).get("unit"));
const expansionKey = `project:${state.archived ? "archived" : "active"}:${state.node.session.id}`;
const sdk = OpenCode.make({ baseUrl: "https://session-tree-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const noop = () => undefined;

function Tree() {
  const { t } = useI18n();
  const [container, setContainer] = React.useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = React.useState(new Set(state.expanded ? [expansionKey] : []));
  const [editing, setEditing] = React.useState<string | null>(state.editing ? state.node.session.id : null);
  const [editingRow, setEditingRow] = React.useState<string | null>(state.editing ? expansionKey : null);
  const [title, setTitle] = React.useState(state.node.session.title);
  const [menu, setMenu] = React.useState<string | null>(null);
  const [duplicate, setDuplicate] = React.useState(state.duplicate === true);
  React.useEffect(() => {
    if (!state.duplicate) return;
    const toggle = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      setDuplicate((previous) => !previous);
    };
    window.addEventListener("keydown", toggle, { capture: true });
    return () => window.removeEventListener("keydown", toggle, { capture: true });
  }, []);
  const props: SessionTreeItemProps = {
    node: state.node, groupDirectory: state.node.session.directory, projectId: "tree-fixture",
    pinnedSessionIds: new Set(state.duplicate ? [state.node.session.id] : []), detailed: state.detailed, archivedBucket: state.archived,
    alwaysShowActions: true, mobileVariant: state.mobile || state.duplicate === true, allowReselect: false,
    expandedParents: expanded, editingId: editing, editingRowKey: editingRow, editTitle: title, openSidebarMenuKey: menu,
    setEditingId: setEditing, setEditingRowKey: setEditingRow, setEditTitle: setTitle, setOpenSidebarMenuKey: setMenu,
    toggleParent: (key) => setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    }),
    startFolderRename: noop,
    startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
    renderChildren: !state.omitChildren,
  };
  const tag = React.useCallback((root: HTMLElement) => {
    const mark = (box: Element | null | undefined, id: string) => {
      box?.setAttribute("data-testid", id);
      box?.querySelector("[data-session-row-main]")?.setAttribute("data-testid", `${id}-main`);
      box?.querySelector('[role="button"][aria-expanded],button[aria-expanded]')?.setAttribute("data-testid", `${id}-expand`);
      box?.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
      const archive = t("sessions.sidebar.bulkActions.archive");
      [...(box?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === archive)?.setAttribute("data-testid", `${id}-archive`);
    };
    const list = root.querySelector("[data-tree-main]");
    const pin = root.querySelector("[data-tree-pinned]");
    mark(list?.querySelector("[data-session-row-box]") ?? list?.firstElementChild, SESSION_TREE);
    mark(list?.querySelector(`[data-session-row="${child.session.id}"]`), `${SESSION_TREE}-${child.session.id}`);
    mark(pin?.querySelector("[data-session-row-box]"), `${SESSION_TREE}-pinned`);
    root.querySelector('[role="dialog"]')?.setAttribute("data-testid", `${SESSION_TREE}-confirm`);
  }, [t]);
  return (
    <div ref={setContainer} className="flex flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 360, minHeight: 100 }}>
      <Tagger apply={tag} />
      {container ? <OverlayContainerContext.Provider value={container}>
        <div className="contents" data-tree-main=""><SessionTreeItem {...props} /></div>
        {duplicate ? <div className="contents" data-tree-pinned=""><SessionTreeItem {...props} rowKey="pinned" renderContext="mixed-compact" repeat mobileVariant={false} /></div> : null}
      </OverlayContainerContext.Provider> : null}
    </div>
  );
}

export function SessionTreeItemFixture() {
  const [ready, setReady] = React.useState(false);
  const [apis] = React.useState(createWebAPIs);
  React.useLayoutEffect(() => {
    const projects = useProjectsStore.getState().projects;
    const previous = useSessionDisplayStore.getState().showSubagentSessions;
    const showDeletionDialog = useUIStore.getState().showDeletionDialog;
    useProjectsStore.setState({ projects: [{ id: "tree-fixture", label: "Fixture", path: DIRECTORY }] });
    useSessionDisplayStore.setState({ showSubagentSessions: !state.hideSubagents });
    useUIStore.setState({ showDeletionDialog: true });
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      useProjectsStore.setState({ projects });
      useSessionDisplayStore.setState({ showSubagentSessions: previous });
      useUIStore.setState({ showDeletionDialog });
    };
  }, []);
  return ready ? <RuntimeAPIContext.Provider value={apis}><SyncProvider sdk={sdk} directory={DIRECTORY}><I18nProvider><TooltipProvider><Tree /></TooltipProvider></I18nProvider></SyncProvider></RuntimeAPIContext.Provider> : null;
}
