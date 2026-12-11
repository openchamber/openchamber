import { nodeIdOfLocation } from '@/lib/locations/location';
import { collectGroupActivityNodes } from './sessions/collapsedActivityState';
import type { SessionSidebarRow, SessionSidebarRowModelArgs, SessionSidebarWorkEntry } from './sessionSidebarRowModel';

export type SessionSidebarBlock =
  | SessionSidebarComputer
  | { kind: 'pages'; pages: readonly { id: string; open: boolean }[] }
  | { kind: 'chats' }
  | { kind: 'pinned'; machine?: { id: string; nodeId: string; name: string; entries: readonly SessionSidebarWorkEntry[] } }
  | { kind: 'work' }
  | { kind: 'custom'; id: string; name: string; entries: readonly SessionSidebarWorkEntry[]; hideWhenEmpty: boolean; preview: boolean; pending?: 'loading' | 'failed' }
  | SessionSidebarProjectGroup
  | { kind: 'projects'; excludedProjectIds?: ReadonlySet<string> };

export type SessionSidebarProjectGroup = { kind: 'project-group'; id: string; name: string; projectIds: readonly string[]; hideWhenEmpty: boolean; preview: boolean };

type SessionSidebarComputer = { kind: 'computer'; nodeId: string | null; name: string };

export const sidebarComputerKey = (nodeId: string | null): `computer:${string}` => `computer:${nodeId ?? 'hub'}`;

export const headedMachineOf = ({ blocks, machineNodes }: Pick<SessionSidebarRowModelArgs, 'blocks' | 'machineNodes'>, serverId: string | null): string | undefined => {
  if (!serverId) return undefined;
  return blocks?.flatMap((block) => (block.kind === 'computer' && block.nodeId ? [block.nodeId] : [])).find((nodeId) => machineNodes?.get(nodeId)?.serverId === serverId);
};

export const computerHeadingRow = (
  { nodeId, name }: SessionSidebarComputer,
  { collapsedActivities, sections, chatGroup }: Pick<SessionSidebarRowModelArgs, 'collapsedActivities' | 'sections' | 'chatGroup'>,
): Omit<Extract<SessionSidebarRow, { kind: 'caption' }>, 'estimateSize'> => {
  const caption = sidebarComputerKey(nodeId);
  const collapsed = collapsedActivities.has(caption);
  const groups = !collapsed ? [] : [
    ...(nodeId === null && chatGroup ? [chatGroup] : []),
    ...sections.flatMap((section) => (nodeIdOfLocation(section.project.normalizedPath) === nodeId ? section.groups : [])),
  ];
  return { kind: 'caption', key: `caption:${caption}`, caption, collapsed, label: name, computer: { nodeId }, collapsedNodes: collapsed ? collectGroupActivityNodes(groups) : undefined };
};
