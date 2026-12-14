export type SortableVisibilityItemState = {
  id: string;
  label: string;
  visible: boolean;
  locked?: boolean;
  groupStart?: boolean;
};

export type SettingsSortableVisibilityListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  items: readonly SortableVisibilityItemState[];
};

export const SORTABLE_SETTINGS_PREFIX = "layout.context-rail.surface.";
export const SORTABLE_DRAG_INSTRUCTIONS = "To pick up an item, press Space or Enter. Use the arrow keys to move it, Space or Enter to drop it, Escape to cancel.";

const SURFACES: readonly SortableVisibilityItemState[] = [
  { id: "files", label: "Files", visible: true, locked: true },
  { id: "git", label: "Git", visible: true },
  { id: "terminal", label: "Terminal", visible: false },
  { id: "browser", label: "Browser", visible: true, groupStart: true },
  { id: "notes", label: "Notes", visible: false },
];

const LONG: readonly SortableVisibilityItemState[] = [
  { id: "files", label: "Files and folders of the current project, with the ignored ones shown too", visible: true },
  { id: "git", label: "Git changes, branches and the pull request of this worktree", visible: false },
  { id: "terminal", label: "Terminal", visible: true, groupStart: true },
];

const UKRAINIAN: readonly SortableVisibilityItemState[] = [
  { id: "files", label: "Файли", visible: true },
  { id: "git", label: "Зміни в Git", visible: true, locked: true },
  { id: "terminal", label: "Термінал", visible: false },
];

export const settingsSortableVisibilityListStates: readonly SettingsSortableVisibilityListState[] = [
  { id: "sortable-visibility-base", width: 320, direction: "ltr", items: SURFACES },
  { id: "sortable-visibility-long", width: 320, direction: "ltr", items: LONG },
  { id: "sortable-visibility-uk", width: 320, direction: "ltr", items: UKRAINIAN },
  { id: "sortable-visibility-empty", width: 320, direction: "ltr", items: [] },
  { id: "sortable-visibility-narrow", width: 180, direction: "ltr", items: SURFACES },
  { id: "sortable-visibility-rtl", width: 320, direction: "rtl", items: SURFACES },
];

export const sortableRowID = (state: string, item: string) => `${state}-row-${item}`;
export const sortableHandleID = (state: string, item: string) => `${state}-handle-${item}`;
export const sortableCheckID = (state: string, item: string) => `${state}-check-${item}`;
export const sortableDividerID = (state: string, item: string) => `${state}-divider-${item}`;
export const sortableTooltipID = (state: string, item: string) => `${state}-tooltip-${item}`;
