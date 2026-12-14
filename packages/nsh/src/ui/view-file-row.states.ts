import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";

export type ViewFileRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    node: FileNode;
    isExpanded: boolean;
    isActive: boolean;
    alwaysShowActions: boolean;
    depth: number;
    isOpen: boolean;
    status?: FileTreeGitStatus | null;
    badge?: { modified: number; added: number } | null;
    permissions: { canRename: boolean; canCreateFile: boolean; canCreateFolder: boolean; canDelete: boolean; canReveal: boolean };
    canUpload: boolean;
    download: boolean;
    browserClient?: boolean;
    mobile?: boolean;
  };
};

export const VIEW_FILE_ROW_ROOT = "/workspace/openchamber";

const ALL = { canRename: true, canCreateFile: true, canCreateFolder: true, canDelete: true, canReveal: true };
const NONE = { canRename: false, canCreateFile: false, canCreateFolder: false, canDelete: false, canReveal: false };

const file = (path: string, extension: string): FileNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path: `${VIEW_FILE_ROW_ROOT}/${path}`,
  type: "file",
  extension,
});

const folder = (path: string): FileNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path: `${VIEW_FILE_ROW_ROOT}/${path}`,
  type: "directory",
});

const base = {
  isExpanded: false,
  isActive: false,
  alwaysShowActions: false,
  depth: 0,
  isOpen: false,
  permissions: ALL,
  canUpload: true,
  download: true,
};

export const viewFileRowStates: readonly ViewFileRowState[] = [
  { id: "view-file-row-file", width: 280, direction: "ltr", props: { ...base, node: file("README.md", "md") } },
  {
    id: "view-file-row-active",
    width: 280,
    direction: "ltr",
    props: { ...base, node: file("src/index.ts", "ts"), isActive: true, isOpen: true, status: "git-modified", depth: 1 },
  },
  { id: "view-file-row-added", width: 280, direction: "ltr", props: { ...base, node: file("src/new-file.tsx", "tsx"), status: "git-added", depth: 1 } },
  { id: "view-file-row-folder", width: 280, direction: "ltr", props: { ...base, node: folder("packages"), badge: { modified: 2, added: 1 } } },
  { id: "view-file-row-folder-open", width: 280, direction: "ltr", props: { ...base, node: folder("packages/ui/src"), isExpanded: true, depth: 2 } },
  {
    id: "view-file-row-read-only",
    width: 280,
    direction: "ltr",
    props: { ...base, node: file("LICENSE", ""), permissions: NONE, canUpload: false, download: false },
  },
  {
    id: "view-file-row-long-name",
    width: 180,
    direction: "ltr",
    props: { ...base, node: file("docs/a-very-long-file-name-that-overflows-the-tree-pane.md", "md"), depth: 1, alwaysShowActions: true },
  },
  { id: "view-file-row-browser-client", width: 280, direction: "ltr", props: { ...base, node: file("docs/guide.md", "md"), depth: 1, browserClient: true } },
  { id: "view-file-row-mobile", width: 280, direction: "ltr", props: { ...base, node: file("src/app.ts", "ts"), depth: 1, mobile: true, alwaysShowActions: true } },
  {
    id: "view-file-row-folder-read-only",
    width: 280,
    direction: "ltr",
    props: { ...base, node: folder("vendor"), permissions: NONE, canUpload: false, download: false, badge: { modified: 0, added: 3 } },
  },
  { id: "view-file-row-rtl", width: 280, direction: "rtl", props: { ...base, node: file("מסמכים/הוראות.md", "md"), depth: 1, isActive: true } },
];
