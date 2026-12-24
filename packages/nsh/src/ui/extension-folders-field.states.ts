export const EXTENSION_FOLDERS_HOME = "/Users/dev";

export type ExtensionFoldersFieldState =
  | { kind: "section"; id: string; width: number; direction: "ltr" | "rtl"; folders: string[]; busy: boolean }
  | { kind: "install"; id: string; width: number; direction: "ltr" | "rtl"; folders: string[]; draft: string };

const LONG_PATH = "/Users/dev/projects/clients/northwind/infrastructure/terraform-modules/shared-networking";

export const extensionFoldersFieldStates: readonly ExtensionFoldersFieldState[] = [
  { kind: "section", id: "extension-folders-field-empty", width: 420, direction: "ltr", folders: [], busy: false },
  { kind: "section", id: "extension-folders-field-folders", width: 420, direction: "ltr", folders: ["/Users/dev/projects/work", "/opt/shared/repos"], busy: false },
  { kind: "section", id: "extension-folders-field-long", width: 420, direction: "ltr", folders: [LONG_PATH], busy: false },
  { kind: "section", id: "extension-folders-field-busy", width: 420, direction: "ltr", folders: ["/Users/dev/projects/work"], busy: true },
  { kind: "install", id: "extension-folders-field-install", width: 420, direction: "ltr", folders: [], draft: "" },
  { kind: "install", id: "extension-folders-field-install-draft", width: 420, direction: "ltr", folders: ["/Users/dev/notes"], draft: "~/projects/work" },
  { kind: "install", id: "extension-folders-field-install-invalid", width: 420, direction: "ltr", folders: [], draft: "projects/work" },
  { kind: "install", id: "extension-folders-field-install-long", width: 420, direction: "ltr", folders: [LONG_PATH], draft: "" },
  { kind: "section", id: "extension-folders-field-narrow", width: 220, direction: "ltr", folders: ["/Users/dev/projects/work", LONG_PATH], busy: false },
  { kind: "install", id: "extension-folders-field-rtl", width: 420, direction: "rtl", folders: ["/Users/dev/projects/work"], draft: "~/projects/work" },
];

export const extensionFoldersDisplay = (path: string): string =>
  path.startsWith(`${EXTENSION_FOLDERS_HOME}/`) ? `~/${path.slice(EXTENSION_FOLDERS_HOME.length + 1)}` : path;

export const extensionFoldersGuest = (id: string, folders: string[]) => ({
  id: `folders-${id}`,
  name: "Folders",
  icon: "",
  capabilities: { requested: [], granted: [] },
  folders,
});
