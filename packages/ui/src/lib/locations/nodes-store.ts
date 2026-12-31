import { create } from 'zustand';
import { z } from 'zod';

import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { machineIcon } from './machine-icons';
import { hiddenSidebarSectionsSchema, sidebarSectionsSchema } from '@/lib/sidebarSections';
import { locationOf, nodeIdOfLocation } from './location';
import { createMachineProjectResolver, createMachineWorktreeIndex, machineRootsByNode } from './machineProjectResolver';

export type NodeReach = NodeMark['reach'];

const nodeProjectSchema = z.object({
  projectId: z.string().optional(),
  directory: z.string(),
  path: z.string(),
  name: z.string().default(''),
  icon: z.string().optional(),
  color: z.string().optional(),
  identity: z.string().nullable().default(null),
  identityUnread: z.literal(true).optional(),
  prefix: z.string().optional(),
  hubProjectDirectory: z.string().nullable().default(null),
  hubProjectDirectories: z.array(z.string()).default([]),
  startsInWorktree: z.literal(true).optional(),
  worktrees: z.array(z.string()).default([]),
  worktreeDetails: z.array(z.object({ directory: z.string(), branch: z.string().nullable(), title: z.string().optional(), pinnedAt: z.number().optional(), pinList: z.string().optional() })).optional(),
  chosenWorktrees: z.array(z.string()).default([]),
});

const nodeMarkSchema = z.object({
  icon: machineIcon.optional().catch(undefined),
  id: z.string().regex(/^[0-9a-f]{12}$/),
  name: z.string().default(''),
  serverId: z.string().nullable().default(null),
  showInSidebar: z.boolean().default(true),
  state: z.enum(['complete', 'partial', 'stale', 'unknown']),
  reach: z.enum(['checking', 'online', 'unreachable', 'needs_update', 'refused']),
  projects: z.array(z.unknown()).default([]),
  projectsKnown: z.boolean().optional(),
  hubProjects: z.record(z.string(), z.array(z.string())).optional(),
  hubProjectPrefixes: z.record(z.string(), z.string()).optional().catch(undefined),
  hubProjectsUnread: z.union([z.literal(true), z.array(z.string())]).optional(),
  hubName: z.string().optional(),
  sidebar: z.object({ sections: sidebarSectionsSchema, hiddenSections: hiddenSidebarSectionsSchema }).optional().catch(undefined),
  chatsRoots: z.array(z.string()).catch([]),
  clipped: z.boolean().optional(),
});

type NodeProject = z.infer<typeof nodeProjectSchema>;
export type NodeMark = Omit<z.infer<typeof nodeMarkSchema>, 'projects'> & { projects: NodeProject[] };

const parseNodeMark = (value: unknown, fromCache = false): NodeMark | null => {
  const parsed = nodeMarkSchema.safeParse(value);
  if (!parsed.success) return null;
  const projects = parsed.data.projects.flatMap((entry) => {
    const project = nodeProjectSchema.safeParse(entry);
    if (!project.success) return [];
    const location = locationOf(project.data.directory);
    if (location.kind !== 'node' || location.nodeId !== parsed.data.id) return [];
    const owned = (paths: string[]) => paths.flatMap((worktree) => {
      const key = normalizePath(worktree);
      return key && nodeIdOfLocation(key) === parsed.data.id ? [key] : [];
    });
    const worktreeDetails = project.data.worktreeDetails?.filter((entry) => nodeIdOfLocation(entry.directory) === parsed.data.id && entry.directory !== project.data.directory);
    return [{ ...project.data, worktreeDetails, worktrees: owned(project.data.worktrees), chosenWorktrees: fromCache ? owned(project.data.chosenWorktrees) : [] }];
  });
  const chatsRoots = [...new Set(parsed.data.chatsRoots.flatMap((root) => {
    const key = root.length <= 1024 ? normalizePath(root) : null;
    const rest = key?.slice(`/nodes/${parsed.data.id}`.length);
    return key && nodeIdOfLocation(key) === parsed.data.id && rest && rest !== '/' && !/^\/[A-Za-z]:\/?$/.test(rest) ? [key] : [];
  }))].slice(0, 8);
  return { ...parsed.data, projects, chatsRoots };
};

export const parseNodeMarks = (value: unknown): NodeMark[] | null => {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => parseNodeMark(entry) ?? []);
};

