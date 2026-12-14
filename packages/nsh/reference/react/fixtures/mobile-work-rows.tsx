import { useLayoutEffect, useState } from "react";

import { MobileDraftRow, MobileRunRow, MobileWorktreeRow } from "@/apps/mobileSidebar/MobileWorkRows";
import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { MobileSidebarActionsProvider, useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { clearWorktreeRemoval, markWorktreeRemoving } from "@/lib/worktrees/worktreeRemovalState";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { fixtureProject, mobileWorkRowsCases, secondaryProject } from "../../../src/ui/mobile-work-rows.states";
import type { MobileWorkRowState } from "../../../src/ui/mobile-work-rows.states";
import { Tagger } from "./tag";

const selected = new URLSearchParams(location.search).get("state") ?? "";
const states = mobileWorkRowsCases(selected);

function WorkRow({ state }: { state: MobileWorkRowState }) {
  const { id, row } = state;
  const geometry = MOBILE_TREE_GEOMETRY;
  const [expanded, setExpanded] = useState(row.kind === "run" ? row.expanded : row.kind === "group-header" && !row.collapsed);
  const [discarded, setDiscarded] = useState(false);
  useLayoutEffect(() => {
    if (row.kind !== "draft") return;
    const unsubscribe = useSessionDraftsStore.subscribe((next, prev) => {
      if (next.drafts === prev.drafts || next.drafts.some((draft) => draft.id === row.draft.id)) return;
      setDiscarded(true);
    });
    return unsubscribe;
  }, [row]);
  return (
    <div data-testid={`${id}-frame`} dir={state.direction} style={{ width: state.width }} className="bg-background">
      {selected && <button type="button" data-testid={`${id}-reveal`} onClick={() => useMobileSidebarRowsStore.getState().setRevealed(row.key, true)}>Reveal row actions</button>}
      <div data-work-row={id}>
        {row.kind === "group-header" ? <MobileWorktreeRow row={{ ...row, collapsed: !row.empty && !expanded }} geometry={geometry} onToggle={() => setExpanded((open) => !open)} />
          : row.kind === "run" ? <MobileRunRow row={{ ...row, expanded }} geometry={geometry} toggleParent={() => setExpanded((open) => !open)} />
            : !discarded && <MobileDraftRow row={row} geometry={geometry} />}
      </div>
    </div>
  );
}

function Rows() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const session = useSessionUIStore.getState();
    const ui = useUIStore.getState();
    const display = useSessionDisplayStore.getState();
    const swipe = useMobileSidebarRowsStore.getState();
    const drafts = useSessionDraftsStore.getState();
    const active = states.find((state) => state.selected)?.row;
    const editing = states.find((state) => state.renaming)?.row;
    const revealed = states.find((state) => state.revealed)?.row;
    const removing = states.flatMap((state) => state.removing && state.row.kind === "group-header" && state.row.group.worktree ? [state.row.group.worktree.path] : []);
    useProjectsStore.setState({ projects: [fixtureProject, secondaryProject], activeProjectId: fixtureProject.id });
    useSessionDisplayStore.setState({ worktreeNameByBranch: false, pinnedInWork: false });
    useSessionUIStore.setState({ currentSessionId: active?.kind === "group-header" ? active.group.sessions[0]?.session.id ?? null : null });
    useUIStore.setState({ runOverviewKey: active?.kind === "run" ? active.run.key : null, sessionWorkEnabled: true });
    useMobileSidebarRowsStore.setState({ revealedKey: revealed?.key ?? null, renamingKey: editing?.key ?? null });
    useSessionDraftsStore.setState({
      drafts: states.flatMap(({ row }) => row.kind === "draft" ? [row.draft] : []),
      discard: async (id) => { useSessionDraftsStore.setState((current) => ({ drafts: current.drafts.filter((draft) => draft.id !== id) })); },
    });
    for (const path of removing) markWorktreeRemoving(path);
    setReady(true);
    return () => {
      for (const path of removing) clearWorktreeRemoval(path);
      useProjectsStore.setState(projects);
      useSessionUIStore.setState(session);
      useUIStore.setState(ui);
      useSessionDisplayStore.setState(display);
      useMobileSidebarRowsStore.setState(swipe);
      useSessionDraftsStore.setState(drafts);
    };
  }, []);
  const split = Math.ceil(states.length / 2);
  const tag = (root: HTMLElement) => {
    for (const state of states) {
      const { id, row } = state;
      const wrapper = root.querySelector(`[data-work-row="${id}"]`);
      wrapper?.firstElementChild?.setAttribute("data-testid", id);
      const label = row.kind === "group-header"
        ? t("sessions.sidebar.work.openAria", { label: row.group.worktree?.title ?? (row.group.space ? row.group.label : row.group.branch) ?? row.group.label })
        : row.kind === "run"
          ? t("sessions.sidebar.run.openOverviewAria", { title: row.run.title })
          : t("sessions.sidebar.draft.openAria", { label: row.draft.text || t("sessions.sidebar.draft.attachmentsSingle", { count: row.draft.attachments.length }) });
      const open = wrapper?.querySelector(`[aria-label="${CSS.escape(label)}"]`);
      const detailed = row.detailed && (row.kind !== "draft" || row.mixed || Boolean(row.draft.text && row.draft.attachments.length));
      open?.setAttribute("data-testid", detailed ? `${id}-open-select` : `${id}-open`);
      wrapper?.querySelector("button[aria-expanded]")?.setAttribute("data-testid", `${id}-expand`);
      wrapper?.querySelector("input")?.setAttribute("data-testid", `${id}-rename-input`);
      const discard = wrapper?.querySelector(`[aria-label="${CSS.escape(t("sessions.sidebar.draft.discard"))}"]`);
      discard?.setAttribute("data-testid", `${id}-swipe-discard`);
    }
  };
  return (
    <MobileSidebarActionsProvider value={{
      close: () => undefined, openProjectEdit: () => undefined, openNewWorktree: () => undefined, requestWorktreeDelete: () => undefined, openId: 1,
    }}>
      <div className="flex items-start gap-2 bg-background p-4">
        {ready && [states.slice(0, split), states.slice(split)].map((column, index) => (
          <div key={index} className="flex flex-col items-start gap-1">
            {column.map((state) => <WorkRow key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </MobileSidebarActionsProvider>
  );
}

export function MobileWorktreeRowFixture() {
  return <I18nProvider><ThemeSystemProvider><TooltipProvider><Rows /></TooltipProvider></ThemeSystemProvider></I18nProvider>;
}
