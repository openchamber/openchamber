import type { MobileSidebarFocusChipProps } from "./mobile-sidebar-focus-chip";

export type MobileSidebarFocusChipState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<MobileSidebarFocusChipProps, "focus">;
};

export const mobileSidebarFocusChipFixtureLocale = "fr";
export const attentionFocus = { filter: "attention" } as const;

export const mobileSidebarFocusChipStates: readonly MobileSidebarFocusChipState[] = [
  { id: "mobile-sidebar-focus-chip-base", width: 320, direction: "ltr", props: { focus: attentionFocus } },
  { id: "mobile-sidebar-focus-chip-empty", width: 320, direction: "ltr", props: { focus: null } },
  { id: "mobile-sidebar-focus-chip-narrow", width: 176, direction: "ltr", props: { focus: attentionFocus } },
  { id: "mobile-sidebar-focus-chip-rtl", width: 320, direction: "rtl", props: { focus: attentionFocus } },
];
