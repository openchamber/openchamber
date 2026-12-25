import React from 'react';
import { isAnswerableField, type AnswerableField } from '@/components/chat/formCardState';
import { formSignatureOf } from '@/components/chat/formDrafts';
import { safetyKindLabelKey, summarizePermission } from '@/components/chat/permissionSummary';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { safetyHoldOf } from '@/lib/permissionSafetyHold';
import { formatPathForDisplay } from '@/lib/utils';
import { useHeldChildren } from '@/sync/session-children-window';
import { mapWithConcurrency } from '@/lib/concurrency';
import { getLinkedSidebarChanges, getLinkedSidebarIssues } from '@/lib/linkedIssues';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import type { Session } from '@/lib/opencode/model';
import {
  buildOverviewSessionSections,
  classifyOverviewWorktree,
  isOverviewFollowed,
  overviewLeftOutOfDone,
  type OverviewActivity,
  type OverviewCleanupRow,
  type OverviewSessionFacts,
  type OverviewSessionSections,
  type OverviewWorktreeFacts,
} from '@/lib/overview/overviewModel';

type OverviewIssueState = OverviewSessionFacts['issues'][number];
import { useWorktreeChangeRequests } from './useWorktreeChangeRequests';
import { sessionsInWorktree } from '@/lib/worktrees/worktreeUse';
import { readOverviewWorktreeGit, type OverviewWorktreeGit, type OverviewWorktreeTarget } from './overviewActions';
import { normalizePath } from '@/lib/pathNormalization';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { spaceProjectDirectoryIn, useSpacesStore } from '@/lib/spaces/spaces-store';
import { resolveProjectColor } from '@/lib/projectMeta';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { linkedWorkItem, repositoryThread } from '@/lib/trackedItems/fromLinks';
import { trackerIssueLook } from '@/lib/trackers/stateLook';
import { useTrackedItems } from '@/lib/trackedItems/interest';
import type { TrackedItem } from '@/lib/trackedItems/model';
import { findWorktreeHoldingDirectory } from '@/lib/worktrees/worktreePaths';
import { listProjectWorktrees } from '@/lib/worktrees/worktreeManager';
import type { WorktreeMetadata } from '@/types/worktree';
import {
  useBranchTrackedPulls,
  type PrVisualSummary,
} from '@/stores/useGitHubPrStatusStore';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { readTrackedIssueState, readTrackedPullVisualSummary, readTrackedWorkItemState, useTrackedItemsStore } from '@/stores/useTrackedItemsStore';
import { useUIStore } from '@/stores/useUIStore';
import type { IssueLiveSummary, ProjectEntry, RepositoryReferenceFilter, TrackerLiveSummary } from '@/lib/api/types';
import { useRepositoryAcrossReferenceList } from '@/components/references/referenceSources';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import { useBackgroundImagesStore } from '@/sync/background-images';
import { usePrWatchStore } from '@/sync/pr-watch';
import { useExtensionWaitsStore } from '@/sync/extension-waits';
import {
  useGlobalBlockingRequestsStore,
  type BlockingFormRequest,
  type BlockingPermissionRequest,
  type PendingBlockingRequests,
} from '@/sync/global-blocking-requests';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useWithoutPendingRemovals } from '@/sync/session-optimistic-edits';

const MAX_SUBAGENT_DEPTH = 8;
const GIT_READ_CONCURRENCY = 3;

export type OverviewWorktree = OverviewWorktreeTarget & { pr: OverviewWorktreeFacts['pr'] };

export type OverviewAsk =
  | { kind: 'permission'; request: BlockingPermissionRequest }
  | { kind: 'form'; request: BlockingFormRequest }
  | { kind: 'page'; request: PendingBlockingRequests['pages'][number] };

export type OverviewData = {
  asks: ReadonlyMap<string, OverviewAsk>;
  waitingUnder: (rootId: string) => { forms: number; questions: number; permission: boolean };
  ready: boolean;
  failed: boolean;
  sections: OverviewSessionSections;
  leftOut: OverviewSessionSections['working'];
  cleanup: OverviewCleanupRow[];
  worktreeOf: (session: Session) => OverviewWorktree | null;
  gitOf: (path: string) => OverviewWorktreeGit | null;
  sessionsIn: (path: string) => Session[];
  isWorktreeInUse: (path: string) => boolean;
  projectOf: (session: Session) => { label: string; color: string | null };
  machineOf: (session: Session) => string | null;
  refreshGit: () => void;
};

