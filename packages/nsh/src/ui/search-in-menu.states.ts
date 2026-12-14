import type { SearchScope } from "@/lib/search/omniQuery";

export type SearchInMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { scope: SearchScope; mobile?: boolean };
  action?: "save" | "disabled";
};

export const searchInMenuStates: readonly SearchInMenuState[] = [
  { id: "search-in-menu-base", width: 240, direction: "ltr", props: { scope: "everything" } },
  { id: "search-in-menu-titles", width: 240, direction: "ltr", props: { scope: "titles" }, action: "save" },
  { id: "search-in-menu-mobile", width: 240, direction: "ltr", props: { scope: "user", mobile: true } },
  { id: "search-in-menu-narrow", width: 144, direction: "ltr", props: { scope: "assistant" }, action: "disabled" },
  { id: "search-in-menu-fallback", width: 240, direction: "ltr", props: { scope: "reasoning" } },
  { id: "search-in-menu-rtl", width: 240, direction: "rtl", props: { scope: "everything" } },
];

export const searchInMenuScopes: readonly SearchScope[] = ["everything", "titles", "user", "assistant"];

export const searchInMenuActionKeys = {
  save: "sessions.sidebar.sections.saveSearch",
  disabled: "search.omni.searchIn.actions",
} as const;