type NodesState = {
  nodes: ReadonlyMap<string, NodeMark>;
  reportedCheckouts: ReadonlyMap<string, readonly string[]>;
  loaded: boolean;
  applyMarks: (marks: readonly NodeMark[]) => void;
  noteStream: (nodeId: string, status: 'connected' | 'disconnected') => void;
  resetForRuntimeSwitch: (runtimeKey?: string) => void;
};

const EMPTY: ReadonlyMap<string, NodeMark> = new Map();
const reportedPaths = (mark: NodeMark) => mark.projectsKnown === false ? []
  : mark.projects.flatMap((project) => [project.directory, ...project.worktrees]);
const cacheKey = (runtime: string) => `oc.machine-projects.v1.${runtime}`;
const restoredMarks = (runtime: string): ReadonlyMap<string, NodeMark> => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(cacheKey(runtime)) ?? 'null');
    if (!Array.isArray(value)) return EMPTY;
    const marks = value.flatMap((entry) => parseNodeMark(entry, true) ?? []);
    for (const mark of marks) for (const project of mark.projects) {
      if (project.chosenWorktrees.length) notedWorktrees.chosen.set(project.directory, new Set(project.chosenWorktrees));
    }
    return new Map(marks.map((mark) => [mark.id, {
      ...mark, reach: 'checking', state: 'unknown',
    }]));
  } catch {
    return EMPTY;
  }
};

const notedWorktrees = { listed: new Map<string, Set<string>>(), chosen: new Map<string, Set<string>>() };
const notedSidebarVisibility = new Map<string, boolean>();

const withNoted = (known: readonly string[], noted: ReadonlySet<string> | undefined): readonly string[] => {
  const missing = noted ? [...noted].filter((worktree) => !known.includes(worktree)) : [];
  return missing.length === 0 ? known : [...known, ...missing];
};

const withNotedWorktrees = (mark: NodeMark): NodeMark => {
  if (notedWorktrees.listed.size === 0 && notedWorktrees.chosen.size === 0) return mark;
  let changed = false;
  const projects = mark.projects.map((project) => {
    const worktrees = withNoted(project.worktrees, notedWorktrees.listed.get(project.directory));
    const chosenWorktrees = withNoted(project.chosenWorktrees, notedWorktrees.chosen.get(project.directory));
    if (worktrees === project.worktrees && chosenWorktrees === project.chosenWorktrees) return project;
    changed = true;
    return { ...project, worktrees: [...worktrees], chosenWorktrees: [...chosenWorktrees] };
  });
  return changed ? { ...mark, projects } : mark;
};

const matchedAgain = (project: NodeProject, before: NodeProject, mark: NodeMark): NodeProject => {
  const remembered = project === before;
  if (remembered ? !mark.hubProjects : !project.identityUnread && !mark.hubProjectsUnread) return project;
  const identity = project.identityUnread ? before.identity : project.identity;
  const prefix = project.identityUnread ? before.prefix : project.prefix;
  const sameRepository = (identity ? mark.hubProjects?.[identity] : undefined) ?? [];
  const hubPrefixOf = (directory: string) => mark.hubProjectPrefixes?.[directory];
  const samePath = sameRepository.filter((directory) => hubPrefixOf(directory) === undefined || prefix === undefined || hubPrefixOf(directory) === prefix);
  const read = remembered || project.identityUnread
    ? (samePath.length > 0 ? samePath : sameRepository)
    : project.hubProjectDirectories;
  const unread = mark.hubProjectsUnread ?? [];
  const isUnread = (directory: string) => unread === true || unread.includes(directory);
  const kept = identity === before.identity && before.hubProjectDirectories.some(isUnread)
    ? before.hubProjectDirectories.filter((directory) => isUnread(directory) || read.includes(directory)) : [];
  const directories = [...new Set([...kept, ...read])];
  const directory = directories[0] ?? null;
  if (project.identity === identity && project.hubProjectDirectory === directory && JSON.stringify(project.hubProjectDirectories) === JSON.stringify(directories)) return project;
  return { ...project, identityUnread: undefined, identity, prefix, hubProjectDirectory: directory, hubProjectDirectories: directories };
};