const basename = (path: string): string => {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
};

const projectLabel = (project: ProjectEntry | null, directory: string): string => (
  project ? project.label?.trim() || basename(project.path) : basename(directory)
);

const hubDirectoryOf = (nodes: ReadonlyMap<string, NodeMark>, directory: string): string => {
  const nodeId = nodeIdOfLocation(directory);
  if (!nodeId) return directory;
  const normalized = normalizePath(directory) ?? directory;
  const checkout = nodes.get(nodeId)?.projects.find((project) => {
    const root = normalizePath(project.directory);
    return root !== null && (normalized === root || normalized.startsWith(`${root}/`));
  });
  return checkout?.hubProjectDirectory ?? directory;
};

function useWorktreeGit(targets: readonly OverviewWorktree[]) {
  const [byPath, setByPath] = React.useState<ReadonlyMap<string, OverviewWorktreeGit>>(new Map());
  const [generation, setGeneration] = React.useState(0);
  const signature = targets.map((target) => `${target.worktree.path}@${target.mergedHeadSha ?? ''}`).sort().join('\n');
  const targetsRef = React.useRef(targets);
  targetsRef.current = targets;

  React.useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') setGeneration((value) => value + 1);
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, []);

  React.useEffect(() => {
    if (!signature) return;
    let cancelled = false;
    const runtimeKey = getRuntimeKey();
    void mapWithConcurrency([...targetsRef.current], GIT_READ_CONCURRENCY, async (target) => {
      try {
        return [target.worktree.path, await readOverviewWorktreeGit(target)] as const;
      } catch {
        return null;
      }
    }).then((results) => {
      if (cancelled || runtimeKey !== getRuntimeKey()) return;
      const next = new Map<string, OverviewWorktreeGit>();
      for (const entry of results) if (entry) next.set(normalizePath(entry[0]) ?? entry[0], entry[1]);
      setByPath(next);
    });
    return () => {
      cancelled = true;
    };
  }, [signature, generation]);

  const refresh = React.useCallback(() => setGeneration((value) => value + 1), []);
  return { byPath, refresh };
}

type OverviewReviewRequest = { url: string; title: string; number: number; repo: string; directory: string };

const REVIEW_REQUESTED: RepositoryReferenceFilter = { state: 'open', people: 'reviewRequested', labels: [] };

type OverviewReviewRequests = { items: OverviewReviewRequest[]; hasMore: boolean };

export function useOverviewReviewRequests(): OverviewReviewRequests {
  const projects = useProjectsStore((state) => state.projects);
  const directories = React.useMemo(() => projects.map((project) => project.path), [projects]);
  const list = useRepositoryAcrossReferenceList({ enabled: true, directories, kind: 'pull', filter: REVIEW_REQUESTED, query: '' });
  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return list.items.flatMap((item) => {
      if (item.kind !== 'pull' || seen.has(item.url)) return [];
      seen.add(item.url);
      return [{ url: item.url, title: item.title, number: item.number, repo: item.sourceRepo.repo, directory: item.directory }];
    });
  }, [list.items]);
  return { items, hasMore: list.hasMore };
}

function useProjectWorktrees(projects: readonly ProjectEntry[]): ReadonlyMap<string, readonly WorktreeMetadata[]> {
  const [byProject, setByProject] = React.useState<ReadonlyMap<string, readonly WorktreeMetadata[]>>(new Map());
  const [generation, setGeneration] = React.useState(0);
  const signature = projects.map((project) => `${project.id}:${project.path}`).join('\n');
  const projectsRef = React.useRef(projects);
  projectsRef.current = projects;

  React.useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') setGeneration((value) => value + 1);
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const runtimeKey = getRuntimeKey();
    void mapWithConcurrency([...projectsRef.current], GIT_READ_CONCURRENCY, async (project) => {
      try {
        return [normalizePath(project.path) ?? project.path, await listProjectWorktrees({ id: project.id, path: project.path })] as const;
      } catch {
        return null;
      }
    }).then((results) => {
      if (cancelled || runtimeKey !== getRuntimeKey()) return;
      setByProject(new Map(results.flatMap((entry) => (entry ? [entry] : []))));
    });
    return () => {
      cancelled = true;
    };
  }, [signature, generation]);

  return byProject;
}

