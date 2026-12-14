import { z } from "zod";

import type { SwitcherItem } from "@/components/session/sidebar/shell/useSwitcherItems";
import type { SessionNode } from "@/components/session/sidebar/types";
import { buildWorktreeByPathIndex, findPrefixWorktreeEntry } from "@/components/session/sidebar/worktreeIndex";
import type { ProjectEntry } from "@/lib/api/types";
import { isChatDirectoryPath } from "@/lib/chatDirectoryRoots";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { isBtwSession } from "@/lib/sessionBtwMetadata";
import { resolveSessionProject } from "@/lib/sessionProjectResolution";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../../lib/i18n";
import { isWorkflowAgentSession } from "../sidebar/session-lineage";

export const SWITCHER_MAX_PARENTS = 10;

type Worktrees = Map<string, WorktreeMetadata[]>;

const finiteTime = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? value : 0);

export const sessionActivityTime = (session: Session): number => (
  finiteTime(session.time?.idle) || finiteTime(session.time?.updated) || finiteTime(session.time?.created)
);

export const compareSessionsByActivity = (left: Session, right: Session): number => {
  const activity = sessionActivityTime(right) - sessionActivityTime(left);
  if (activity !== 0) return activity;
  const created = finiteTime(right.time?.created) - finiteTime(left.time?.created);
  if (created !== 0) return created;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

export const isSessionDirectoryListed = (directory: string | null | undefined, projects: ProjectEntry[], worktrees: Worktrees): boolean => {
  const normalized = normalizePath(directory);
  if (!normalized) return false;
  return isChatDirectoryPath(normalized) || resolveSessionProject(projects, worktrees, normalized, null) !== null;
};

const formatProjectLabel = (project: { label?: string | null; path: string } | null): string | null => {
  if (!project) return null;
  const trimmed = project.label?.trim();
  if (trimmed) return trimmed;
  const segments = project.path.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? null;
};

const isWithin = (directory: string, root: string): boolean => (
  directory === root || directory.startsWith(root.endsWith("/") ? root : `${root}/`)
);

export type SwitcherItemsInput = {
  activeSessions: readonly Session[];
  projects: ProjectEntry[];
  availableWorktreesByProject: Worktrees;
  branches: ReadonlyMap<string, string | null>;
  scopeProjectId?: string | null;
  currentSessionId?: string | null;
  maxParents?: number;
};

type NormalizedProject = ProjectEntry & { normalizedPath: string };

function projectFinder(input: SwitcherItemsInput) {
  const projects = input.projects.flatMap((project): NormalizedProject[] => {
    const normalizedPath = normalizePath(project.path);
    return normalizedPath ? [{ ...project, normalizedPath }] : [];
  });
  const worktreeByPath = buildWorktreeByPathIndex(input.availableWorktreesByProject, projects);
  const find = (directory: string | null): NormalizedProject | null => {
    if (!directory || isChatDirectoryPath(directory)) return null;
    const normalized = normalizePath(directory) ?? directory;
    const worktreeHit = findPrefixWorktreeEntry(normalized, worktreeByPath);
    if (worktreeHit) return worktreeHit.project;
    let best: NormalizedProject | null = null;
    for (const project of projects) {
      if (!isWithin(normalized, project.normalizedPath)) continue;
      if (!best || project.normalizedPath.length > best.normalizedPath.length) best = project;
    }
    return best;
  };
  return { find, worktreeByPath };
}

export function selectSwitcherParents(
  activeSessions: readonly Session[],
  scopeProjectId: string | null,
  currentSessionId: string | null,
  projectIdOf: (session: Session) => string | null,
  maxParents: number,
  isExcluded: (session: Session) => boolean,
): Session[] {
  const sessionsById = new Map(activeSessions.map((session) => [session.id, session]));
  const isEligibleParent = (session: Session): boolean => {
    if (session.time?.archived) return false;
    if (isExcluded(session)) return false;
    if (session.parentID) return false;
    return !scopeProjectId || projectIdOf(session) === scopeProjectId;
  };
  const parents = activeSessions.filter(isEligibleParent).sort(compareSessionsByActivity);

  const current = currentSessionId ? sessionsById.get(currentSessionId) ?? null : null;
  let currentRoot: Session | null = current?.time?.archived ? null : current;
  const visited = new Set<string>();
  while (currentRoot?.parentID) {
    const parentId: string = currentRoot.parentID;
    if (visited.has(parentId)) {
      currentRoot = null;
      break;
    }
    visited.add(parentId);
    currentRoot = sessionsById.get(parentId) ?? null;
  }
  const currentRootIndex = currentRoot && isEligibleParent(currentRoot) ? parents.indexOf(currentRoot) : -1;
  if (currentRoot && currentRootIndex >= maxParents) {
    return [...parents.slice(0, Math.max(0, maxParents - 1)), currentRoot];
  }
  return parents.slice(0, maxParents);
}

export function buildSwitcherItems(input: SwitcherItemsInput): SwitcherItem[] {
  const { activeSessions, projects, availableWorktreesByProject } = input;
  const finder = projectFinder(input);
  const listed = (session: Session) => isSessionDirectoryListed(resolveGlobalSessionDirectory(session), projects, availableWorktreesByProject);

  const childrenByParent = new Map<string, Session[]>();
  for (const session of activeSessions) {
    if (!listed(session)) continue;
    const parentId = session.parentID;
    if (!parentId || session.time?.archived || isWorkflowAgentSession(session)) continue;
    const bucket = childrenByParent.get(parentId);
    if (bucket) bucket.push(session);
    else childrenByParent.set(parentId, [session]);
  }
  childrenByParent.forEach((list) => list.sort(compareSessionsByActivity));

  const parents = selectSwitcherParents(
    activeSessions,
    input.scopeProjectId ?? null,
    input.currentSessionId ?? null,
    (session) => finder.find(resolveGlobalSessionDirectory(session))?.id ?? null,
    input.maxParents ?? SWITCHER_MAX_PARENTS,
    (session) => isBtwSession(session) || !listed(session),
  );

  const buildNode = (session: Session, seen: ReadonlySet<string>): SessionNode => {
    const path = new Set(seen).add(session.id);
    const children = (childrenByParent.get(session.id) ?? []).filter((child) => !path.has(child.id));
    return { session, children: children.map((child) => buildNode(child, path)), worktree: null };
  };

  return parents.map((session) => {
    const directory = resolveGlobalSessionDirectory(session);
    const project = finder.find(directory);
    const projectLabel = formatProjectLabel(project);
    const normalized = directory ? normalizePath(directory) ?? directory : null;
    const worktreeHit = normalized ? findPrefixWorktreeEntry(normalized, finder.worktreeByPath) : null;
    const liveBranch = normalized ? input.branches.get(normalized) : undefined;
    const branchLabel = liveBranch ?? worktreeHit?.meta.branch?.trim() ?? null;
    return {
      node: buildNode(session, new Set()),
      projectId: project?.id ?? null,
      groupDirectory: directory,
      secondaryMeta: {
        projectLabel,
        branchLabel: branchLabel && branchLabel !== projectLabel ? branchLabel : null,
      },
    };
  });
}

export function findSwitcherItemAncestorIds(items: readonly SwitcherItem[], sessionId: string): string[] | null {
  const visit = (node: SessionNode, ancestors: string[]): string[] | null => {
    if (node.session.id === sessionId) return ancestors;
    for (const child of node.children) {
      const result = visit(child, [...ancestors, node.session.id]);
      if (result) return result;
    }
    return null;
  };
  for (const item of items) {
    const result = visit(item.node, []);
    if (result) return result;
  }
  return null;
}

export function switcherSessions(items: readonly SwitcherItem[]): Session[] {
  const sessions: Session[] = [];
  const visit = (node: SessionNode) => {
    sessions.push(node.session);
    node.children.forEach(visit);
  };
  items.forEach((item) => visit(item.node));
  return sessions;
}

const markSchema = z.object({ openchamber: z.object({ markedUnread: z.object({ at: z.number() }) }) });

const canBeUnread = (session: Session): boolean => !session.parentID && session.time.archived === undefined;

const hasUnseenTurn = (session: Session): boolean => {
  const { idle, viewed } = session.time;
  return idle !== undefined && (viewed === undefined || viewed < idle);
};

export const isSessionMarkedUnread = (session: Session): boolean => canBeUnread(session) && markSchema.safeParse(session.metadata).success;

export const isSessionUnread = (session: Session): boolean => canBeUnread(session) && (hasUnseenTurn(session) || isSessionMarkedUnread(session));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

export function compactDateLabel(updatedMs: number, now = Date.now()): string {
  const diff = Math.max(0, now - updatedMs);
  if (diff < HOUR) return t("common.relative.minutesAgoCompact", { count: Math.max(1, Math.floor(diff / MINUTE)) });
  if (diff < DAY) return t("common.relative.hoursAgoCompact", { count: Math.floor(diff / HOUR) });
  if (diff < WEEK) return t("common.relative.daysAgoCompact", { count: Math.floor(diff / DAY) });
  if (diff < 5 * WEEK) return t("common.relative.weeksAgoCompact", { count: Math.floor(diff / WEEK) });
  if (diff < YEAR) return t("common.relative.monthsAgoCompact", { count: Math.floor(diff / MONTH) });
  return t("common.relative.yearsAgoCompact", { count: Math.floor(diff / YEAR) });
}
