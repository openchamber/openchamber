import { create } from 'zustand';
import { z } from 'zod';

import { normalizePath } from '@/lib/pathNormalization';
import { locationOf } from './location';

export type NodeReach = 'online' | 'unreachable' | 'needs_update' | 'refused';

const nodeProjectSchema = z.object({
  directory: z.string(),
  path: z.string(),
  name: z.string().default(''),
  identity: z.string().nullable().default(null),
  hubProjectDirectory: z.string().nullable().default(null),
});

const nodeMarkSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{12}$/),
  name: z.string().default(''),
  state: z.enum(['complete', 'partial', 'stale', 'unknown']),
  conflicts: z.number().int().nonnegative().default(0),
  reach: z.enum(['online', 'unreachable', 'needs_update', 'refused']),
  route: z.enum(['direct', 'ssh', 'relay']).nullable().default(null),
  slots: z.object({ total: z.number(), busy: z.number(), free: z.number() }).nullable().default(null),
  projects: z.array(z.unknown()).default([]),
});

type NodeProject = z.infer<typeof nodeProjectSchema>;
export type NodeMark = Omit<z.infer<typeof nodeMarkSchema>, 'projects'> & { projects: NodeProject[] };

const parseNodeMark = (value: unknown): NodeMark | null => {
  const parsed = nodeMarkSchema.safeParse(value);
  if (!parsed.success) return null;
  const projects = parsed.data.projects.flatMap((entry) => {
    const project = nodeProjectSchema.safeParse(entry);
    if (!project.success) return [];
    const location = locationOf(project.data.directory);
    return location.kind === 'node' && location.nodeId === parsed.data.id ? [project.data] : [];
  });
  return { ...parsed.data, projects };
};

export const parseNodeMarks = (value: unknown): NodeMark[] | null => {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => parseNodeMark(entry) ?? []);
};

type NodesState = {
  nodes: ReadonlyMap<string, NodeMark>;
  loaded: boolean;
  applyMarks: (marks: readonly NodeMark[]) => void;
  noteStream: (nodeId: string, status: 'connected' | 'disconnected') => void;
  resetForRuntimeSwitch: () => void;
};

const EMPTY: ReadonlyMap<string, NodeMark> = new Map();

export const useNodesStore = create<NodesState>((set) => ({
  nodes: EMPTY,
  loaded: false,
  applyMarks: (marks) => set({ nodes: new Map(marks.map((mark) => [mark.id, mark])), loaded: true }),
  noteStream: (nodeId, status) => set((current) => {
    const mark = current.nodes.get(nodeId);
    if (!mark) return current;
    if (status === 'connected') {
      return mark.reach === 'unreachable' ? { nodes: new Map(current.nodes).set(nodeId, { ...mark, reach: 'online' }) } : current;
    }
    if (mark.state === 'stale' && mark.reach !== 'online') return current;
    return { nodes: new Map(current.nodes).set(nodeId, { ...mark, state: 'stale', reach: mark.reach === 'online' ? 'unreachable' : mark.reach }) };
  }),
  resetForRuntimeSwitch: () => set({ nodes: EMPTY, loaded: false }),
}));

export const nodeMarkOf = (nodes: ReadonlyMap<string, NodeMark>, directory: string | null | undefined): NodeMark | null => {
  const location = locationOf(directory);
  return location.kind === 'node' ? nodes.get(location.nodeId) ?? null : null;
};

export const useNodeMark = (nodeId: string | null | undefined): NodeMark | null =>
  useNodesStore((state) => (nodeId ? state.nodes.get(nodeId) ?? null : null));

export const isNodeUnreachable = (mark: NodeMark | null): boolean => mark !== null && mark.reach !== 'online';

const sameNodeMarks = (left: ReadonlyMap<string, NodeMark>, right: readonly NodeMark[]): boolean => (
  left.size === right.length && right.every((mark) => {
    const known = left.get(mark.id);
    return known !== undefined && JSON.stringify(known) === JSON.stringify(mark);
  })
);

export const applyNodeMarks = (marks: readonly NodeMark[] | null): void => {
  const state = useNodesStore.getState();
  if (marks === null || (state.loaded && sameNodeMarks(state.nodes, marks))) return;
  state.applyMarks(marks);
};

export const nodeProjectsOn = (nodes: ReadonlyMap<string, NodeMark>, hubProjectDirectory: string | null | undefined): Array<{ node: NodeMark; project: NodeProject }> => {
  const target = normalizePath(hubProjectDirectory);
  if (!target) return [];
  return Array.from(nodes.values()).flatMap((node) => node.projects
    .filter((project) => normalizePath(project.hubProjectDirectory) === target)
    .map((project) => ({ node, project })));
};

export const machineProjectAt = (mark: NodeMark | null, directory: string | null | undefined): NodeProject | null => {
  const target = normalizePath(directory);
  if (!mark || !target) return null;
  let found: NodeProject | null = null;
  for (const project of mark.projects) {
    const root = normalizePath(project.directory);
    if (!root || (target !== root && !target.startsWith(`${root}/`))) continue;
    if (!found || root.length > (normalizePath(found.directory)?.length ?? 0)) found = project;
  }
  return found;
};

type SessionPlace = { directory?: string | null; projectID?: string | null };

export const machineProjectOfSession = (mark: NodeMark | null, session: SessionPlace | null, sessions: Iterable<SessionPlace>): NodeProject | null => {
  const enclosing = machineProjectAt(mark, session?.directory);
  if (enclosing || !mark || !session?.projectID) return enclosing;
  for (const other of sessions) {
    const project = other.projectID === session.projectID ? machineProjectAt(mark, other.directory) : null;
    if (project) return project;
  }
  return null;
};

