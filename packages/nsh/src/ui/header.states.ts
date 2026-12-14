export const HEADER_SESSION = "ses_nsh_header";
export const HEADER_TITLE = "Перевірка довгої назви розмови в заголовку";
export const HEADER_DIRECTORY = "/workspace/example";
export const HEADER_PROJECT = { id: "header-fixture", path: HEADER_DIRECTORY, label: "Example" };

export const headerStates = [
  { id: "header-base", width: 660, direction: "ltr" },
  { id: "header-narrow", width: 272, direction: "ltr" },
  { id: "header-rtl", width: 660, direction: "rtl" },
] as const;

export const headerModes = [
  "chat", "sidebar-closed", "draft", "tabs", "archive", "catalog", "scheduled", "usage",
  "source-board", "overview", "worktrees", "work-inline", "work-overlay", "work-overlay-open",
] as const;
export type HeaderMode = typeof headerModes[number];
