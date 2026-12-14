export type MobileRowPartsState =
  | { kind: "chevron"; id: string; width: number; direction: "ltr" | "rtl"; expanded: boolean; chevronKind: "session" | "work" | "run"; label: string }
  | { kind: "two-line"; id: string; width: number; direction: "ltr" | "rtl"; indent: number; selectable: boolean; chevron: boolean; title: string; detail: string; end: string | null }
  | { kind: "swipe"; id: string; width: number; direction: "ltr" | "rtl"; icon: "check" | "delete-bin" | "archive"; tone: "default" | "success" | "destructive"; armed: boolean; disabled: boolean; label: string }
  | { kind: "show"; id: string; width: number; direction: "ltr" | "rtl"; more: boolean; fewer: boolean; indent: number };

export const mobileRowPartsStates: readonly MobileRowPartsState[] = [
  { kind: "chevron", id: "mobile-chevron-session", width: 120, direction: "ltr", expanded: false, chevronKind: "session", label: "Session" },
  { kind: "chevron", id: "mobile-chevron-session-open", width: 120, direction: "ltr", expanded: true, chevronKind: "session", label: "Session" },
  { kind: "chevron", id: "mobile-chevron-work", width: 120, direction: "ltr", expanded: false, chevronKind: "work", label: "openchamber" },
  { kind: "chevron", id: "mobile-chevron-run", width: 120, direction: "rtl", expanded: true, chevronKind: "run", label: "Run" },
  { kind: "two-line", id: "mobile-two-line", width: 360, direction: "ltr", indent: 28, selectable: true, chevron: true, title: "Port the composer", detail: "openchamber · 2 h", end: "+12 −3" },
  { kind: "two-line", id: "mobile-two-line-plain", width: 360, direction: "ltr", indent: 12, selectable: false, chevron: false, title: "Read only row", detail: "", end: null },
  { kind: "two-line", id: "mobile-two-line-long", width: 240, direction: "ltr", indent: 28, selectable: true, chevron: true, title: "A session title long enough to be cut at the end of its line", detail: "a detail line that is also long enough to be cut", end: "+1" },
  { kind: "two-line", id: "mobile-two-line-rtl", width: 360, direction: "rtl", indent: 28, selectable: true, chevron: true, title: "نقل المحرر", detail: "openchamber", end: null },
  { kind: "swipe", id: "mobile-swipe-default", width: 72, direction: "ltr", icon: "archive", tone: "default", armed: false, disabled: false, label: "Archive" },
  { kind: "swipe", id: "mobile-swipe-success", width: 72, direction: "ltr", icon: "check", tone: "success", armed: false, disabled: false, label: "Mark done" },
  { kind: "swipe", id: "mobile-swipe-destructive", width: 72, direction: "ltr", icon: "delete-bin", tone: "destructive", armed: false, disabled: false, label: "Delete" },
  { kind: "swipe", id: "mobile-swipe-armed", width: 72, direction: "ltr", icon: "delete-bin", tone: "destructive", armed: true, disabled: false, label: "Delete" },
  { kind: "swipe", id: "mobile-swipe-disabled", width: 72, direction: "ltr", icon: "archive", tone: "default", armed: false, disabled: true, label: "Archive" },
  { kind: "show", id: "mobile-show-more", width: 320, direction: "ltr", more: true, fewer: false, indent: 28 },
  { kind: "show", id: "mobile-show-both", width: 320, direction: "ltr", more: true, fewer: true, indent: 28 },
  { kind: "show", id: "mobile-show-fewer-rtl", width: 320, direction: "rtl", more: false, fewer: true, indent: 12 },
];

export const MOBILE_ROW_HEIGHT = 52;
