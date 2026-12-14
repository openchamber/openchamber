import { useLayoutEffect, useMemo, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileSessionList } from "@/apps/mobileSidebar/MobileSessionList";
import { MobileSidebarActionsProvider } from "@/apps/mobileSidebar/mobileSidebarState";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { makeListProps, mobileSessionListStates, noAction, rowModel, type ListState } from "../../../src/ui/mobile-session-list.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://mobile-list.test", fetch: () => new Promise<Response>(() => {}) });
const runtimeKey = "mobile-list-ref";

function tag(root: HTMLElement) {
  for (const state of mobileSessionListStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    for (const row of state.rows) {
      const node = frame?.querySelector(`[data-sidebar-row-key="${row.key}"]`);
      if (row.kind !== "page") node?.setAttribute("data-testid", `${state.id}-${row.key}`);
      if (row.kind === "project-header") {
        node?.querySelector("button[aria-expanded]")?.setAttribute("data-testid", `${state.id}-${row.key}-control-0`);
        node?.querySelector('button[aria-label^="New session"]')?.setAttribute("data-testid", `${state.id}-${row.key}-control-2`);
        continue;
      }
      const controls = [...(node?.querySelectorAll("button, [role='button']") ?? [])];
      controls.forEach((button, index) => button.setAttribute("data-testid", `${state.id}-${row.key}-control-${index}`));
    }
  }
}

function Case({ state }: { state: ListState }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [projectCollapsed, setProjectCollapsed] = useState(false);
  const rows = useMemo(() => state.rows.map((row) => {
    if (row.kind === "activity-header") return { ...row, collapsed: collapsed.has(row.activityKey) };
    if (row.kind === "caption") return { ...row, collapsed: collapsed.has(row.caption) };
    if (row.kind === "project-header") return { ...row, collapsed: projectCollapsed };
    return row;
  }), [collapsed, state.rows, projectCollapsed]);
  const [api] = useState(createWebAPIs);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    return {
      childStores,
      messageLoader: new SessionMessageLoader(childStores, { sdk, runtimeKey }),
      runtimeKey,
      sdk,
      currentDirectory: { get: () => "/work/chamber", subscribe: () => noAction },
    };
  });
  useLayoutEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  const { model, actions, view } = makeListProps(rows, noAction);
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height }}>
      <div data-testid={state.id} className="flex h-full min-h-0 flex-col">
        <RuntimeAPIContext.Provider value={api}>
          <SyncRuntimeContext.Provider value={runtime}>
            <MobileSidebarActionsProvider value={{ close: noAction, openId: 0, openProjectEdit: noAction, openNewWorktree: noAction, requestWorktreeDelete: noAction }}>
              <MobileSessionList
                actions={{ ...actions, toggleProject: () => setProjectCollapsed((current) => !current) }}
                view={view}
                model={{
                  ...model,
                  state: { ...model.state, collapsedActivityKeys: collapsed, setCollapsedActivityKeys: setCollapsed },
                  rowModel: rowModel(rows),
                  emptyState: <span>No sidebar sessions</span>,
                  searchEmptyState: <span>No search results</span>,
                }}
              />
            </MobileSidebarActionsProvider>
          </SyncRuntimeContext.Provider>
        </RuntimeAPIContext.Provider>
      </div>
    </div>
  );
}

export function MobileSessionListFixture() {
  return (
    <LogoProviders>
      <Tagger apply={tag} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        {mobileSessionListStates.map((state) => <Case key={state.id} state={state} />)}
      </div>
    </LogoProviders>
  );
}
