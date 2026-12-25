import type { CloneRecovery } from "./directory-explorer-dialog.types";

export type BrowseEntry = { name: string; path: string };

export type BrowseRow = {
  value: string;
  name: string;
  path: string;
  added: boolean;
  linkTarget: { label: string; path: string } | null;
};

export type ExplorerView = "folder" | "opencode" | "clone";
export const LOADING_MESSAGE_DELAY_MS = 200;

export const NO_RECOVERY: CloneRecovery = {
  entry: undefined,
  blocked: true,
  start: () => null,
  refresh: async () => {},
  cancel: async () => {},
};

export const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);
