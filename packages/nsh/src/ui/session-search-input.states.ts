export type SessionSearchInputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  placeholderKey:
    | "sessions.sidebar.header.search.placeholder"
    | "sessions.archivePage.searchPlaceholder"
    | "settings.common.sidebar.searchPlaceholder"
    | "mobile.sessions.search.placeholder";
  clearKey?: "mobile.sessions.clearSearchAria";
  labelKey?: "sessions.sidebar.header.actions.searchSessions";
  trailingCount?: number;
  closable?: boolean;
  props: {
    value: string;
    active?: boolean;
    mobile?: boolean;
    debounceMs?: number;
    quiet?: boolean;
  };
};

export const SESSION_SEARCH_CLEAR_KEY = "sessions.sidebar.header.search.clear";
export const SESSION_SEARCH_PLACEHOLDER_KEY = "sessions.sidebar.header.search.placeholder";
export const SESSION_SEARCH_EXTERNAL_VALUE = "external";
export const SESSION_SEARCH_LIVE_ID = "session-search-input-live";

const SIDEBAR = SESSION_SEARCH_PLACEHOLDER_KEY;
const SHORT = "settings.common.sidebar.searchPlaceholder";
const MOBILE = "mobile.sessions.search.placeholder";
const LONG_VALUE = "Огляд дизайну бічної панелі та пошуку сесій, що не вміщується в один рядок поля";

export const sessionSearchInputStates: readonly SessionSearchInputState[] = [
  { id: "session-search-input-empty", width: 320, direction: "ltr", placeholderKey: SIDEBAR, props: { value: "" } },
  { id: "session-search-input-filled", width: 320, direction: "ltr", placeholderKey: SIDEBAR, props: { value: "design review" } },
  { id: "session-search-input-long", width: 320, direction: "ltr", placeholderKey: SIDEBAR, props: { value: LONG_VALUE } },
  { id: "session-search-input-labelled", width: 320, direction: "ltr", placeholderKey: SHORT, labelKey: "sessions.sidebar.header.actions.searchSessions", props: { value: "" } },
  { id: "session-search-input-archive", width: 320, direction: "ltr", placeholderKey: "sessions.archivePage.searchPlaceholder", props: { value: "" } },
  { id: "session-search-input-trailing", width: 320, direction: "ltr", placeholderKey: SIDEBAR, trailingCount: 3, props: { value: "review" } },
  { id: "session-search-input-inactive", width: 320, direction: "ltr", placeholderKey: SIDEBAR, closable: true, props: { value: "design review", active: false } },
  { id: "session-search-input-quiet", width: 320, direction: "ltr", placeholderKey: SHORT, labelKey: "sessions.sidebar.header.actions.searchSessions", props: { value: "", quiet: true } },
  { id: "session-search-input-quiet-filled", width: 320, direction: "ltr", placeholderKey: SHORT, labelKey: "sessions.sidebar.header.actions.searchSessions", props: { value: "review", quiet: true } },
  { id: "session-search-input-mobile", width: 320, direction: "ltr", placeholderKey: MOBILE, clearKey: "mobile.sessions.clearSearchAria", props: { value: "", mobile: true } },
  { id: "session-search-input-mobile-filled", width: 320, direction: "ltr", placeholderKey: MOBILE, clearKey: "mobile.sessions.clearSearchAria", props: { value: "review", mobile: true } },
  { id: "session-search-input-narrow", width: 160, direction: "ltr", placeholderKey: SIDEBAR, props: { value: LONG_VALUE } },
  { id: "session-search-input-rtl", width: 320, direction: "rtl", placeholderKey: SIDEBAR, props: { value: "مراجعة التصميم" } },
];
