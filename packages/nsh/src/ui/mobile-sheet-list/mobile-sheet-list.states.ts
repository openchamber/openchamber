export type SheetRowState = {
  id: string;
  label: string;
  icon?: "folder" | "git-branch" | "delete-bin" | "settings-3";
  meta?: string;
  selected?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  action?: boolean;
};

export type SheetSectionState = { id: string; title: string; hint?: string; rows: SheetRowState[] };

export const sheetSections: SheetSectionState[] = [
  {
    id: "section-projects",
    title: "Projects",
    hint: "3",
    rows: [
      { id: "row-plain", label: "openchamber", icon: "folder" },
      { id: "row-selected", label: "openchamber-nsh", icon: "folder", selected: true },
      { id: "row-meta", label: "port/nsh", icon: "git-branch", meta: "2 days ago" },
    ],
  },
  {
    id: "section-actions",
    title: "Actions",
    rows: [
      { id: "row-action", label: "Settings", icon: "settings-3", action: true },
      { id: "row-disabled", label: "Disabled action", icon: "settings-3", disabled: true },
      { id: "row-destructive", label: "Delete session", icon: "delete-bin", destructive: true },
      { id: "row-long", label: "A very long row label that has to truncate at the end of the sheet", icon: "folder", meta: "meta" },
    ],
  },
];
