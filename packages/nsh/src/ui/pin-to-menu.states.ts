import { DEFAULT_PIN_LIST, SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";

export const pinToLists = [
  { id: "work", name: "Work" },
  { id: "review", name: "قائمة المراجعة الأسبوعية وتخطيط الإصدارات القادمة" },
];

type PinToMenuGroup = "empty" | "list-limit" | "section-limit" | "arabic";

export type PinToMenuState = {
  id: string;
  width: number;
  x: number;
  y: number;
  direction: "ltr" | "rtl";
  current: string | null;
  open?: boolean;
  parentOpen?: boolean;
  disabled?: boolean;
  iconSpacing?: boolean;
  group?: PinToMenuGroup;
};

export const pinToMenuStates: readonly PinToMenuState[] = [
  { id: "pin-to-menu-closed", width: 180, x: 16, y: 16, direction: "ltr", current: null, iconSpacing: true },
  { id: "pin-to-menu-unpinned", width: 180, x: 570, y: 16, direction: "ltr", current: null, parentOpen: true, open: true },
  { id: "pin-to-menu-default", width: 180, x: 16, y: 192, direction: "ltr", current: DEFAULT_PIN_LIST, parentOpen: true, open: true },
  { id: "pin-to-menu-custom", width: 180, x: 570, y: 192, direction: "ltr", current: "work", parentOpen: true, open: true, iconSpacing: true },
  { id: "pin-to-menu-disabled", width: 180, x: 16, y: 368, direction: "ltr", current: "work", parentOpen: true, disabled: true },
  { id: "pin-to-menu-narrow", width: 144, x: 570, y: 368, direction: "ltr", current: "review", parentOpen: true, open: true },
  { id: "pin-to-menu-collapsed", width: 180, x: 16, y: 544, direction: "ltr", current: null, parentOpen: true },
  { id: "pin-to-menu-rtl", width: 180, x: 570, y: 544, direction: "rtl", current: "work", parentOpen: true, open: true },
  { id: "pin-to-menu-empty", width: 180, x: 16, y: 16, direction: "ltr", current: null, parentOpen: true, open: true, group: "empty" },
  { id: "pin-to-menu-list-limit", width: 180, x: 16, y: 16, direction: "ltr", current: "work", parentOpen: true, open: true, group: "list-limit" },
  { id: "pin-to-menu-section-limit", width: 180, x: 16, y: 16, direction: "ltr", current: "missing", parentOpen: true, open: true, group: "section-limit" },
  { id: "pin-to-menu-arabic", width: 180, x: 570, y: 16, direction: "rtl", current: "review", parentOpen: true, open: true, group: "arabic" },
];

export const visiblePinToMenuStates = (unit: string) => pinToMenuStates.filter((state) =>
  state.group ? unit === state.id : unit === "pin-to-menu",
);

export function pinListsForFixture(group?: PinToMenuGroup) {
  if (group === "empty") return [];
  if (group === "list-limit") {
    return Array.from({ length: SIDEBAR_PIN_LISTS_MAX }, (_, index) => ({ id: `list${index}`, name: `List ${index + 1}` }));
  }
  return pinToLists;
}

export const pinToMenuKeys = {
  parent: "chat.messageBody.actions.moreActions",
  trigger: "sessions.sidebar.pinTo.label",
  default: "sessions.sidebar.activity.pinnedTitle",
  new: "sessions.sidebar.pinTo.newList",
  unpin: "sessions.sidebar.session.menu.unpin",
} as const;