const rootOf = (sessionId: string, entityById: ReadonlyMap<string, Session>): string => {
  let current = sessionId;
  for (let depth = 0; depth < MAX_SUBAGENT_DEPTH; depth += 1) {
    const parent = entityById.get(current)?.parentID;
    if (!parent) return current;
    current = parent;
  }
  return current;
};

const issueStateOf = (state: IssueLiveSummary | null): OverviewIssueState => {
  if (!state) return null;
  switch (state.state) {
    case 'open': return 'open';
    case 'completed': return 'completed';
    case 'not_planned':
    case 'duplicate': return 'dropped';
  }
};

const trackerStateOf = (state: TrackerLiveSummary | null): OverviewIssueState => {
  if (!state) return null;
  const look = trackerIssueLook(state.state.category);
  return look === 'not_planned' || look === 'duplicate' ? 'dropped' : look;
};

export function useOverviewData(): OverviewData {
  const childrenHeld = useHeldChildren(null);
  const sessions = useGlobalSessionsStore((state) => state.activeSessions);
  const entityById = useGlobalSessionsStore((state) => state.entityById);
  const sessionsStatus = useGlobalSessionsStore((state) => state.status);
  const hasLoaded = useGlobalSessionsStore((state) => state.hasLoaded);
  const activeSessionIds = useGlobalSessionStatusStore((state) => state.activeSessionIds);
  const shellSessionIds = useBackgroundShellsStore((state) => state.sessionIds);
  const imageSessionIds = useBackgroundImagesStore((state) => state.sessionIds);
  const videoSessionIds = useBackgroundImagesStore((state) => state.videoSessionIds);
  const prWatches = usePrWatchStore((state) => state.bySession);
  const extensionWaits = useExtensionWaitsStore((state) => state.bySession);
  const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);
  const worktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const projects = useProjectsStore((state) => state.projects);
  const workEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const doneHintEnabled = useUIStore((state) => state.sessionDoneHintEnabled);
  const trackedRecords = useTrackedItemsStore((state) => state.records);

  const now = useMinuteTickerNow(true);

  const discoveredWorktrees = useProjectWorktrees(projects);

  const linkedWorktrees = React.useMemo(() => {
    const byProject = new Map<string, readonly WorktreeMetadata[]>(worktreesByProject);
    for (const [projectPath, entries] of discoveredWorktrees) byProject.set(projectPath, entries);
    const list: Array<{ worktree: WorktreeMetadata; project: { id: string; path: string }; path: string; branch: string | null }> = [];
    for (const [projectPath, entries] of byProject) {
      const project = projects.find((entry) => normalizePath(entry.path) === projectPath);
      if (!project) continue;
      for (const worktree of entries) {
        const path = normalizePath(worktree.path);
        if (!path || path === projectPath || (worktree.worktreeStatus && worktree.worktreeStatus !== 'ready')) continue;
        list.push({ worktree, project: { id: project.id, path: project.path }, path, branch: worktree.branch?.trim() || null });
      }
    }
    return list;
  }, [discoveredWorktrees, projects, worktreesByProject]);

  const changeRequests = useWorktreeChangeRequests(React.useMemo(
    () => linkedWorktrees.flatMap(({ path, branch }) => (branch ? [{ path, branch }] : [])),
    [linkedWorktrees],
  ));

  const worktrees = React.useMemo((): OverviewWorktree[] => linkedWorktrees.map(({ worktree, project, path }) => ({
    worktree,
    project,
    ...changeRequests.changeRequestOf(path),
  })), [changeRequests, linkedWorktrees]);

  const worktreeOfDirectory = React.useCallback((directory: string | null): OverviewWorktree | null => {
    if (!directory) return null;
    const match = findWorktreeHoldingDirectory(worktrees.map((entry) => entry.worktree), directory);
    return match ? worktrees.find((entry) => entry.worktree === match) ?? null : null;
  }, [worktrees]);

  const worktreeOf = React.useCallback(
    (session: Session) => worktreeOfDirectory(resolveGlobalSessionDirectory(session)),
    [worktreeOfDirectory],
  );

  const { byPath: gitByPath, refresh: refreshGit } = useWorktreeGit(worktrees);
  const gitOf = React.useCallback((path: string) => gitByPath.get(normalizePath(path) ?? path) ?? null, [gitByPath]);

  const activityByRoot = React.useMemo(() => {
    const map = new Map<string, OverviewActivity>();
    for (const id of activeSessionIds) {
      const root = rootOf(id, entityById);
      map.set(root, root === id ? 'running' : map.get(root) === 'running' ? 'running' : 'subagent');
    }
    for (const id of shellSessionIds) {
      const root = rootOf(id, entityById);
      if (!map.has(root)) map.set(root, 'shell');
    }
    for (const id of videoSessionIds) {
      const root = rootOf(id, entityById);
      if (!map.has(root)) map.set(root, 'video');
    }
    for (const id of imageSessionIds) {
      const root = rootOf(id, entityById);
      if (!map.has(root)) map.set(root, 'image');
    }
    for (const id of prWatches.keys()) {
      const root = rootOf(id, entityById);
      if (!map.has(root)) map.set(root, 'pullRequest');
    }
    for (const id of extensionWaits.keys()) {
      const root = rootOf(id, entityById);
      if (!map.has(root)) map.set(root, 'extensionWait');
    }
    return map;
  }, [activeSessionIds, entityById, extensionWaits, imageSessionIds, videoSessionIds, prWatches, shellSessionIds]);

  const asks = React.useMemo(() => {
    const map = new Map<string, OverviewAsk>();
    for (const [sessionId, { permissions, forms, pages }] of blockingBySession) {
      const root = rootOf(sessionId, entityById);
      const held = map.get(root)?.kind;
      if (held === 'permission') continue;
      if (permissions[0]) map.set(root, { kind: 'permission', request: permissions[0] });
      else if (held === 'form') continue;
      else if (forms[0]) map.set(root, { kind: 'form', request: forms[0] });
      else if (pages[0] && !held) map.set(root, { kind: 'page', request: pages[0] });
    }
    return map;
  }, [blockingBySession, entityById]);

  const waitingUnder = React.useCallback((rootId: string) => {
    let forms = 0;
    let questions = 0;
    let permission = false;
    for (const [sessionId, entry] of blockingBySession) {
      if (rootOf(sessionId, entityById) !== rootId) continue;
      forms += entry.forms.length;
      for (const form of entry.forms) questions += form.fields?.length ?? 1;
      permission ||= entry.permissions.length > 0;
    }
    return { forms, questions, permission };
  }, [blockingBySession, entityById]);

  const isFollowed = React.useCallback(
    (session: Session) => isOverviewFollowed(session, { workEnabled, now }),
    [now, workEnabled],
  );

  const listedSessions = useWithoutPendingRemovals(sessions);
  const topLevel = React.useMemo(
    () => listedSessions.filter((session) => !session.parentID && session.time.archived === undefined),
    [listedSessions],
  );

  const followed = React.useMemo(() => topLevel.filter(isFollowed), [isFollowed, topLevel]);

  const urlMatcher = useRepositoryUrlMatcher();
  const branchPulls = useBranchTrackedPulls(changeRequests.keys);
  const trackedItems = React.useMemo((): TrackedItem[] => {
    const items: TrackedItem[] = [...branchPulls];
    for (const session of followed) {
      for (const change of getLinkedSidebarChanges(session, urlMatcher)) if (change.repository) items.push(repositoryThread('pull', change.repository));
      for (const issue of getLinkedSidebarIssues(session, urlMatcher)) {
        if (issue.source === 'repository') items.push(repositoryThread(issue.ref.thread, issue.ref));
        else if (issue.source === 'tracker') items.push(linkedWorkItem(issue));
      }
    }
    return items;
  }, [branchPulls, followed, urlMatcher]);
  useTrackedItems(trackedItems);

  const factsOf = React.useCallback((session: Session): OverviewSessionFacts => {
    const ask = asks.get(session.id);
    const base: OverviewSessionFacts = {
      session,
      activity: activityByRoot.get(session.id) ?? null,
      blocking: ask ? (ask.kind === 'permission' ? 'permission' : 'question') : null,
      prs: [],
      prsPending: false,
      issues: [],
      worktreeDirty: null,
    };
    if (!isFollowed(session)) return base;
    const entry = worktreeOf(session);
    const prs: PrVisualSummary[] = [];
    let prsPending = false;
    const add = (summary: PrVisualSummary | null) => {
      if (summary) prs.push(summary);
      else prsPending = true;
    };
    if (entry) {
      const path = normalizePath(entry.worktree.path) ?? entry.worktree.path;
      if (entry.pr === 'unknown') prsPending = true;
      else if (entry.pr !== 'none') add(changeRequests.summaryOf(path));
    }
    for (const change of getLinkedSidebarChanges(session, urlMatcher)) {
      if (!change.repository) continue;
      add(readTrackedPullVisualSummary(trackedRecords, { item: repositoryThread('pull', change.repository), url: change.url, title: change.title }));
    }
    const issues = getLinkedSidebarIssues(session, urlMatcher).map((issue) => {
      if (issue.source === 'repository') return issueStateOf(readTrackedIssueState(trackedRecords, repositoryThread(issue.ref.thread, issue.ref)));
      if (issue.source === 'tracker') {
        return trackerStateOf(readTrackedWorkItemState(trackedRecords, linkedWorkItem(issue)));
      }
      return null;
    });
    const git = entry ? gitOf(entry.worktree.path) : null;
    return { ...base, prs, prsPending, issues, worktreeDirty: git ? git.losses.uncommittedFiles > 0 : null };
  }, [activityByRoot, asks, changeRequests, gitOf, isFollowed, trackedRecords, urlMatcher, worktreeOf]);

  const sections = React.useMemo(
    () => buildOverviewSessionSections(topLevel.map(factsOf), { workEnabled, doneHintEnabled, now }),
    [doneHintEnabled, factsOf, now, topLevel, workEnabled],
  );

  const sessionsIn = React.useCallback((path: string): Session[] => sessionsInWorktree(sessions, path), [sessions]);

  const isWorktreeInUse = React.useCallback((path: string): boolean => {
    const root = normalizePath(path) ?? path;
    const onScreen = normalizePath(currentDirectory ?? null);
    if (onScreen === root || Boolean(onScreen?.startsWith(`${root}/`))) return true;
    return sessionsIn(root).some((session) => session.id === currentSessionId || activityByRoot.has(rootOf(session.id, entityById)));
  }, [activityByRoot, currentDirectory, currentSessionId, entityById, sessionsIn]);

  const cleanup = React.useMemo(() => {
    const rows: OverviewCleanupRow[] = [];
    for (const entry of worktrees) {
      const path = normalizePath(entry.worktree.path) ?? entry.worktree.path;
      const row = classifyOverviewWorktree({
        worktree: entry.worktree,
        project: entry.project,
        pr: entry.pr,
        mergedHeadSha: entry.mergedHeadSha,
        sessions: sessionsIn(path),
        inUse: isWorktreeInUse(path),
        git: gitOf(path),
      }, { workEnabled, now });
      if (row) rows.push(row);
    }
    return rows;
  }, [gitOf, isWorktreeInUse, now, sessionsIn, workEnabled, worktrees]);

  const spaceMarks = useSpacesStore((state) => state.spaces);
  const spacesJourney = useSpacesStore((state) => state.journey);
  const machineNodes = useNodesStore((state) => state.nodes);
  const machineOf = React.useCallback((session: Session): string | null => {
    const nodeId = nodeIdOfLocation(resolveGlobalSessionDirectory(session) ?? session.directory);
    return nodeId ? machineNodes.get(nodeId)?.name || null : null;
  }, [machineNodes]);
  const projectOf = React.useCallback((session: Session) => {
    const directory = resolveGlobalSessionDirectory(session) ?? session.directory;
    const spaceProject = spaceProjectDirectoryIn({ spaces: spaceMarks, journey: spacesJourney }, directory);
    const project = resolveProjectForSessionDirectory(projects, worktreesByProject, hubDirectoryOf(machineNodes, directory), spaceProject);
    return { label: projectLabel(project, directory), color: resolveProjectColor(project?.color) };
  }, [machineNodes, projects, spaceMarks, spacesJourney, worktreesByProject]);

  return {
    asks,
    waitingUnder,
    ready: (hasLoaded || sessionsStatus === 'ready') && childrenHeld === 'ready',
    failed: childrenHeld === 'error',
    sections,
    leftOut: overviewLeftOutOfDone(sections),
    cleanup,
    worktreeOf,
    gitOf,
    sessionsIn,
    isWorktreeInUse,
    projectOf,
    machineOf,
    refreshGit,
  };
}

