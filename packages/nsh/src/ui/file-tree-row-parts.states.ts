import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";

type RowEnd =
  | { kind: "empty" }
  | { kind: "markers"; isOpen: boolean; status: FileTreeGitStatus | null | undefined }
  | { kind: "status"; code: string; color: string }
  | { kind: "badge"; modified: number; added: number };

type RowPartsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  depth: number;
  name: string;
  expanded?: boolean;
  selected?: boolean;
  end: RowEnd;
};

const PREFIX = "file-tree-row-parts";

export const statusLabelKey = "diffView.change.renamed";

export const fileTreeRowPartsStates: readonly RowPartsState[] = [
  { id: `${PREFIX}-root`, width: 320, direction: "ltr", depth: 0, name: "src", expanded: false, end: { kind: "empty" } },
  { id: `${PREFIX}-expanded`, width: 320, direction: "ltr", depth: 2, name: "components", expanded: true, end: { kind: "badge", modified: 2, added: 13 } },
  { id: `${PREFIX}-badge-modified`, width: 320, direction: "ltr", depth: 1, name: "styles", expanded: false, end: { kind: "badge", modified: 10000, added: 0 } },
  { id: `${PREFIX}-badge-added`, width: 320, direction: "ltr", depth: 1, name: "tests", expanded: false, end: { kind: "badge", modified: 0, added: 4 } },
  { id: `${PREFIX}-badge-empty`, width: 320, direction: "ltr", depth: 1, name: "assets", expanded: false, end: { kind: "badge", modified: 0, added: 0 } },
  { id: `${PREFIX}-closed`, width: 320, direction: "ltr", depth: 0, name: "README.md", end: { kind: "markers", isOpen: false, status: null } },
  { id: `${PREFIX}-open`, width: 320, direction: "ltr", depth: 1, name: "main.ts", end: { kind: "markers", isOpen: true, status: undefined } },
  { id: `${PREFIX}-modified`, width: 320, direction: "ltr", depth: 2, name: "button.tsx", selected: true, end: { kind: "markers", isOpen: true, status: "git-modified" } },
  { id: `${PREFIX}-added`, width: 320, direction: "ltr", depth: 1, name: "types.ts", end: { kind: "markers", isOpen: false, status: "git-added" } },
  { id: `${PREFIX}-deleted`, width: 320, direction: "ltr", depth: 1, name: "old.css", end: { kind: "markers", isOpen: false, status: "git-deleted" } },
  { id: `${PREFIX}-status`, width: 320, direction: "ltr", depth: 1, name: "renamed.ts", end: { kind: "status", code: "R", color: "var(--status-info)" } },
  { id: `${PREFIX}-narrow`, width: 136, direction: "ltr", depth: 2, name: "app.ts", end: { kind: "markers", isOpen: true, status: "git-added" } },
  { id: `${PREFIX}-rtl-closed`, width: 320, direction: "rtl", depth: 2, name: "مستندات", expanded: false, end: { kind: "badge", modified: 3, added: 15 } },
  { id: `${PREFIX}-rtl-expanded`, width: 630, direction: "rtl", depth: 2, name: "دليل بيئة التطوير المحلية وإعدادات المشروع والملفات المشتركة", expanded: true, end: { kind: "badge", modified: 0, added: 3 } },
];
