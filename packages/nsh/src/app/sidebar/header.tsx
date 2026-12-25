import type { Accessor, Point, ViewRef } from "nsh";

import {
  canAddSidebarSection, closeSectionsManager, closeSidebarPagesList, commitSectionDraft, deleteSidebarPinList, deleteSidebarSection,
  discardSectionDraft, editSection, openSectionsManager, openSidebarPagesList, saveSidebarPageOrder, saveSidebarSections,
  setSidebarPageHidden, setSidebarSectionHidden, updateSectionDraft, useSidebarSectionsUiStore,
} from "@/components/session/sidebar/sections/sectionActions";
import { toggleSidebarMachines } from "@/components/session/sidebar/list/useMachineProjects";
import { useHasPairedMachines } from "@/hooks/useMachines";
import { updateDesktopSettings } from "@/lib/persistence";
import { setPinnedInWork } from "@/lib/pinnedInWork";
import { normalizePath } from "@/lib/pathNormalization";
import { formatDirectoryName } from "@/lib/utils";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { isSplitByComputer, resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { markAllSessionsViewed } from "@/sync/notification-store";
import { useHasUnreadSession } from "@/sync/session-unread";

import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { shallow } from "../../state/zustand-shallow";
import type { SessionSidebarProps } from "../../ui/session-sidebar";
import { SidebarSectionsManager, type SidebarDisplayChange, type SidebarSectionsActions } from "../../ui/sidebar-sections-manager";
import type { SidebarPages } from "./pages";

type Header = NonNullable<SessionSidebarProps["header"]>;
type HeaderProject = { id: string; path: string; label?: string };

const SECTION_ACTIONS: SidebarSectionsActions = {
  canAddSidebarSection, closeSectionsManager, closeSidebarPagesList, commitSectionDraft, deleteSidebarPinList, deleteSidebarSection,
  discardSectionDraft, editSection, openSidebarPagesList, saveSidebarPageOrder, saveSidebarSections, setSidebarPageHidden,
  setSidebarSectionHidden, updateSectionDraft,
};

const changeDisplay = (change: SidebarDisplayChange): void => {
  const display = useSessionDisplayStore.getState();
  switch (change.key) {
    case "showChatsSection":
      display.setShowChatsSection(change.value);
      void updateDesktopSettings({ sidebarShowChatsSection: change.value });
      return;
    case "showPinnedSection":
      display.setShowPinnedSection(change.value);
      void updateDesktopSettings({ sidebarShowPinnedSection: change.value });
      return;
    case "showWorkSection":
      display.setShowWorkSection(change.value);
      void updateDesktopSettings({ sidebarShowWorkSection: change.value });
      return;
    case "keepWorkInPlace":
      display.setKeepWorkInPlace(change.value);
      void updateDesktopSettings({ sidebarKeepWorkInPlace: change.value });
      return;
    case "keepPinnedInPlace":
      display.setKeepPinnedInPlace(change.value);
      void updateDesktopSettings({ sidebarKeepPinnedInPlace: change.value });
      return;
    case "pinnedInWork":
      void setPinnedInWork(change.value);
      return;
    case "sessionBatchSize":
      display.setSessionBatchSize(change.value);
      void updateDesktopSettings({ sidebarSessionBatchSize: useSessionDisplayStore.getState().sessionBatchSize ?? change.value });
      return;
  }
};

export function sidebarHeader(input: {
  pages: SidebarPages;
  projects: Accessor<readonly HeaderProject[]>;
  registeredProjects: Accessor<readonly HeaderProject[]>;
  showPages: Accessor<boolean>;
  draftMatchCount: Accessor<number | null>;
}): Accessor<Header> {
  const display = select(useSessionDisplayStore, (state) => ({
    sections: state.sections,
    pinLists: state.pinLists,
    hiddenSections: state.hiddenSections,
    hiddenPages: state.hiddenPages,
    showChatsSection: state.showChatsSection,
    showPinnedSection: state.showPinnedSection,
    showWorkSection: state.showWorkSection,
    keepWorkInPlace: state.keepWorkInPlace,
    keepPinnedInPlace: state.keepPinnedInPlace,
    pinnedInWork: state.pinnedInWork,
    sessionBatchSize: state.sessionBatchSize,
    detailedZoneRows: state.detailedZoneRows,
    showSubagentSessions: state.showSubagentSessions,
    worktreeNameByBranch: state.worktreeNameByBranch,
    projectSortOrder: state.projectSortOrder,
    sidebarGrouping: resolveSidebarGrouping(state),
    projectDisplayMode: state.projectDisplayMode,
    splitByComputer: state.splitByComputer,
    showOtherMachines: state.showOtherMachines,
  }), shallow);
  const sectionsUi = select(useSidebarSectionsUiStore, (state) => ({
    managerOpen: state.managerOpen, draft: state.draft, draftIsNew: state.draftIsNew, pagesListOpen: state.pagesListOpen,
  }), shallow);
  const sessionWorkEnabled = select(useUIStore, (state) => state.sessionWorkEnabled);
  const hasUnreadSession = useHook(() => useHasUnreadSession());
  const foldersMap = select(useSessionFoldersStore, (state) => state.foldersMap);
  const hasMachines = useHook(() => useHasPairedMachines());
  const split = select(useSessionDisplayStore, isSplitByComputer);
  const sectionProjects = () => (split() ? input.registeredProjects() : input.projects());
  const foldersByProject = memo(() => Object.fromEntries(sectionProjects().map((project) => [
    project.path,
    (foldersMap()[normalizePath(project.path) ?? ""] ?? []).map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parentId ?? null })),
  ])));
  const managerProjects = memo(() => sectionProjects().map((project) => ({
    id: project.id, path: project.path, label: project.label?.trim() || formatDirectoryName(project.path, null) || project.path,
  })));

  const managerOpen = select(useSidebarSectionsUiStore, (state) => state.managerOpen);
  const sectionsManager = (anchor: ViewRef, pressedTrigger: (point: Point) => boolean) => (
    <SidebarSectionsManager
      anchor={anchor}
      pressedTrigger={pressedTrigger}
      pages={input.showPages()}
      ui={{ ...sectionsUi(), draftMatchCount: input.draftMatchCount() }}
      actions={SECTION_ACTIONS}
      display={display()}
      onDisplayChange={changeDisplay}
      sessionWorkEnabled={sessionWorkEnabled()}
      projects={managerProjects()}
      foldersByProject={foldersByProject()}
      arrangedPages={input.pages.arranged()}
      directoryName={(path: string) => formatDirectoryName(path, null) || path}
    />
  );

  return memo((): Header => {
    const current = display();
    const store = useSessionDisplayStore.getState;
    return {
      sessionDisplay: {
        sections: current.sections,
        detailedZoneRows: current.detailedZoneRows,
        showSubagentSessions: current.showSubagentSessions,
        worktreeNameByBranch: current.worktreeNameByBranch,
        projectSortOrder: current.projectSortOrder,
        sidebarGrouping: current.sidebarGrouping,
        projectDisplayMode: current.projectDisplayMode,
        hasMachines: hasMachines(),
        splitByComputer: current.splitByComputer,
        showOtherMachines: current.showOtherMachines,
        setDetailedZoneRows: (detailed) => store().setDetailedZoneRows(detailed),
        setShowSubagentSessions: (show) => store().setShowSubagentSessions(show),
        setWorktreeNameByBranch: (byBranch) => store().setWorktreeNameByBranch(byBranch),
        setProjectSortOrder: (order) => store().setProjectSortOrder(order),
        setSidebarGrouping: (grouping) => store().setSidebarGrouping(grouping),
        setProjectDisplayMode: (mode) => store().setProjectDisplayMode(mode),
        setSplitByComputer: (next) => store().setSplitByComputer(next),
        toggleOtherMachines: () => { void toggleSidebarMachines(); },
      },
      sectionsManagerOpen: managerOpen(),
      openSectionsManager,
      closeSectionsManager,
      sectionsManager,
      canAddSidebarSection,
      editSection,
      hasUnreadSession: hasUnreadSession(),
      markAllSessionsViewed,
    };
  });
}