export const answerableFields = (form: BlockingFormRequest): AnswerableField[] | null => (
  form.metadata?.kind === 'websearch.provider' ? null : form.fields?.filter(isAnswerableField) ?? null
);

export function useAskedText(): (ask: OverviewAsk) => string | null {
  const { t } = useI18n();
  const homeDirectory = useDirectoryStore((state) => state.homeDirectory);
  return (ask) => {
    if (ask.kind === 'page') return ask.request.title || null;
    if (ask.kind === 'form') {
      const { fields, title } = ask.request;
      const asked = fields?.[0]?.description?.trim() || fields?.[0]?.title?.trim() || title;
      if (!fields || fields.length < 2) return asked || null;
      return `${t('overview.row.questions', { count: fields.length })} · ${asked}`;
    }
    const { action, resources, message } = ask.request;
    const summary = summarizePermission(action, resources, {}, false);
    const targets = summary.targets.length > 0
      ? summary.targets.map((target) => {
        if (target.labelKey) return t(target.labelKey);
        return target.isPath ? formatPathForDisplay(target.value, homeDirectory) : target.value;
      })
      : resources.filter((resource) => resource !== '*');
    const name = summary.tool ? t(summary.titleKey, { tool: summary.tool }) : t(summary.titleKey);
    const what = targets.length > 0 ? `${name}: ${targets.join(', ')}` : name;
    const hold = safetyHoldOf(message);
    if (!hold) return what;
    const kind = hold.kind ? ` · ${t(safetyKindLabelKey(hold.kind))}` : '';
    return `${t('chat.permissionCard.heldBySafetyNet')}${kind} · ${what}`;
  };
}

