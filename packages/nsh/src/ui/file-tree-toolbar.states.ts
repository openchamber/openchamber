import type { FileTreeToolbarProps } from "./file-tree-toolbar";

type Inputs = Pick<FileTreeToolbarProps,
  "root" | "currentDirectory" | "canCreateFile" | "canCreateFolder" | "canUpload" | "isUploading" | "showGitignored">;

type State = { id: string; width: number; direction: "ltr" | "rtl"; props: Inputs };

const defaults: Inputs = {
  root: "/workspace/openchamber",
  currentDirectory: "/workspace/openchamber/packages/ui/src/components/layout/sidebarFilesTree",
  canCreateFile: true,
  canCreateFolder: true,
  canUpload: true,
  isUploading: false,
  showGitignored: false,
};

function state(name: string, props: Partial<Inputs> = {}, width = 320, direction: State["direction"] = "ltr"): State {
  return { id: `file-tree-toolbar-${name}`, width, direction, props: { ...defaults, ...props } };
}

export const fileTreeToolbarLocale = "de";

export const fileTreeToolbarStates: readonly State[] = [
  state("base"),
  state("no-add", { canCreateFile: false, canCreateFolder: false, canUpload: false }),
  state("file-only", { canCreateFolder: false, canUpload: false }),
  state("folder-only", { canCreateFile: false, canUpload: false }),
  state("upload-only", { canCreateFile: false, canCreateFolder: false }),
  state("no-root", { root: "" }),
  state("uploading", { isUploading: true }),
  state("gitignored", { showGitignored: true }),
  state("narrow", {}, 64),
  state("rtl", {}, 320, "rtl"),
];
