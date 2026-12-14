export const magicPromptsSidebarLocale = "uk";

export const magicPromptsSidebarStates = [
  { id: "magic-prompts-sidebar-base", width: 304, height: 744, direction: "ltr", onItemSelect: true },
  { id: "magic-prompts-sidebar-narrow", width: 196, height: 380, direction: "ltr", onItemSelect: false },
  { id: "magic-prompts-sidebar-rtl", width: 304, height: 744, direction: "rtl", onItemSelect: true },
] as const;

export const unmatchedPromptSelection = {
  id: "magic-prompts-sidebar-unmatched",
  props: { selectedPromptId: "" },
} as const;
