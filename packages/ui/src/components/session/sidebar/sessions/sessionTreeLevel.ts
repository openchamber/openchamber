import type { SessionSidebarRow } from '../sessionSidebarRowModel';

type TreeLevelRow = Pick<SessionSidebarRow, 'kind'> & { depth?: number };

export const sessionTreeLevelOf = (row: TreeLevelRow): number | null => {
  switch (row.kind) {
    case 'group-header':
    case 'folder-header':
    case 'draft':
    case 'remote-session':
    case 'session':
    case 'run':
    case 'show-control':
    case 'status':
    case 'empty':
      return row.depth ?? null;
    default: return null;
  }
};
