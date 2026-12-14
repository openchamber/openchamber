import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";

export type SidebarFilesTreeFileRowFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  node: FileNode;
  depth: number;
  isExpanded?: boolean;
  isActive?: boolean;
  isOpen?: boolean;
  status?: FileTreeGitStatus | null;
  badge?: { modified: number; added: number } | null;
  isDropTarget?: boolean;
  isDragSource?: boolean;
  readOnly?: boolean;
  browserClient?: boolean;
};

export const FILE_ROW_ROOT = "/workspace/openchamber";

const dir = (path: string): FileNode => ({ name: path.split("/").pop() ?? path, path: `${FILE_ROW_ROOT}/${path}`, type: "directory" });
const file = (path: string): FileNode => {
  const name = path.split("/").pop() ?? path;
  return { name, path: `${FILE_ROW_ROOT}/${path}`, type: "file", extension: name.split(".").pop() };
};

export const sidebarFilesTreeFileRowStates: readonly SidebarFilesTreeFileRowFixtureState[] = [
  { id: "sidebar-files-tree-file-row-folder-open", width: 280, direction: "ltr", node: dir("packages"), depth: 0, isExpanded: true, badge: { modified: 3, added: 1 } },
  { id: "sidebar-files-tree-file-row-folder-closed", width: 280, direction: "ltr", node: dir("packages/docs"), depth: 1 },
  { id: "sidebar-files-tree-file-row-file", width: 280, direction: "ltr", node: file("packages/ui/package.json"), depth: 2 },
  { id: "sidebar-files-tree-file-row-active", width: 280, direction: "ltr", node: file("packages/ui/src/App.tsx"), depth: 2, isActive: true, isOpen: true, status: "git-modified" },
  { id: "sidebar-files-tree-file-row-open-added", width: 280, direction: "ltr", node: file("packages/ui/src/new-file.ts"), depth: 2, isOpen: true, status: "git-added" },
  { id: "sidebar-files-tree-file-row-deleted", width: 280, direction: "ltr", node: file("packages/ui/src/old.css"), depth: 2, status: "git-deleted" },
  { id: "sidebar-files-tree-file-row-drop-target", width: 280, direction: "ltr", node: dir("assets"), depth: 0, isDropTarget: true },
  { id: "sidebar-files-tree-file-row-drag-source", width: 280, direction: "ltr", node: file("README.md"), depth: 0, isDragSource: true },
  { id: "sidebar-files-tree-file-row-read-only", width: 280, direction: "ltr", node: file("LICENSE"), depth: 0, readOnly: true },
  { id: "sidebar-files-tree-file-row-browser-client", width: 280, direction: "ltr", node: file("docs/guide.md"), depth: 1, browserClient: true },
  { id: "sidebar-files-tree-file-row-folder-read-only", width: 280, direction: "ltr", node: dir("vendor"), depth: 0, readOnly: true, badge: { modified: 0, added: 2 } },
  { id: "sidebar-files-tree-file-row-long", width: 280, direction: "ltr", node: file("packages/ui/src/a-file-name-long-enough-to-run-past-the-tree-pane.tsx"), depth: 3, status: "git-modified" },
  { id: "sidebar-files-tree-file-row-narrow", width: 120, direction: "ltr", node: file("packages/ui/src/App.tsx"), depth: 2, isOpen: true, status: "git-modified" },
  { id: "sidebar-files-tree-file-row-rtl", width: 280, direction: "rtl", node: file("packages/ui/src/App.tsx"), depth: 2, isActive: true, status: "git-added" },
];

export const fileRowPermissions = { canRename: true, canCreateFile: true, canCreateFolder: true, canDelete: true, canReveal: true };
export const fileRowNoPermissions = { canRename: false, canCreateFile: false, canCreateFolder: false, canDelete: false, canReveal: false };
