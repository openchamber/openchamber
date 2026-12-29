import { nodeIdOfLocation } from '@/lib/locations/location';
import type { SessionGroup, SessionNode } from './types';
import { collectGroupActivityNodes, collectWorkEntryActivityNodes } from './sessions/collapsedActivityState';
import type { SessionSidebarRow, SessionSidebarRowModelArgs, SessionSidebarWorkEntry } from './sessionSidebarRowModel';

export type SessionSidebarBlock =
  | SessionSidebarComputer
  | { kind: 'pages'; pages: readonly { id: string; open: boolean }[] }
  | { kind: 'chats'; machine?: { id: string; nodeId: string; name: string; group: SessionGroup } }
  | { kind: 'pinned'; machine?: { id: string; nodeId: string; name: string; entries: readonly SessionSidebarWorkEntry[] } }
  | { kind: 'work' }
  | { kind: 'custom'; id: string; name: string; entries: readonly SessionSidebarWorkEntry[]; hideWhenEmpty: boolean; preview: boolean; pending?: 'loading' | 'failed' }
  | { kind: 'workstreams'; workstreams: readonly { id: string; name: string; archivedAt?: number; entries: readonly SessionSidebarWorkEntry[] }[] }
  | { kind: 'workstreams-archived'; workstreams: readonly { id: string; name: string; archivedAt?: number; entries: readonly SessionSidebarWorkEntry[] }[] }
  | SessionSidebarProjectGroup
  | { kind: 'projects'; excludedProjectIds?: ReadonlySet<string> };

export type SessionSidebarProjectGroup = { kind: 'project-group'; id: string; name: string; projectIds: readonly string[]; hideWhenEmpty: boolean; preview: boolean };

type SessionSidebarComputer = { kind: 'computer'; nodeId: string | null; name: string };

export const sidebarComputerKey = (nodeId: string | null): `computer:${string}` => `computer:${nodeId ?? 'hub'}`;

export const headedMachineOf = ({ blocks, machineNodes }: Pick<SessionSidebarRowModelArgs, 'blocks' | 'machineNodes'>, serverId: string | null): string | undefined => {
  if (!serverId) return undefined;
  return blocks?.flatMap((block) => (block.kind === 'computer' && block.nodeId ? [block.nodeId] : [])).find((nodeId) => machineNodes?.get(nodeId)?.serverId === serverId);
};

export const machineChatGroupsOf = (blocks: readonly SessionSidebarBlock[] | undefined, nodeId?: string | null): SessionGroup[] => (
  blocks?.flatMap((block) => (block.kind === 'chats' && block.machine && (nodeId === undefined || block.machine.nodeId === nodeId) ? [block.machine.group] : [])) ?? []
);

type ComputerHeadingArgs = Pick<SessionSidebarRowModelArgs, 'collapsedActivities' | 'sections' | 'chatGroup' | 'blocks' | 'pinnedItems' | 'pinnedWorktrees' | 'workEntries'>;

const pinnedEntriesOf = (
  block: Extract<SessionSidebarBlock, { kind: 'pinned' }>,
  args: Pick<ComputerHeadingArgs, 'pinnedItems' | 'pinnedWorktrees'>,
): readonly SessionSidebarWorkEntry[] => (
  block.machine?.entries ?? [
    ...(args.pinnedItems ?? []).map((item): SessionSidebarWorkEntry => ({ kind: 'session', item })),
    ...(args.pinnedWorktrees ?? []),
  ]
);

const hiddenWorkEntriesOf = (
  blocks: readonly SessionSidebarBlock[],
  blockIndex: number,
  args: Pick<ComputerHeadingArgs, 'pinnedItems' | 'pinnedWorktrees' | 'workEntries'>,
): SessionSidebarWorkEntry[] => {
  const entries: SessionSidebarWorkEntry[] = [];
  if (blockIndex < 0) return entries;
  for (let index = blockIndex + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (!block || block.kind === 'computer') break;
    if (block.kind === 'pinned') entries.push(...pinnedEntriesOf(block, args));
    else if (block.kind === 'work') entries.push(...(args.workEntries ?? []));
    else if (block.kind === 'custom') entries.push(...block.entries);
  }
  return entries;
};

const uniqueNodes = (nodes: readonly SessionNode[]): SessionNode[] => {
  const seen = new Set<string>();
  const result: SessionNode[] = [];
  for (const node of nodes) {
    if (seen.has(node.session.id)) continue;
    seen.add(node.session.id);
    result.push(node);
  }
  return result;
};

export const computerHeadingRow = (
  computer: SessionSidebarComputer,
  args: ComputerHeadingArgs,
  blockIndex: number,
): Omit<Extract<SessionSidebarRow, { kind: 'caption' }>, 'estimateSize'> => {
  const { nodeId, name } = computer;
  const caption = sidebarComputerKey(nodeId);
  const collapsed = args.collapsedActivities.has(caption);
  const blocks = args.blocks ?? [];
  const groups = !collapsed ? [] : [
    ...(nodeId === null && args.chatGroup ? [args.chatGroup] : []),
    ...machineChatGroupsOf(blocks, nodeId),
    ...args.sections.flatMap((section) => (nodeIdOfLocation(section.project.normalizedPath) === nodeId ? section.groups : [])),
  ];
  const nodes = collapsed
    ? uniqueNodes([
      ...collectGroupActivityNodes(groups),
      ...collectWorkEntryActivityNodes(hiddenWorkEntriesOf(blocks, blockIndex, args)),
    ])
    : [];
  return { kind: 'caption', key: `caption:${caption}`, caption, collapsed, label: name, computer: { nodeId }, collapsedNodes: collapsed ? nodes : undefined };
};
