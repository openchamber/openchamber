import { useLayoutEffect, useState } from "react";

import { SessionNodeItem } from "@/components/session/sidebar/sessions/SessionNodeItem";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { ChildStoreManager } from "@/sync/child-store";
import { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } from "@/sync/global-blocking-requests";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import type { OpenCodeClient, SyncRuntime } from "@/sync/sync-runtime-context";
import { setSyncRefs } from "@/sync/sync-refs";

import { childDirectory, fixtureExpansionKey, fixtureRowProps, rowDirectory, rowID, rowWidth, sessionNodeItemStates } from "../../../src/ui/session-node-item.states";
import type { RowState } from "../../../src/ui/session-node-item.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function Row({ state }: { state: RowState }) {
  const [expanded, setExpanded] = useState("open" in state);
  const [editing, setEditing] = useState<string | null>("editing" in state ? state.id : null);
  const [editingKey, setEditingKey] = useState(editing);
  const [draft, setDraft] = useState<string>(state.title);
  const [menu, setMenu] = useState<string | null>(null);
  return (
    <div data-testid={`${rowID(state)}-frame`} dir={"rtl" in state ? "rtl" : "ltr"} style={{ width: rowWidth(state) }}>
      <SessionNodeItem {...fixtureRowProps(state)} expandedParents={new Set(expanded ? [fixtureExpansionKey(state)] : [])}
        toggleParent={() => setExpanded((previous) => !previous)}
        editingId={editing} editingRowKey={editingKey} editTitle={draft} setEditingId={setEditing} setEditingRowKey={setEditingKey} setEditTitle={setDraft}
        handleSaveEdit={() => setEditing(null)} handleCancelEdit={() => setEditing(null)}
        openSidebarMenuKey={menu} setOpenSidebarMenuKey={setMenu}>
        <span data-testid={`${rowID(state)}-child`}>Run the checks</span>
      </SessionNodeItem>
    </div>
  );
}

export function SessionNodeItemFixture() {
  const [ready, setReady] = useState(false);
  const [runtime] = useState<SyncRuntime>(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "session-node-item-fixture";
    // SAFETY: The row reads the child stores; the fixture does not call an SDK method.
    const sdk = {} as OpenCodeClient;
    return {
      runtimeKey, childStores, sdk,
      messageLoader: new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) }, runtimeKey }),
      currentDirectory: { get: () => rowDirectory, subscribe: () => () => undefined },
    };
  });
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState().projects;
    const showSubagentSessions = useSessionDisplayStore.getState().showSubagentSessions;
    useProjectsStore.setState({ projects: [{ id: "fixture", label: "Fixture", path: rowDirectory }] });
    useSessionDisplayStore.setState({ showSubagentSessions: true });
    setSyncRefs(runtime.sdk, runtime.childStores, "");
    applyGlobalBlockingRequestEvents(childDirectory, [{ type: "permission.asked", properties: { id: "fixture-permission", sessionID: "waiting-child", action: "bash", resources: [] } }]);
    setReady(true);
    return () => {
      resetGlobalBlockingRequests();
      useProjectsStore.setState({ projects });
      useSessionDisplayStore.setState({ showSubagentSessions });
    };
  }, [runtime]);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <div className="flex flex-col items-start gap-3 self-start bg-background p-4 text-foreground">
          {ready ? sessionNodeItemStates.map((state) => <Row key={state.id} state={state} />) : null}
        </div>
        <Tagger apply={(root) => {
          for (const state of sessionNodeItemStates) {
            const id = rowID(state);
            const frame = root.querySelector(`[data-testid="${id}-frame"]`);
            const box = frame?.querySelector("[data-session-row-box]") ?? frame?.firstElementChild;
            box?.setAttribute("data-testid", id);
            box?.querySelector("[data-session-row-main]")?.setAttribute("data-testid", `${id}-main`);
            box?.querySelector('span[role="button"][aria-expanded]')?.setAttribute("data-testid", `${id}-expand`);
            box?.querySelector('input')?.setAttribute("data-testid", `${id}-input`);
            box?.querySelector('[data-pending-request-badge="permission"]')?.setAttribute("data-testid", `${id}-permission`);
          }
        }} />
        <PortalsInFixture />
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
