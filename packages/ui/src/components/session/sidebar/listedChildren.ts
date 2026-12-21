import type { Session } from '@/lib/opencode/model';
import { isSubagentSession } from '@/lib/sessionWorkLineage';
import { isWorkflowAgentSession } from '@/lib/sessionWorkflowMetadata';
import type { SessionNode } from './types';

export const isListedChildSession = (session: Session, showSubagentSessions: boolean): boolean => (
  !isWorkflowAgentSession(session)
  && (showSubagentSessions || !isSubagentSession(session))
);

const shownAsChildRow = (child: SessionNode, showSubagentSessions: boolean): boolean => !child.unlisted && isListedChildSession(child.session, showSubagentSessions);

export const listedChildren = (node: SessionNode, showSubagentSessions = true): readonly SessionNode[] => (
  node.children.some((child) => !shownAsChildRow(child, showSubagentSessions))
    ? node.children.filter((child) => shownAsChildRow(child, showSubagentSessions))
    : node.children
);

export const listedRoots = (nodes: readonly SessionNode[], showSubagentSessions: boolean): readonly SessionNode[] => (
  showSubagentSessions ? nodes : nodes.filter((node) => !isSubagentSession(node.session))
);

const holdsSession = (root: SessionNode, sessionId: string): boolean => {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.session.id === sessionId) return true;
    stack.push(...node.children);
  }
  return false;
};

type ChildListPage = {
  shown: SessionNode[];
  control: { more: boolean; fewer: boolean; hiddenNodes: SessionNode[]; currentCount: number; requestedCount: number; increment: number } | null;
};

export const pageChildList = (
  children: readonly SessionNode[],
  batchSize: number,
  visibleCount: number | undefined,
  openNestedSessionId: string | null,
): ChildListPage => {
  const requested = Math.max(batchSize, visibleCount ?? batchSize);
  const batch = children.slice(0, requested);
  const past = children.slice(batch.length);
  const openPast = openNestedSessionId ? past.filter((child) => holdsSession(child, openNestedSessionId)) : [];
  const hiddenNodes = openPast.length > 0 ? past.filter((child) => !openPast.includes(child)) : past;
  const more = hiddenNodes.length > 0;
  const fewer = requested > batchSize && children.length > batchSize;
  return {
    shown: openPast.length > 0 ? [...batch, ...openPast] : batch,
    control: more || fewer ? { more, fewer, hiddenNodes, currentCount: batch.length, requestedCount: requested, increment: batchSize } : null,
  };
};
