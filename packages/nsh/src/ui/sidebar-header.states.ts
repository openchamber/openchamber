import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import type { SearchScope } from "@/lib/search/omniQuery";

export const SIDEBAR_HEADER_REACT_BUTTON_CLASS =
  "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md leading-none text-foreground hover:bg-interactive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed";

export const SIDEBAR_HEADER_NSH_BUTTON_CLASS =
  "h-6 w-6 items-center justify-center rounded-md text-foreground hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring";

export const SIDEBAR_HEADER_ICON_CLASS = "h-4 w-4";

export type SidebarHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    hideDirectoryControls: boolean;
    showProjectDisplayControls: boolean;
    showSectionControls: boolean;
    showPagesSection: boolean;
    sessionSearchQuery: string;
    searchScope: SearchScope;
    searchMatchCount: number | null;
    searchStatus: ContentSearchStatus;
  };
};

const base: SidebarHeaderState["props"] = {
  hideDirectoryControls: false,
  showProjectDisplayControls: true,
  showSectionControls: true,
  showPagesSection: true,
  sessionSearchQuery: "",
  searchScope: "everything",
  searchMatchCount: null,
  searchStatus: { kind: "idle" },
};

export const sidebarHeaderStates: readonly SidebarHeaderState[] = [
  { id: "sidebar-header-base", width: 300, direction: "ltr", props: base },
  { id: "sidebar-header-no-sections", width: 300, direction: "ltr", props: { ...base, showSectionControls: false } },
  { id: "sidebar-header-query", width: 300, direction: "ltr", props: { ...base, sessionSearchQuery: "auth" } },
  { id: "sidebar-header-search-only", width: 300, direction: "ltr", props: { ...base, hideDirectoryControls: true, sessionSearchQuery: "auth", searchMatchCount: 3 } },
  { id: "sidebar-header-search-one", width: 300, direction: "ltr", props: { ...base, hideDirectoryControls: true, sessionSearchQuery: "migration", searchMatchCount: 1 } },
  { id: "sidebar-header-search-empty", width: 300, direction: "ltr", props: { ...base, hideDirectoryControls: true } },
  { id: "sidebar-header-long-query", width: 300, direction: "ltr", props: { ...base, sessionSearchQuery: "a search query long enough to run past the end of the field and truncate" } },
  { id: "sidebar-header-no-project-display", width: 300, direction: "ltr", props: { ...base, showProjectDisplayControls: false } },
  { id: "sidebar-header-search-error", width: 300, direction: "ltr", props: { ...base, sessionSearchQuery: "token", searchStatus: { kind: "error" } } },
  { id: "sidebar-header-titles-scope", width: 300, direction: "ltr", props: { ...base, searchScope: "titles" } },
  { id: "sidebar-header-id-lookup", width: 300, direction: "ltr", props: { ...base, sessionSearchQuery: "ses_abc123" } },
  { id: "sidebar-header-narrow", width: 180, direction: "ltr", props: base },
  { id: "sidebar-header-rtl", width: 300, direction: "rtl", props: { ...base, sessionSearchQuery: "مصادقة" } },
];