export type OverviewAnswerArea = { session: Session; form: BlockingFormRequest; fields: AnswerableField[]; gone: boolean };

export const withOpenRow = (rows: OverviewSessionSections['waiting'], open: OverviewAnswerArea | null): OverviewSessionSections['waiting'] => (
  !open || rows.some((row) => row.session.id === open.session.id) ? rows : [...rows, { section: 'waiting', session: open.session, reason: 'question', pr: null }]
);

type HeldRow = { key: string; props: { title: string; note?: string | null; sub?: string | null; subHidden?: boolean }; settled?: boolean };

const drawnSignature = (rows: readonly HeldRow[]): string => JSON.stringify(rows.map(({ key, props, settled }) => [key, props.title, props.note, props.sub, props.subHidden, settled ?? false]));

const holdRows = <Row extends HeldRow>(held: readonly Row[], rows: readonly Row[]): Row[] => {
  const current = new Map(rows.map((row) => [row.key, row]));
  const seen = new Set(held.map((row) => row.key));
  return [
    ...held.map((row) => {
      const now = current.get(row.key);
      if (!now) return { ...row, settled: true };
      return { ...now, props: { ...now.props, sub: row.props.sub ? now.props.sub || row.props.sub : null, subHidden: !now.props.sub } };
    }),
    ...rows.filter((row) => !seen.has(row.key)),
  ];
};

