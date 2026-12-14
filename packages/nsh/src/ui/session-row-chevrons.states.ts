import type { LeadAvatar } from "@/lib/leadAvatar";

export type SessionRowChevronsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "tree" | "toggle" | "slot";
  expanded: boolean;
  avatar: LeadAvatar;
  withChevron: boolean;
  alwaysShowActions: boolean;
  label: string;
};

const robot: LeadAvatar = { icon: "antenna", color: null };
const colored: LeadAvatar = { icon: "crown", color: "keyword" };

const base = { width: 240, direction: "ltr" as const, expanded: false, avatar: robot, withChevron: false, alwaysShowActions: false, label: "Port the sidebar rows" };

export const sessionRowChevronsStates: readonly SessionRowChevronsState[] = [
  { ...base, id: "session-row-chevrons-base", kind: "tree" },
  { ...base, id: "session-row-chevrons-tree-expanded", kind: "tree", expanded: true },
  { ...base, id: "session-row-chevrons-toggle", kind: "toggle" },
  { ...base, id: "session-row-chevrons-toggle-expanded", kind: "toggle", expanded: true },
  { ...base, id: "session-row-chevrons-slot", kind: "slot" },
  { ...base, id: "session-row-chevrons-slot-colored", kind: "slot", avatar: colored },
  { ...base, id: "session-row-chevrons-slot-chevron", kind: "slot", withChevron: true },
  { ...base, id: "session-row-chevrons-slot-always", kind: "slot", withChevron: true, alwaysShowActions: true },
  { ...base, id: "session-row-chevrons-narrow", kind: "slot", withChevron: true, width: 120, label: "A session title long enough to truncate in a narrow sidebar" },
  { ...base, id: "session-row-chevrons-rtl", kind: "tree", direction: "rtl", label: "نقل صفوف الشريط الجانبي" },
  { ...base, id: "session-row-chevrons-rtl-expanded", kind: "tree", expanded: true, direction: "rtl", label: "نقل صفوف الشريط الجانبي" },
];
