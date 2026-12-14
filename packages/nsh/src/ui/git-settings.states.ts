type GitPreferences = {
  gitChangesViewMode?: "flat" | "tree";
  gitmojiEnabled?: boolean;
  filesViewShowGitignored?: boolean;
};

export type GitSettingsState = {
  id: `git-settings-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "fr";
  initial: GitPreferences;
  load: GitPreferences | "pending" | "failed";
  failSave?: boolean;
};

const base = {
  id: "git-settings-base",
  width: 320,
  direction: "ltr",
  locale: "en",
  initial: {},
  load: {},
} as const satisfies GitSettingsState;

export const gitSettingsFrames = [
  base,
  { ...base, id: "git-settings-narrow", width: 144 },
  { ...base, id: "git-settings-rtl", direction: "rtl" },
] as const satisfies readonly GitSettingsState[];

export const gitSettingsCases = [
  { ...base, id: "git-settings-loading", load: "pending" },
  { ...base, id: "git-settings-tree", load: { gitChangesViewMode: "tree", gitmojiEnabled: true } },
  { ...base, id: "git-settings-gitignored-on", initial: { filesViewShowGitignored: true } },
  { ...base, id: "git-settings-both-on", initial: { filesViewShowGitignored: true }, load: { gitmojiEnabled: true } },
  { ...base, id: "git-settings-saved-off", initial: { gitChangesViewMode: "tree", gitmojiEnabled: true }, load: { gitChangesViewMode: "flat", gitmojiEnabled: false } },
  { ...base, id: "git-settings-load-failed", initial: { gitChangesViewMode: "tree", gitmojiEnabled: true }, load: "failed" },
  { ...base, id: "git-settings-save-failed", failSave: true },
  { ...base, id: "git-settings-french", width: 144, locale: "fr" },
] as const satisfies readonly GitSettingsState[];

export const gitSettingsStates: readonly GitSettingsState[] = [...gitSettingsFrames, ...gitSettingsCases];
