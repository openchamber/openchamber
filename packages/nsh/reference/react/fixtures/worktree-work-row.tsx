import * as React from "react";

import { WorktreeWorkRow } from "@/components/session/sidebar/works/WorktreeWorkRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EMPTY_GUEST_MARK_INDEX } from "@/lib/guests/marks";
import { useGuestMarksStore } from "@/lib/guests/marks-store";
import { formatMessage, I18nProvider, useI18nStore, type I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import { clearWorktreeRemoval, markWorktreeRemoving } from "@/lib/worktrees/worktreeRemovalState";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { guestEntries, guests, machine, machineBranch, markedGroup, project, scopes, worktreeWorkRowExtraStates, worktreeWorkRowStates, type WorktreeWorkRowFixtureState } from "../../../src/ui/worktree-work-row.states";

const noop = () => undefined;

function tag(root: HTMLElement, states: readonly WorktreeWorkRowFixtureState[]) {
  const msg = (key: I18nKey, params?: Record<string, string>) => formatMessage(useI18nStore.getState().dictionary, key, params);
  for (const state of states) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"]`)?.lastElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    const box = row.firstElementChild;
    box?.setAttribute("data-testid", `${state.id}-box`);
    const open = box?.querySelector('[role="button"][tabindex="0"][aria-label]:not([aria-expanded])');
    open?.setAttribute("data-testid", `${state.id}-open`);
    box?.querySelector('span[role="button"][aria-expanded]')?.setAttribute("data-testid", `${state.id}-toggle`);
    const actions = box?.lastElementChild;
    actions?.setAttribute("data-testid", `${state.id}-actions`);
    const menu = actions?.querySelector('button[aria-haspopup="menu"]');
    menu?.setAttribute("data-testid", `${state.id}-menu-trigger`);
    const rename = open?.querySelector("form");
    rename?.setAttribute("data-testid", `${state.id}-rename`);
    rename?.querySelector("input")?.setAttribute("data-testid", `${state.id}-rename-input`);
    rename?.querySelector('button[type="submit"]')?.setAttribute("data-testid", `${state.id}-rename-save`);
    rename?.querySelector('button[type="button"]')?.setAttribute("data-testid", `${state.id}-rename-cancel`);
    const track = [...(actions?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === msg("sessions.sidebar.session.work.track"));
    track?.setAttribute("data-testid", `${state.id}-track`);
    const newChat = [...(actions?.querySelectorAll("button") ?? [])].find((button) =>
      button.getAttribute("aria-label") === msg("sessions.sidebar.group.actions.newDraftInGroupAria", { label: state.group.worktree?.title ?? state.group.label }));
    newChat?.setAttribute("data-testid", `${state.id}-new-chat`);
    const menuId = menu?.getAttribute("aria-controls");
    const popup = menuId ? document.getElementById(menuId) : null;
    for (const [part, key] of [["rename", "sessions.sidebar.work.menu.rename"], ["delete", "sessions.sidebar.group.actions.deleteWorktree"], ["archive", "sessions.sidebar.work.menu.archive"]] as const) {
      [...(popup?.querySelectorAll('[role="menuitem"]') ?? [])]
        .find((item) => item.textContent?.trim() === msg(key))?.setAttribute("data-testid", `${state.id}-menu-${part}`);
    }
  }
}

function Tagger({ states }: { states: readonly WorktreeWorkRowFixtureState[] }) {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root, states);
      observer.observe(document.body, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [states]);
  return null;
}