export function useHeldRows<Row extends HeldRow>(rows: Row[], holding: boolean): Row[] {
  const [held, setHeld] = React.useState<Row[]>([]);
  const drawn = holding ? holdRows(held, rows) : rows;
  const next = holding ? drawn : [];
  if (drawnSignature(next) !== drawnSignature(held)) setHeld(next);
  return drawn;
}

export function useOverviewAnswering() {
  const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);
  const [open, setOpen] = React.useState<OverviewAnswerArea | null>(null);
  const live = open && blockingBySession.get(open.form.sessionID)?.forms.find((entry) => entry.id === open.form.id);
  const gone = !open || !live || !answerableFields(live) || formSignatureOf(live) !== formSignatureOf(open.form);
  if (open && open.gone !== gone) setOpen({ ...open, gone });
  const repliedAt = React.useRef(-Infinity);
  const close = (form?: BlockingFormRequest) => {
    if (form && !open?.gone) repliedAt.current = performance.now();
    setOpen((current) => (form && current?.form !== form ? current : null));
  };
  return {
    open,
    close,
    dropClickAfterReply: (event: React.MouseEvent) => { if (performance.now() - repliedAt.current < 500) event.stopPropagation(); },
    answer: (session: Session, form: BlockingFormRequest) => {
      const fields = answerableFields(form);
      if (fields) setOpen({ session, form, fields, gone: false });
    },
    closeOnEscape: (event: React.KeyboardEvent) => {
      if (!open || event.key !== 'Escape' || event.defaultPrevented || isIMECompositionEvent(event)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    },
  };
}
