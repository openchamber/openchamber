import { FilesystemError } from "@/lib/api/files-errors";

export type DirectoryExplorerDialogState = {
  id: string;
  width: number;
  height: number;
  surface: "desktop" | "mobile" | "vscode";
  direction: "ltr" | "rtl";
  listing: "folders" | "empty" | "loading" | "failure" | "denied" | "missing" | "symlink" | "opencode";
  open: boolean;
  single: boolean;
};

export const DIRECTORY_EXPLORER_HOME = "/Users/demo";

export const DIRECTORY_EXPLORER_PROJECTS = [
  { id: "proj_openchamber", path: "/Users/demo/projects/openchamber", label: "OpenChamber" },
];

const folder = (parent: string, name: string) => ({
  name,
  path: `${parent}/${name}`,
  isDirectory: true,
  isFile: false,
});

const file = (parent: string, name: string) => ({
  name,
  path: `${parent}/${name}`,
  isDirectory: false,
  isFile: true,
});

export const DIRECTORY_EXPLORER_LISTINGS = new Map([
  [
    "/Users/demo",
    [
      folder("/Users/demo", ".config"),
      folder("/Users/demo", "Desktop"),
      folder("/Users/demo", "Documents"),
      folder("/Users/demo", "projects"),
      file("/Users/demo", "notes.txt"),
    ],
  ],
  [
    "/Users/demo/projects",
    [
      folder("/Users/demo/projects", "openchamber"),
      folder("/Users/demo/projects", "website"),
      folder("/Users/demo/projects", "a-project-with-a-rather-long-folder-name-for-truncation"),
    ],
  ],
]);

export const listDirectoryExplorerFolder = async (path: string | null | undefined) => {
  const key = (path ?? "").replace(/\/+$/, "");
  return DIRECTORY_EXPLORER_LISTINGS.get(key) ?? [];
};

const shortcut = folder("/Users/demo/projects", "shortcut");
const linkedProject = "/Users/demo/projects/openchamber";
export const explorerCandidate = { name: "Imported from OpenCode", path: "/Users/demo/work/remote", parent: "/Users/demo/work" };

export function directoryExplorerReads(state: DirectoryExplorerDialogState, onRead?: (path: string) => void) {
  let failure = state.listing === "failure";
  return {
    list: async (path: string | null | undefined) => {
      const key = (path ?? "").replace(/\/+$/, "");
      onRead?.(key);
      if (key.endsWith("/projects")) {
        if (state.listing === "loading") return new Promise<Awaited<ReturnType<typeof listDirectoryExplorerFolder>>>(() => undefined);
        if (state.listing === "empty") return [];
        if (state.listing === "denied") throw new FilesystemError("Fixture access denied", { reason: "os-permission" });
        if (state.listing === "missing") throw new FilesystemError("Fixture path missing", { reason: "not-found" });
        if (failure) {
          failure = false;
          throw new FilesystemError("Fixture list failed", { reason: "invalid-response" });
        }
        if (state.listing === "symlink") return [...await listDirectoryExplorerFolder(path), shortcut];
      }
      return listDirectoryExplorerFolder(path);
    },
    realPaths: async (paths: string[]) => new Map(paths.map((path) => [path, state.listing === "symlink" && path === shortcut.path ? linkedProject : path])),
  };
}

const state = (name: string, changes: Partial<DirectoryExplorerDialogState> = {}): DirectoryExplorerDialogState => ({
  id: `directory-explorer-dialog-${name}`, width: 840, height: 640, surface: "desktop", direction: "ltr", listing: "folders", open: true, single: false, ...changes,
});
export const directoryExplorerDialogStates = [
  state("folder"), state("closed", { open: false }),
  state("empty", { listing: "empty" }), state("loading", { listing: "loading" }), state("failure", { listing: "failure" }),
  state("denied", { listing: "denied" }), state("missing", { listing: "missing" }), state("symlink", { listing: "symlink" }),
  state("opencode-place", { listing: "opencode" }), state("single", { single: true }),
  state("mobile", { surface: "mobile", width: 390, height: 720 }),
  state("vscode", { surface: "vscode" }), state("narrow", { width: 530 }), state("rtl", { direction: "rtl" }),
];
export const directoryExplorerDialogState = (id: string) => directoryExplorerDialogStates.find((entry) => entry.id === id) ?? directoryExplorerDialogStates[0];
