import { host, signal, untracked, View } from "nsh";
import type { ViewRef } from "nsh";

import { SIDEBAR_SECTIONS_MAX } from "@/lib/sidebarSections";
import type { CustomSidebarSection } from "@/lib/sidebarSections";

import { SidebarSectionsManager } from "../../src/ui/sidebar-sections-manager";
import type { SidebarDisplayState, SidebarSectionsActions, SidebarSectionsPage, SidebarSectionsUiState } from "../../src/ui/sidebar-sections-manager";
import {
  SECTIONS_MANAGER_ID,
  sectionsFolders,
  sectionsProjects,
  sidebarSectionsManagerState,
} from "../../src/ui/sidebar-sections-manager.states";
import { t } from "../../src/lib/i18n";
import { probe } from "../probe";

const fixturePages = (): SidebarSectionsPage[] => [
  { id: "source-board", label: t("sourceBoard.title"), icon: "git-pull-request" },
  { id: "scheduled", label: t("sessions.sidebar.header.actions.scheduledTasks"), icon: "calendar-schedule" },
  { id: "archive", label: t("sessions.sidebar.nav.archive"), icon: "archive" },
  { id: "stats", label: t("usageStats.openAction"), icon: "bar-chart" },
  { id: "integrations", label: t("integrationsCatalog.sidebar.open"), icon: "apps-2-add" },
];

export function SidebarSectionsManagerFixture() {
  const state = sidebarSectionsManagerState(String(host.params.state ?? ""));
  const ui = signal<SidebarSectionsUiState>(state.ui);
  const display = signal<SidebarDisplayState>(state.display);
  const anchor = signal<ViewRef | null>(null);
  const setUi = (patch: Partial<SidebarSectionsUiState>) => ui.set({ ...untracked(ui), ...patch });
  const actions: SidebarSectionsActions = {
    canAddSidebarSection: (sections) => sections.filter((entry) => entry.kind === "custom").length < SIDEBAR_SECTIONS_MAX,
    closeSectionsManager: () => {
      probe("close")();
      setUi({ managerOpen: false });
    },
    closeSidebarPagesList: () => {
      probe("pages:close")();
      setUi({ pagesListOpen: false });
    },
    commitSectionDraft: () => {
      probe(`commit:${untracked(ui).draft?.name ?? ""}`)();
      setUi({ draft: null });
    },
    deleteSidebarPinList: (id) => probe(`pin-list:delete:${id}`)(),
    deleteSidebarSection: (id) => probe(`section:delete:${id}`)(),
    discardSectionDraft: () => {
      probe("discard")();
      setUi({ draft: null });
    },
    editSection: (section: CustomSidebarSection, isNew) => {
      probe(`edit:${isNew ? "new" : "existing"}:${section.name}`)();
      setUi({ draft: section, draftIsNew: isNew, draftMatchCount: null });
    },
    openSidebarPagesList: () => {
      probe("pages:open")();
      setUi({ pagesListOpen: true });
    },
    saveSidebarPageOrder: (ids) => probe(`pages:order:${ids.join(",")}`)(),
    saveSidebarSections: (sections) => probe(`sections:order:${sections.map((entry) => entry.id).join(",")}`)(),
    setSidebarPageHidden: (id, hidden) => probe(`page:${id}:hidden:${hidden}`)(),
    setSidebarSectionHidden: (id, hidden) => probe(`section:${id}:hidden:${hidden}`)(),
    updateSectionDraft: (section) => {
      probe(`draft:${JSON.stringify({ name: section.name, grouping: section.grouping, claims: section.claims, hide: section.hideWhenEmpty, filter: section.filter })}`)();
      setUi({ draft: section });
    },
  };
  return (
    <View testID="fixture" class="flex-1 w-full flex-row bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <View testID={`${state.id}-anchor`} ref={(node: ViewRef) => anchor.set(node)} class="w-[280px] self-stretch border-e border-border" />
      <SidebarSectionsManager
        testID={SECTIONS_MANAGER_ID}
        anchor={anchor()}
        pages={state.pages}
        ui={ui()}
        actions={actions}
        display={display()}
        onDisplayChange={(change) => {
          probe(`display:${change.key}:${String(change.value)}`)();
          display.set({ ...untracked(display), [change.key]: change.value });
        }}
        sessionWorkEnabled={state.sessionWorkEnabled}
        projects={sectionsProjects}
        foldersByProject={sectionsFolders}
        arrangedPages={fixturePages()}
        directoryName={(path) => path.split("/").filter(Boolean).pop() ?? path}
      />
    </View>
  );
}
