import { setSidebarRetainedSessionIds } from '@/lib/sidebarRetainedSessions';
import { persistSidebarProjection } from '@/sync/sidebar-snapshot';
import type { SessionSidebarRow, SessionSidebarRowModel } from './sessionSidebarRowModel';
import type { SessionNode } from './types';
import { listedChildren } from './listedChildren';

const withFirstChild = (node: SessionNode, showSubagentSessions: boolean): readonly string[] => {
  const child = listedChildren(node, showSubagentSessions)[0];
  return child ? [node.session.id, child.session.id] : [node.session.id];
};

const sessionIdsOfRow = (row: SessionSidebarRow, showSubagentSessions: boolean): readonly string[] => {
  switch (row.kind) {
    case 'session': return withFirstChild(row.node, showSubagentSessions);
    case 'run': return row.laneNodes.map((node) => node.session.id);
    case 'folder-header': return row.nodes.map((node) => node.session.id);
    case 'group-header': return row.allSessions.slice(0, 1).map((session) => session.id);
    case 'show-control': return row.more ? row.hiddenNodes.slice(0, 1).map((node) => node.session.id) : [];
    default: return [];
  }
};

export const sidebarRowSessionIds = (model: SessionSidebarRowModel, showSubagentSessions = true): string[] => (
  [...new Set(model.rows.flatMap((row) => sessionIdsOfRow(row, showSubagentSessions)))]
);

export const retainSidebarRows = (model: SessionSidebarRowModel, temporary = false, showSubagentSessions = true): SessionSidebarRowModel => {
  if (!model.search && !temporary && setSidebarRetainedSessionIds(sidebarRowSessionIds(model, showSubagentSessions))) persistSidebarProjection();
  return model;
};