const acceptedMark = (mark: NodeMark, previous?: NodeMark): NodeMark => {
  if (!previous) return withNotedWorktrees(mark);
  const noted = notedSidebarVisibility.get(mark.id);
  if (noted !== undefined && mark.showInSidebar === noted) notedSidebarVisibility.delete(mark.id);
  const showInSidebar = noted !== undefined && mark.showInSidebar !== noted ? previous.showInSidebar : mark.showInSidebar;
  const listed = mark.projectsKnown === false ? previous.projects : mark.projects;
  const projects = listed.map((project) => {
    const before = previous.projects.find(({ directory }) => directory === project.directory);
    return before ? matchedAgain(project, before, mark) : project;
  });
  return withNotedWorktrees({
    ...mark,
    showInSidebar,
    icon: mark.icon ?? (mark.serverId === previous.serverId ? previous.icon : undefined),
    projects: projects.every((project, index) => project === listed[index]) ? listed : projects,
    sidebar: mark.projectsKnown === false ? previous.sidebar : mark.sidebar,
    chatsRoots: mark.projectsKnown === false ? previous.chatsRoots : mark.chatsRoots,
  });
};

export const useNodesStore = create<NodesState>((set) => ({
  nodes: restoredMarks(getRuntimeKey()),
  reportedCheckouts: new Map(),
  loaded: false,
  applyMarks: (marks) => set((state) => ({
    nodes: new Map(marks.map((mark) => [mark.id, acceptedMark(mark, state.nodes.get(mark.id))])),
    reportedCheckouts: new Map(marks.map((mark) => [mark.id, reportedPaths(mark)])),
    loaded: true,
  })),
  noteStream: (nodeId, status) => set((current) => {
    const mark = current.nodes.get(nodeId);
    if (!mark) return current;
    if (status === 'connected') {
      return mark.reach === 'unreachable' || mark.reach === 'checking' ? { nodes: new Map(current.nodes).set(nodeId, { ...mark, reach: 'online' }) } : current;
    }
    if (mark.state === 'stale' && mark.reach !== 'online') return current;
    return { nodes: new Map(current.nodes).set(nodeId, { ...mark, state: 'stale', reach: mark.reach === 'online' ? 'unreachable' : mark.reach }) };
  }),
  resetForRuntimeSwitch: (runtimeKey) => {
    notedWorktrees.listed.clear();
    notedWorktrees.chosen.clear();
    notedSidebarVisibility.clear();
    set({ nodes: runtimeKey ? restoredMarks(runtimeKey) : EMPTY, reportedCheckouts: new Map(), loaded: false });
  },
}));

useNodesStore.subscribe((state, previous) => {
  if (!state.loaded || state.nodes === previous.nodes) return;
  const marks = [...state.nodes.values()];
  if (previous.loaded && previous.nodes.size === marks.length && marks.every(({ id, name, hubName, serverId, showInSidebar, projects, sidebar, icon, chatsRoots }) => {
    const old = previous.nodes.get(id);
    return old && old.icon === icon && old.projects === projects && old.name === name && old.hubName === hubName && old.serverId === serverId && old.showInSidebar === showInSidebar && old.sidebar === sidebar && old.chatsRoots === chatsRoots;
  })) return;
  try {
    localStorage.setItem(cacheKey(getRuntimeKey()), JSON.stringify(marks.map(({ id, name, hubName, serverId, showInSidebar, projects, sidebar, icon, chatsRoots }) => ({
      id, name, hubName, serverId, showInSidebar, projects, sidebar, icon, chatsRoots, reach: 'checking', state: 'unknown',
    }))));
  } catch { return; }
});

export const nodeMarkOf = (nodes: ReadonlyMap<string, NodeMark>, directory: string | null | undefined): NodeMark | null => {
  const location = locationOf(directory);
  return location.kind === 'node' ? nodes.get(location.nodeId) ?? null : null;
};

export const useNodeMark = (nodeId: string | null | undefined): NodeMark | null =>
  useNodesStore((state) => (nodeId ? state.nodes.get(nodeId) ?? null : null));

export const isNodeUnreachable = (mark: NodeMark | null): boolean => mark !== null && mark.reach !== 'online' && mark.reach !== 'checking';

const sameNodeMarks = (left: ReadonlyMap<string, NodeMark>, right: readonly NodeMark[]): boolean => (
  left.size === right.length && right.every((mark) => {
    const known = left.get(mark.id);
    return known !== undefined && JSON.stringify(known) === JSON.stringify(acceptedMark(mark, known));
  })
);

