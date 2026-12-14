export type SortableItemsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  fileManager?: "finder" | "explorer" | "other";
  folderMissing?: boolean;
  props: {
    id: string;
    projectLabel: string;
    projectDescription: string;
    projectDirectory?: string;
    projectIcon?: string;
    projectColor?: string;
    isCollapsed: boolean;
    isRepo: boolean;
    hideDirectoryControls: boolean;
    mobileVariant: boolean;
    alwaysShowActions: boolean;
    showCreateButtons?: boolean;
    hideHeader?: boolean;
    menuOpen?: boolean;
  };
  handlers: {
    newLead?: boolean;
    worktree?: boolean;
    manage?: boolean;
    sourceBoard?: boolean;
    newFolder?: boolean;
    openFolder?: boolean;
    rename?: boolean;
    archiveAll?: boolean;
    close?: boolean;
    picker?: boolean;
    status?: boolean;
  };
};

export const FIXTURE_PROJECT_ICONS = { rocket: "rocket", code: "code-box" } as const;

const all = { newLead: true, worktree: true, manage: true, newFolder: true, openFolder: true, rename: true, archiveAll: true, close: true };

const project = {
  id: "proj-openchamber",
  projectLabel: "openchamber",
  projectDescription: "~/projects/openchamber",
  projectDirectory: "/Users/me/projects/openchamber",
  projectIcon: "rocket",
  projectColor: "#e5484d",
};

export const sortableItemsStates: readonly SortableItemsState[] = [
  {
    id: "sortable-items-repo", width: 280, direction: "ltr",
    props: { ...project, isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: false },
    handlers: all,
  },
  {
    id: "sortable-items-always", width: 280, direction: "ltr",
    props: { ...project, id: "proj-always", isCollapsed: true, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true },
    handlers: all,
  },
  {
    id: "sortable-items-mobile", width: 280, direction: "ltr",
    props: { ...project, id: "proj-mobile", isCollapsed: true, isRepo: false, hideDirectoryControls: false, mobileVariant: true, alwaysShowActions: true },
    handlers: { newLead: true, openFolder: true, rename: true },
  },
  {
    id: "sortable-items-folder", width: 280, direction: "ltr",
    props: {
      id: "proj-folder", projectLabel: "notes", projectDescription: "~/notes", projectDirectory: "/Users/me/notes",
      isCollapsed: false, isRepo: false, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: false,
    },
    handlers: { status: true, openFolder: true },
  },
  {
    id: "sortable-items-chats", width: 280, direction: "ltr",
    props: {
      id: "proj-chats", projectLabel: "Chats", projectDescription: "Chats without a project", projectIcon: "code",
      isCollapsed: false, isRepo: false, hideDirectoryControls: true, mobileVariant: false, alwaysShowActions: false,
    },
    handlers: { newLead: true },
  },
  {
    id: "sortable-items-no-create", width: 280, direction: "ltr",
    props: { ...project, id: "proj-no-create", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true, showCreateButtons: false },
    handlers: all,
  },
  {
    id: "sortable-items-picker", width: 280, direction: "ltr",
    props: { ...project, id: "proj-picker", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: true, alwaysShowActions: true },
    handlers: { ...all, picker: true },
  },
  {
    id: "sortable-items-menu-open", width: 280, direction: "ltr",
    props: { ...project, id: "proj-menu", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true, menuOpen: true },
    handlers: all,
  },
  {
    id: "sortable-items-hidden-header", width: 280, direction: "ltr",
    props: { ...project, id: "proj-hidden", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: false, hideHeader: true },
    handlers: {},
  },
  {
    id: "sortable-items-narrow", width: 160, direction: "ltr",
    props: {
      ...project, id: "proj-narrow", projectLabel: "a-project-with-a-name-long-enough-to-truncate-in-the-sidebar",
      isCollapsed: true, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true,
    },
    handlers: all,
  },
  {
    id: "sortable-items-rtl", width: 280, direction: "rtl",
    props: { ...project, id: "proj-rtl", projectLabel: "مشروع الشريط الجانبي", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true },
    handlers: { ...all, openFolder: false },
  },
  {
    id: "sortable-items-missing-folder", width: 280, direction: "ltr", folderMissing: true, fileManager: "explorer",
    props: { ...project, id: "proj-missing", projectDirectory: "/fixture/missing", isCollapsed: false, isRepo: false, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true },
    handlers: { openFolder: true, sourceBoard: true },
  },
  {
    id: "sortable-items-generic-reveal", width: 280, direction: "ltr", fileManager: "other",
    props: { ...project, id: "proj-generic", isCollapsed: false, isRepo: true, hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: true },
    handlers: { openFolder: true },
  },
];

export const pickerOptions = [
  { id: "proj-picker", projectLabel: "openchamber", projectDescription: "~/projects/openchamber", projectIcon: "rocket" },
  { id: "proj-site", projectLabel: "website", projectDescription: "~/projects/website", projectIcon: "code" },
];

export function projectMenuKeys(state: SortableItemsState): string[] {
  const { props, handlers } = state;
  const create = props.showCreateButtons !== false;
  const controls = !props.hideDirectoryControls;
  const keys: string[] = [];
  if (create && !props.isRepo && controls) keys.push("new-session");
  if (create && controls && handlers.newLead) keys.push("new-lead");
  if (props.isRepo && controls && handlers.manage) keys.push("worktrees", "spaces");
  if (props.isRepo && controls && (handlers.manage || handlers.sourceBoard)) keys.push("source-board");
  if (controls && handlers.newFolder) keys.push("new-folder");
  if (handlers.openFolder) keys.push("reveal");
  if (props.projectDirectory) keys.push("copy-path");
  if (handlers.rename) keys.push("edit");
  if (handlers.archiveAll) keys.push("archive-all");
  if (handlers.close) keys.push("close");
  return keys;
}
