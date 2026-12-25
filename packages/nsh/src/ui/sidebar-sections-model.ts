import type {
  BuiltinSidebarSectionId,
  CustomSidebarSection,
  SidebarPinList,
  SidebarSectionActivity,
  SidebarSectionEntry,
  SidebarSectionFilter,
  SidebarSectionTemplate,
} from "@/lib/sidebarSections";

import type { I18nKey } from "../lib/i18n";

export const BUILTIN_TITLE_KEY = {
  pages: "sessions.sidebar.activity.pagesTitle",
  chats: "sessions.sidebar.activity.chatsTitle",
  pinned: "sessions.sidebar.activity.pinnedTitle",
  work: "sessions.sidebar.work.title",
  projects: "sessions.sidebar.activity.projectsTitle",
} as const satisfies Record<BuiltinSidebarSectionId, I18nKey>;

export const TEMPLATE_KEY = {
  recent: "sessions.sidebar.sections.template.recent",
  waiting: "sessions.sidebar.sections.template.waiting",
  running: "sessions.sidebar.sections.template.running",
  prs: "sessions.sidebar.sections.template.prs",
  stalled: "sessions.sidebar.sections.template.stalled",
  today: "sessions.sidebar.sections.template.today",
  projects: "sessions.sidebar.sections.template.projects",
  blank: "sessions.sidebar.sections.template.blank",
} as const satisfies Record<SidebarSectionTemplate, I18nKey>;
export const TILE = "bg-oc-tile";
export const TILE_INSET = "bg-tile-inset";
const TOUCH_TEXT = "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
export const TOUCH_BUTTON = "max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9";
export const LABEL = `text-[13.5px] leading-[20px] ${TOUCH_TEXT}`;
export const MICRO = `text-[12px] leading-[17px] ${TOUCH_TEXT}`;
export const arrayMove = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

export type SidebarSectionsUiState = {
  managerOpen: boolean;
  draft: CustomSidebarSection | null;
  draftIsNew: boolean;
  draftMatchCount: number | null;
  pagesListOpen: boolean;
};

export type SidebarSectionsActions = {
  canAddSidebarSection: (sections: readonly SidebarSectionEntry[]) => boolean;
  closeSectionsManager: () => void;
  closeSidebarPagesList: () => void;
  commitSectionDraft: () => void;
  deleteSidebarPinList: (id: string) => void;
  deleteSidebarSection: (id: string) => void;
  discardSectionDraft: () => void;
  editSection: (section: CustomSidebarSection, isNew: boolean) => void;
  openSidebarPagesList: () => void;
  saveSidebarPageOrder: (ids: string[]) => void;
  saveSidebarSections: (sections: SidebarSectionEntry[]) => void;
  setSidebarPageHidden: (id: string, hidden: boolean) => void;
  setSidebarSectionHidden: (id: string, hidden: boolean) => void;
  updateSectionDraft: (section: CustomSidebarSection) => void;
};

export type SidebarDisplayState = {
  sections: readonly SidebarSectionEntry[];
  pinLists: readonly SidebarPinList[];
  hiddenSections: readonly string[];
  hiddenPages: readonly string[];
  showChatsSection: boolean;
  showPinnedSection: boolean;
  showWorkSection: boolean;
  keepWorkInPlace: boolean;
  keepPinnedInPlace: boolean;
  pinnedInWork: boolean;
  sessionBatchSize: number | null;
};

export type SidebarDisplayChange =
  | { key: "showChatsSection" | "showPinnedSection" | "showWorkSection" | "keepWorkInPlace" | "keepPinnedInPlace" | "pinnedInWork"; value: boolean }
  | { key: "sessionBatchSize"; value: number };

export type SidebarSectionsProject = { id: string; path: string; label: string };

export type SidebarSectionsFolder = { id: string; name: string; parentId?: string | null };

export type SidebarSectionsPage = { id: string; label: string; icon: string; iconSrc?: string | null };
export type Model = {
  ui: () => SidebarSectionsUiState;
  actions: () => SidebarSectionsActions;
  display: () => SidebarDisplayState;
  change: (change: SidebarDisplayChange) => void;
  workEnabled: () => boolean;
  projects: () => readonly SidebarSectionsProject[];
  folders: () => Readonly<Record<string, readonly SidebarSectionsFolder[]>>;
  pages: () => readonly SidebarSectionsPage[];
  directoryName: (path: string) => string;
  partID: (part: string) => string | undefined;
};

export const STATE_KEY = {
  running: "sessions.sidebar.sections.state.running",
  "needs-answer": "sessions.sidebar.sections.state.needsAnswer",
  unread: "sessions.sidebar.sections.state.unread",
  failed: "sessions.sidebar.sections.state.failed",
  "looks-done": "sessions.sidebar.sections.state.looksDone",
} as const satisfies Record<SidebarSectionFilter["states"][number], I18nKey>;
export const WORK_KEY = {
  "in-work": "sessions.sidebar.sections.work.inWork",
  done: "sessions.sidebar.sections.work.done",
} as const satisfies Record<SidebarSectionFilter["work"][number], I18nKey>;
export const KIND_KEY = {
  session: "sessions.sidebar.sections.kind.session",
  lead: "sessions.sidebar.session.leadMark",
  worktree: "sessions.sidebar.sections.kind.worktree",
  space: "sessions.sidebar.sections.kind.space",
  run: "sessions.sidebar.sections.kind.run",
  scheduled: "sessions.sidebar.sections.kind.scheduled",
} as const satisfies Record<SidebarSectionFilter["kinds"][number], I18nKey>;
export const LINK_KEY = {
  pr: "sessions.sidebar.sections.link.pr",
  issue: "sessions.sidebar.sections.link.issue",
  tracker: "sessions.sidebar.sections.link.tracker",
  plan: "sessions.sidebar.sections.link.plan",
  goal: "sessions.sidebar.sections.link.goal",
} as const satisfies Record<SidebarSectionFilter["links"][number], I18nKey>;
export const ACTIVITY_KEY = {
  any: "sessions.sidebar.sections.activity.any",
  today: "sessions.sidebar.sections.activity.today",
  "two-days": "sessions.sidebar.sections.activity.twoDays",
  week: "sessions.sidebar.sections.activity.week",
  stalled: "sessions.sidebar.sections.activity.stalled",
} as const satisfies Record<SidebarSectionActivity, I18nKey>;
export const ADD_VALUE_CLASS =
  `h-5 ${TOUCH_BUTTON} flex-row items-center gap-0.5 rounded border border-dashed border-foreground/24 px-1.5 ${MICRO} text-muted-foreground hover:border-foreground/40 hover:text-foreground`;

export const toggleIn = <T extends string>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);
export const EMPTY_FILTER: SidebarSectionFilter = { states: [], work: [], pins: [], kinds: [], links: [], projectIds: [], folders: [], activity: "any", text: [] };