export const applyNodeMarks = (marks: readonly NodeMark[] | null): void => {
  const state = useNodesStore.getState();
  if (marks === null || (state.loaded && sameNodeMarks(state.nodes, marks)
    && marks.every((mark) => JSON.stringify(state.reportedCheckouts.get(mark.id)) === JSON.stringify(reportedPaths(mark))))) return;
  state.applyMarks(marks);
};

export const noteMachineIcon = (id: string, serverId: string, icon: z.infer<typeof machineIcon>) => {
  const { nodes } = useNodesStore.getState();
  const mark = nodes.get(id);
  if (mark?.serverId === serverId && mark.icon !== icon) {
    useNodesStore.setState({ nodes: new Map(nodes).set(id, { ...mark, icon }) });
  }
};

export const noteMachineSidebarVisibility = (id: string, showInSidebar: boolean) => {
  const { nodes } = useNodesStore.getState();
  const mark = nodes.get(id);
  if (mark && mark.showInSidebar !== showInSidebar) {
    notedSidebarVisibility.set(id, showInSidebar);
    useNodesStore.setState({ nodes: new Map(nodes).set(id, { ...mark, showInSidebar }) });
  }
};

export const applyMachineHeadMark = (mark: NodeMark) => {
  const { nodes: previous, reportedCheckouts } = useNodesStore.getState();
  const accepted = acceptedMark(mark, previous.get(mark.id));
  const paths = reportedPaths(mark);
  if (JSON.stringify(previous.get(mark.id)) !== JSON.stringify(accepted)
    || JSON.stringify(reportedCheckouts.get(mark.id)) !== JSON.stringify(paths)) {
    useNodesStore.setState({ nodes: new Map(previous).set(mark.id, accepted), reportedCheckouts: new Map(reportedCheckouts).set(mark.id, paths) });
  }
};

export const noteMachineWorktrees = (checkout: string, worktrees: readonly string[], how: 'listed' | 'chosen' = 'listed'): void => {
  const root = normalizePath(checkout);
  const nodeId = nodeIdOfLocation(root);
  if (!root || !nodeId) return;
  const byCheckout = notedWorktrees[how];
  const noted = byCheckout.get(root) ?? new Set<string>();
  for (const worktree of worktrees) {
    const key = normalizePath(worktree);
    if (key && key !== root && nodeIdOfLocation(key) === nodeId) noted.add(key);
  }
  if (noted.size === 0) return;
  byCheckout.set(root, noted);
  const state = useNodesStore.getState();
  const mark = state.nodes.get(nodeId);
  const next = mark ? withNotedWorktrees(mark) : null;
  if (mark && next && next !== mark) useNodesStore.setState({ nodes: new Map(state.nodes).set(nodeId, next) });
};

export const nodeProjectsOn = (nodes: ReadonlyMap<string, NodeMark>, hubProjectDirectory: string | null | undefined): Array<{ node: NodeMark; project: NodeProject }> => {
  const target = normalizePath(hubProjectDirectory);
  if (!target) return [];
  return Array.from(nodes.values()).flatMap((node) => node.projects
    .filter((project) => normalizePath(project.hubProjectDirectory) === target || project.hubProjectDirectories.some((directory) => normalizePath(directory) === target))
    .map((project) => ({ node, project })));
};

type SessionPlace = { directory?: string | null; projectID?: string | null };

type MachineProjectResolver = (session: SessionPlace) => string | null;
const resolversByMark = new WeakMap<NodeMark, WeakMap<Iterable<SessionPlace>, MachineProjectResolver>>();

const machineProjectResolverOf = (mark: NodeMark, sessions: Iterable<SessionPlace>): MachineProjectResolver => {
  const bySessions = resolversByMark.get(mark) ?? new WeakMap<Iterable<SessionPlace>, MachineProjectResolver>();
  resolversByMark.set(mark, bySessions);
  const cached = bySessions.get(sessions);
  if (cached) return cached;
  const resolver = createMachineProjectResolver(machineRootsByNode(mark.projects.map((project) => project.directory)), sessions, createMachineWorktreeIndex(mark.projects));
  bySessions.set(sessions, resolver);
  return resolver;
};

export const machineProjectOfSession = (mark: NodeMark | null, session: SessionPlace | null, sessions: Iterable<SessionPlace>): NodeProject | null => {
  if (!mark || !session) return null;
  const root = machineProjectResolverOf(mark, sessions)(session);
  return root ? mark.projects.find((project) => normalizePath(project.directory) === root) ?? null : null;
};
