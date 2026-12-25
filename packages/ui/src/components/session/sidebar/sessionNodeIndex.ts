import type { Session } from '@/lib/opencode/model';
import type { SessionNode } from './types';

export type IndexedSessionNodes = {
  byId: ReadonlyMap<string, SessionNode>;
  sessionsById: ReadonlyMap<string, Session>;
  preorderIds: readonly string[];
  subtreeRangeByNode: ReadonlyMap<SessionNode, readonly [start: number, end: number]>;
};

export const indexNodes = (roots: readonly SessionNode[]): IndexedSessionNodes => {
  const byId = new Map<string, SessionNode>();
  const sessionsById = new Map<string, Session>();
  const preorderIds: string[] = [];
  const subtreeRangeByNode = new Map<SessionNode, readonly [start: number, end: number]>();
  const visit = (node: SessionNode): void => {
    byId.set(node.session.id, node);
    sessionsById.set(node.session.id, node.session);
    const start = preorderIds.length;
    preorderIds.push(node.session.id);
    for (const child of node.children) if (child) visit(child);
    subtreeRangeByNode.set(node, [start, preorderIds.length]);
  };
  for (const root of roots) visit(root);
  return { byId, sessionsById, preorderIds: Object.freeze(preorderIds), subtreeRangeByNode };
};