function install(states: readonly WorktreeWorkRowFixtureState[]) {
  const before = {
    display: useSessionDisplayStore.getState(),
    git: useGitStore.getState(),
    guests: useGuestMarksStore.getState(),
    language: useI18nStore.getState(),
    nodes: useNodesStore.getState(),
    projects: useProjectsStore.getState(),
    session: useSessionUIStore.getState(),
    ui: useUIStore.getState(),
  };
  const originalFetch = window.fetch;
  const originalOpen = window.open;
  window.open = () => null;
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    return url.origin !== location.origin || /^\/(api|auth|health)(\/|$)/.test(url.pathname)
      ? Promise.resolve(Response.json({}, { status: 404 }))
      : originalFetch(input, init);
  };
  const marked = states.find(({ variant }) => variant === "marks" || variant === "scoped");
  if (marked) {
    useGuestMarksStore.setState({ ...EMPTY_GUEST_MARK_INDEX, runtimeKey: "server-a", places: [
      { path: project.path, projectId: project.id }, { path: markedGroup.directory ?? "", projectId: project.id },
    ] });
    useGuestMarksStore.getState().setGuests(marked.variant === "scoped" ? [{ ...guests[1], folders: [scopes[0]] }] : guests);
    useGuestMarksStore.getState().replaceEntries(guestEntries, "server-a");
  }
  useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
  useSessionDisplayStore.setState({ worktreeNameByBranch: states.some(({ branchFirst }) => branchFirst) });
  useUIStore.setState({ sessionWorkEnabled: true });
  const machineState = states.find(({ variant }) => variant === "machine");
  if (machineState) {
    useNodesStore.setState({ nodes: new Map([[machine.nodeId, {
      id: machine.nodeId, name: machine.name, serverId: null, state: "complete", conflicts: 0,
      reach: machineState.directoryUnavailable ? "unreachable" : "online", route: null, slots: null, projects: [],
    }]]) });
    useGitStore.getState().setActiveDirectory(machine.directory);
    const entry = useGitStore.getState().directories.get(machine.directory);
    if (entry) {
      useGitStore.setState({ directories: new Map(useGitStore.getState().directories).set(machine.directory, {
        ...entry, isGitRepo: true,
        status: { current: machineBranch, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
      }) });
    }
  }
  const removing = states.find(({ variant }) => variant === "removing")?.group.directory;
  if (removing) markWorktreeRemoving(removing);
  const selected = states.find(({ variant }) => variant === "selected")?.group.directory;
  useSessionUIStore.setState({
    currentSessionId: null,
    newSessionDraft: { ...before.session.newSessionDraft, open: Boolean(selected), directoryOverride: selected ?? null },
  });
  if (states.some(({ direction }) => direction === "rtl")) useI18nStore.setState({ locale: "ar", dictionary: arabic });
  return () => {
    if (removing) clearWorktreeRemoval(removing);
    useSessionDisplayStore.setState(before.display);
    useGitStore.setState(before.git);
    useGuestMarksStore.setState(before.guests);
    useI18nStore.setState(before.language);
    useNodesStore.setState(before.nodes);
    useProjectsStore.setState(before.projects);
    useSessionUIStore.setState(before.session);
    useUIStore.setState(before.ui);
    window.fetch = originalFetch;
    window.open = originalOpen;
  };
}

function Fixture({ states }: { states: readonly WorktreeWorkRowFixtureState[] }) {
  const [ready, setReady] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(() => new Set(states.filter((state) => state.collapsed).map((state) => state.id)));
  React.useLayoutEffect(() => {
    const restore = install(states);
    setReady(true);
    return restore;
  }, [states]);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncProvider sdk={opencodeClient.getSdkClient()} directory="/workspace/openchamber">
          <Tagger states={states} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
            {states.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                {state.variant === "scoped" ? (
                  <button type="button" data-testid={`${state.id}-change-scope`} onClick={() => useGuestMarksStore.getState().setGuests([{ ...guests[1], folders: [scopes[1]] }])}>
                    Exclude project
                  </button>
                ) : null}
                <WorktreeWorkRow
                  group={state.group}
                  groupKey={state.group.id}
                  projectId={state.variant ? project.id : null}
                  depth={state.depth}
                  detailed={state.detailed}
                  mixed={false}
                  inPinnedZone={state.variant === "pinned-zone"}
                  collapsed={collapsed.has(state.id)}
                  empty={state.empty}
                  alwaysShowActions={state.alwaysShowActions}
                  mobileVariant={state.alwaysShowActions}
                  onToggle={() => setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(state.id)) next.delete(state.id);
                    else next.add(state.id);
                    return next;
                  })}
                  setSessionSwitcherOpen={noop}
                />
              </div>
            ))}
          </div>
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider>
  );
}

export function WorktreeWorkRowFixture() {
  return <Fixture states={worktreeWorkRowStates} />;
}

export const worktreeWorkRowExtraFixtures = worktreeWorkRowExtraStates.map((state) => {
  const states = [state];
  return [state.id, () => <Fixture states={states} />] as const;
});
