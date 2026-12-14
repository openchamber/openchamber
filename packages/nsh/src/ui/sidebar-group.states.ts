type SidebarGroupRow = {
  label: string;
  pressedLabel?: string;
  disabled?: boolean;
};

type SidebarGroupState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  label: string;
  defaultExpanded?: boolean;
  rows: readonly SidebarGroupRow[];
};

export const sidebarGroupStates: readonly SidebarGroupState[] = [
  {
    id: "sidebar-group-closed",
    width: 320,
    direction: "ltr",
    label: "Review",
    defaultExpanded: false,
    rows: [{ label: "Review notes" }, { label: "Check changes" }],
  },
  {
    id: "sidebar-group-open",
    width: 320,
    direction: "ltr",
    label: "Workspace",
    rows: [{ label: "Index files", pressedLabel: "Files indexed" }, { label: "Run checks", disabled: true }],
  },
  {
    id: "sidebar-group-empty",
    width: 320,
    direction: "ltr",
    label: "Archive",
    rows: [],
  },
  {
    id: "sidebar-group-narrow",
    width: 160,
    direction: "ltr",
    label: "Gemeinsame Werkzeuge für die Projektverwaltung",
    rows: [{ label: "Änderungen prüfen" }],
  },
  {
    id: "sidebar-group-rtl",
    width: 320,
    direction: "rtl",
    label: "أدوات المشروع",
    rows: [{ label: "مراجعة التغييرات" }, { label: "فحص الملفات" }],
  },
];
