const prefix = "sortable-sidebar-section";

export type SectionFixtureRow = {
  sectionId: string;
  rowKey: string;
  titleKey?: "sessions.sidebar.activity.chatsTitle" | "sessions.sidebar.activity.pinnedTitle" | "sessions.sidebar.activity.projectsTitle";
  title?: string;
  action?: boolean;
  empty?: boolean;
  disabled: boolean;
};

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  rows: readonly SectionFixtureRow[];
};

export const sectionFixtureRowHeight = 34;

export const sortableSidebarSectionStates: readonly State[] = [
  {
    id: `${prefix}-base`, width: 320, direction: "ltr", rows: [
      { sectionId: "chats", rowKey: "activity:chats:header", titleKey: "sessions.sidebar.activity.chatsTitle", action: true, disabled: false },
      { sectionId: "pinned", rowKey: "activity:pinned:header", titleKey: "sessions.sidebar.activity.pinnedTitle", disabled: false },
    ],
  },
  {
    id: `${prefix}-disabled`, width: 320, direction: "ltr", rows: [
      { sectionId: "chats", rowKey: "activity:chats:header", titleKey: "sessions.sidebar.activity.chatsTitle", action: true, disabled: true },
      { sectionId: "pinned", rowKey: "activity:pinned:header", titleKey: "sessions.sidebar.activity.pinnedTitle", disabled: true },
    ],
  },
  {
    id: `${prefix}-narrow`, width: 160, direction: "ltr", rows: [
      { sectionId: "release", rowKey: "caption:section:release", title: "Release readiness and compatibility across all shipping platforms", disabled: false },
    ],
  },
  {
    id: `${prefix}-rtl`, width: 320, direction: "rtl", rows: [
      { sectionId: "projects", rowKey: "caption:projects", titleKey: "sessions.sidebar.activity.projectsTitle", disabled: false },
    ],
  },
  {
    id: `${prefix}-empty`, width: 320, direction: "ltr", rows: [
      { sectionId: "projects", rowKey: "caption:projects", titleKey: "sessions.sidebar.activity.projectsTitle", empty: true, disabled: false },
    ],
  },
];
