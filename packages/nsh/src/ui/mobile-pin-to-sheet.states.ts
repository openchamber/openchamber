import { DEFAULT_PIN_LIST, SIDEBAR_PIN_LISTS_MAX, SIDEBAR_SECTIONS_MAX } from "@/lib/sidebarSections";
import type { SidebarPinList } from "@/lib/sidebarSections";

export type MobilePinToSheetState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  open: boolean;
  current: string | null;
  pinLists: readonly SidebarPinList[];
  customSectionCount: number;
};

const lists = [
  { id: "release", name: "Release" },
  { id: "triage", name: "Triage" },
];
const base: Omit<MobilePinToSheetState, "id"> = {
  width: 1280,
  direction: "ltr",
  locale: "en",
  open: true,
  current: null,
  pinLists: lists,
  customSectionCount: 0,
};

export const mobilePinToSheetStates: readonly MobilePinToSheetState[] = [
  { ...base, id: "mobile-pin-to-sheet-base", current: "triage" },
  { ...base, id: "mobile-pin-to-sheet-closed", open: false },
  { ...base, id: "mobile-pin-to-sheet-unpinned" },
  { ...base, id: "mobile-pin-to-sheet-default", current: DEFAULT_PIN_LIST },
  { ...base, id: "mobile-pin-to-sheet-named", current: "release" },
  { ...base, id: "mobile-pin-to-sheet-stale", current: "removed" },
  { ...base, id: "mobile-pin-to-sheet-empty", pinLists: [] },
  { ...base, id: "mobile-pin-to-sheet-sections-full", customSectionCount: SIDEBAR_SECTIONS_MAX },
  {
    ...base,
    id: "mobile-pin-to-sheet-lists-full",
    current: DEFAULT_PIN_LIST,
    pinLists: Array.from({ length: SIDEBAR_PIN_LISTS_MAX }, (_, i) => ({ id: `list-${i + 1}`, name: `List ${i + 1}` })),
  },
  {
    ...base,
    id: "mobile-pin-to-sheet-narrow",
    width: 320,
    current: "release",
    pinLists: [{ id: "release", name: "Release coordination, customer follow-ups, and maintenance" }, lists[1]],
  },
  {
    ...base,
    id: "mobile-pin-to-sheet-rtl",
    direction: "rtl",
    locale: "ar",
    current: "release",
    pinLists: [{ id: "release", name: "متابعة الإصدار والتنسيق مع فريق الدعم" }, lists[1]],
  },
];

export function mobilePinToSheetState(id: string | null | undefined): MobilePinToSheetState {
  return mobilePinToSheetStates.find((state) => state.id === id) ?? mobilePinToSheetStates[0];
}

export function mobilePinToSheetParts(state: MobilePinToSheetState): string[] {
  return [
    "pinned",
    ...state.pinLists.map((list) => `list-${list.id}`),
    ...(state.pinLists.length < SIDEBAR_PIN_LISTS_MAX && state.customSectionCount < SIDEBAR_SECTIONS_MAX ? ["new-list"] : []),
    ...(state.current ? ["unpin"] : []),
  ];
}
