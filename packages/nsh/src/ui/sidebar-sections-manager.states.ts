import type { CustomSidebarSection, SidebarSectionEntry, SidebarSectionFilter } from "@/lib/sidebarSections";

import type { SidebarDisplayState, SidebarSectionsFolder, SidebarSectionsProject, SidebarSectionsUiState } from "./sidebar-sections-manager";

export const SECTIONS_MANAGER_ID = "sidebar-sections-manager";

export const sectionsProjects: SidebarSectionsProject[] = [
  { id: "p-openchamber", path: "/Users/dev/projects/openchamber", label: "OpenChamber" },
  { id: "p-website", path: "/Users/dev/projects/website", label: "Website" },
];

export const sectionsFolders = {
  "/Users/dev/projects/openchamber": [
    { id: "f-release", name: "Release", parentId: null },
    { id: "f-nested", name: "Nested", parentId: "f-release" },
  ],
} satisfies Record<string, SidebarSectionsFolder[]>;

export const MISSING_PROJECT_ID = "path_L1VzZXJzL2Rldi9vbGQvYXBp";

const emptyFilter: SidebarSectionFilter = { states: [], work: [], pins: [], kinds: [], links: [], projectIds: [], folders: [], activity: "any", text: [] };

const waiting: CustomSidebarSection = {
  kind: "custom",
  id: "custom-waiting",
  name: "Waiting on me",
  grouping: "time",
  filter: { ...emptyFilter, states: ["needs-answer"] },
  claims: true,
  hideWhenEmpty: false,
};

const stale: CustomSidebarSection = {
  kind: "custom",
  id: "custom-stale",
  name: "A section with a long name that runs past the row and truncates",
  grouping: "time",
  filter: { ...emptyFilter, activity: "stalled" },
  claims: false,
  hideWhenEmpty: true,
};

export const sectionsList: SidebarSectionEntry[] = [
  { kind: "builtin", id: "pages" },
  { kind: "builtin", id: "chats" },
  { kind: "builtin", id: "pinned" },
  { kind: "builtin", id: "work" },
  waiting,
  stale,
  { kind: "builtin", id: "projects" },
];

const display: SidebarDisplayState = {
  sections: sectionsList,
  pinLists: [
    { id: "pins-review", name: "To review" },
    { id: "pins-later", name: "Later" },
  ],
  hiddenSections: ["custom-stale"],
  hiddenPages: [],
  showChatsSection: true,
  showPinnedSection: true,
  showWorkSection: true,
  keepWorkInPlace: false,
  keepPinnedInPlace: true,
  pinnedInWork: true,
  sessionBatchSize: 10,
};

const ui: SidebarSectionsUiState = { managerOpen: true, draft: null, draftIsNew: false, draftMatchCount: null, pagesListOpen: false };

export type SidebarSectionsManagerState = {
  id: string;
  direction: "ltr" | "rtl";
  pages: boolean;
  sessionWorkEnabled: boolean;
  ui: SidebarSectionsUiState;
  display: SidebarDisplayState;
};

export const sidebarSectionsManagerStates: readonly SidebarSectionsManagerState[] = [
  { id: "sidebar-sections-manager-list", direction: "ltr", pages: true, sessionWorkEnabled: true, ui, display },
  {
    id: "sidebar-sections-manager-list-no-work",
    direction: "ltr",
    pages: false,
    sessionWorkEnabled: false,
    ui,
    display: { ...display, pinLists: [], showChatsSection: false, sessionBatchSize: null },
  },
  { id: "sidebar-sections-manager-pages", direction: "ltr", pages: true, sessionWorkEnabled: true, ui: { ...ui, pagesListOpen: true }, display: { ...display, hiddenPages: ["archive"] } },
  {
    id: "sidebar-sections-manager-editor-new",
    direction: "ltr",
    pages: true,
    sessionWorkEnabled: true,
    ui: { ...ui, draft: { kind: "custom", id: "draft-new", name: "Custom section", grouping: "time", filter: emptyFilter, claims: true, hideWhenEmpty: false }, draftIsNew: true },
    display,
  },
  {
    id: "sidebar-sections-manager-editor-conditions",
    direction: "ltr",
    pages: true,
    sessionWorkEnabled: true,
    ui: {
      ...ui,
      draft: {
        ...waiting,
        filter: { ...emptyFilter, states: ["running", "needs-answer"], text: ["release"], pins: ["pinned"], projectIds: ["p-openchamber"], activity: "week" },
      },
      draftMatchCount: 3,
    },
    display,
  },
  {
    id: "sidebar-sections-manager-editor-projects",
    direction: "ltr",
    pages: true,
    sessionWorkEnabled: true,
    ui: {
      ...ui,
      draft: { kind: "custom", id: "draft-projects", name: "Client work", grouping: "project", filter: { ...emptyFilter, projectIds: ["p-website", MISSING_PROJECT_ID] }, claims: true, hideWhenEmpty: true },
      draftMatchCount: 1,
    },
    display,
  },
  { id: "sidebar-sections-manager-rtl", direction: "rtl", pages: true, sessionWorkEnabled: true, ui, display },
];

export const sidebarSectionsManagerState = (name: string | null | undefined): SidebarSectionsManagerState =>
  sidebarSectionsManagerStates.find((state) => state.id === name) ?? sidebarSectionsManagerStates[0];
