import type { SessionSidebarBlock } from '../sessionSidebarBlocks';
import type { SessionSidebarActivityKey, SessionSidebarRow, SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import type { SessionNode } from '../types';
import { collectWorkEntryActivityNodes } from '../sessions/collapsedActivityState';
import { SECTION_HEADER_ESTIMATE, STATUS_ESTIMATE } from '../sessionSidebarRowSizes';

type WorkstreamBlock = Extract<SessionSidebarBlock, { kind: 'workstreams' }>;
type Workstream = WorkstreamBlock['workstreams'][number];

export const appendWorkstreamRows = (block: WorkstreamBlock, context: {
  collapsedActivities: ReadonlySet<string>;
  push: (row: SessionSidebarRow) => void;
  keyFor: (base: string) => string;
  appendActivityHeader: (activityKey: SessionSidebarActivityKey, named?: { label: string; preview: boolean }, loading?: boolean, getCollapsedNodes?: () => readonly SessionNode[]) => boolean;
  appendWorkEntries: (entries: readonly SessionSidebarWorkEntry[], containerKey: string, zoneScopeKey: string | undefined, limited?: boolean) => void;
}): void => {
  const { collapsedActivities, push, keyFor } = context;
  const activeWorkstreams = block.workstreams.filter((workstream) => workstream.archivedAt === undefined);
  const archivedWorkstreams = block.workstreams.filter((workstream) => workstream.archivedAt !== undefined);
  const allNodes = (): readonly SessionNode[] => block.workstreams.flatMap((workstream) => collectWorkEntryActivityNodes(workstream.entries));
  if (context.appendActivityHeader('workstreams', undefined, undefined, allNodes)) return;
  if (activeWorkstreams.length === 0) {
    push({ kind: 'empty', key: 'activity:workstreams:empty', estimateSize: STATUS_ESTIMATE, emptyKind: 'workstreams', depth: 1 });
  }
  const appendWorkstream = (workstream: Workstream): void => {
    const caption: `workstream:${string}` = `workstream:${workstream.id}`;
    const collapsed = collapsedActivities.has(caption);
    const nodes = collectWorkEntryActivityNodes(workstream.entries);
    push({
      kind: 'caption',
      key: keyFor(`caption:${caption}`),
      estimateSize: SECTION_HEADER_ESTIMATE,
      caption,
      collapsed,
      label: workstream.name,
      nested: true,
      collapsedNodes: collapsed ? nodes : undefined,
    });
    if (collapsed || workstream.entries.length === 0) return;
    const containerKey = `workstream:${workstream.id}`;
    context.appendWorkEntries(workstream.entries, containerKey, containerKey, true);
  };
  for (const workstream of activeWorkstreams) appendWorkstream(workstream);
  if (archivedWorkstreams.length === 0) return;
  const archivedCaption = 'workstreams-archived';
  const archivedCollapsed = collapsedActivities.has(archivedCaption);
  push({
    kind: 'caption',
    key: keyFor(`caption:${archivedCaption}`),
    estimateSize: SECTION_HEADER_ESTIMATE,
    caption: archivedCaption,
    collapsed: archivedCollapsed,
    nested: true,
    collapsedNodes: archivedCollapsed
      ? archivedWorkstreams.flatMap((workstream) => collectWorkEntryActivityNodes(workstream.entries))
      : undefined,
  });
  if (archivedCollapsed) return;
  for (const workstream of archivedWorkstreams) appendWorkstream(workstream);
};
