import { z } from 'zod';
import type { Session } from '@/lib/opencode/model';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { getLinkedIssues, isLinkedChange } from '@/lib/linkedIssues';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';
import { isLeadSession } from '@/lib/sessionLead';
import { getSessionPinList } from '@/lib/sessionPins';
import { getBtwSessionID } from '@/lib/sessionBtwMetadata';
import { getSessionWork, isDoneSuggested, isWaitingOnYou } from '@/lib/sessionWorkMetadata';
import { DEFAULT_PIN_LIST, type SidebarWorkFacts } from '@/lib/sidebarSections';
import type { SessionNode } from '../types';
import { findWorkFolderId, type SidebarFolderMembership, type SidebarWorkRef } from '../works/sidebarWorks';

export type SidebarLiveFacts = {
  activeIds: ReadonlySet<string>;
  blockingIds: ReadonlySet<string>;
  unreadIds: ReadonlySet<string>;
  failedIds: ReadonlySet<string>;
};

const scheduledRunSchema = z.object({ openchamber: z.object({ kind: z.literal('scheduled') }) });

type SessionRecordFacts = {
  work: 'open' | 'done' | null;
  looksDone: boolean;
  waitingOnYou: boolean;
  lead: boolean;
  scheduled: boolean;
  pin: string | null;
  openGoal: boolean;
  hasChange: boolean;
  hasIssue: boolean;
  hasTrackerItem: boolean;
};

const recordFactsCache = new WeakMap<Session, SessionRecordFacts>();

const recordFacts = (session: Session): SessionRecordFacts => {
  const cached = recordFactsCache.get(session);
  if (cached) return cached;
  const links = getLinkedIssues(session);
  const goal = getSessionGoal(session);
  const facts: SessionRecordFacts = {
    work: getSessionWork(session)?.state ?? null,
    looksDone: isDoneSuggested(session),
    waitingOnYou: isWaitingOnYou(session),
    lead: isLeadSession(session),
    scheduled: scheduledRunSchema.safeParse(session.metadata).success,
    pin: getSessionPinList(session),
    openGoal: goal !== null && goal.status !== 'complete',
    hasChange: links.some(isLinkedChange),
    hasIssue: links.some((link) => !isLinkedChange(link) && link.kind !== 'tracker'),
    hasTrackerItem: links.some((link) => link.kind === 'tracker'),
  };
  recordFactsCache.set(session, facts);
  return facts;
};

type SidebarPlanFacts = ReadonlySet<string>;

export const EMPTY_SIDEBAR_LIVE_FACTS: SidebarLiveFacts = {
  activeIds: new Set(), blockingIds: new Set(), unreadIds: new Set(), failedIds: new Set(),
};

type FactsContext = {
  sessionById: ReadonlyMap<string, Session>;
  childrenMap: ReadonlyMap<string, readonly Session[]>;
  runKeyBySessionId: ReadonlyMap<string, string>;
  live: SidebarLiveFacts;
  planSessionIds: SidebarPlanFacts;
  planKnownProjectIds?: ReadonlySet<string>;
  machinePlans?: ReadonlyMap<string, { nodeId: string; sessionIds: ReadonlySet<string> }>;
  folderByMember: ReadonlyMap<string, SidebarFolderMembership>;
  doneHintEnabled: boolean;
};

const collectWorkSessions = (ref: SidebarWorkRef, context: FactsContext) => {
  const all: Session[] = [];
  if (ref.kind === 'group') {
    const stack: SessionNode[] = [...ref.group.sessions];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) continue;
      all.push(node.session);
      stack.push(...node.children);
    }
  } else {
    const root = context.sessionById.get(ref.rootSessionId);
    const stack: Session[] = root ? [root] : [];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const session = stack.pop();
      if (!session || seen.has(session.id)) continue;
      seen.add(session.id);
      all.push(session);
      for (const child of context.childrenMap.get(session.id) ?? []) stack.push(child);
    }
  }
  return { all, top: all.filter((session) => !session.parentID) };
};

const lazy = <T>(read: () => T): (() => T) => {
  let known: { value: T } | null = null;
  return () => (known ??= { value: read() }).value;
};

/**
 * A section asks every work in the list, and most filters read one or two
 * facts, so each fact is worked out when it is first read.
 */
export const buildSidebarWorkFacts = (ref: SidebarWorkRef, context: FactsContext): SidebarWorkFacts => {
  const sessions = lazy(() => collectWorkSessions(ref, context));
  const topFacts = lazy(() => sessions().top.map(recordFacts));
  const group = ref.kind === 'group' ? ref.group : ref.originGroup;
  const worktree = group?.worktree;
  const root = ref.kind === 'session' ? context.sessionById.get(ref.rootSessionId) ?? null : null;
  const machinePlan = ref.projectId === null ? undefined : context.machinePlans?.get(ref.projectId);
  const workNode = lazy(() => nodeIdOfLocation(root?.directory ?? (ref.kind === 'group' ? ref.group.directory : null)));
  const inWork = lazy(() => topFacts().some((facts) => facts.work === 'open'));
  let kind: SidebarWorkFacts['kind'] = 'session';
  if (ref.kind === 'group') kind = ref.group.space ? 'space' : 'worktree';
  else if (context.runKeyBySessionId.has(ref.rootSessionId)) kind = 'run';
  const folderId = lazy(() => findWorkFolderId(ref, context.folderByMember));
  const pins = lazy(() => {
    const lists = new Set<string>();
    if (worktree?.pinnedAt !== undefined && (!root || recordFacts(root).pin === null)) lists.add(worktree.pinList ?? DEFAULT_PIN_LIST);
    const pinnedRecords = ref.kind === 'group' ? topFacts() : [root].flatMap((session) => (session ? [recordFacts(session)] : []));
    for (const facts of pinnedRecords) {
      if (facts.pin !== null) lists.add(facts.pin);
    }
    return [...lists];
  });
  const hasPlan = lazy(() => sessions().all.some((session) => {
    const nodeId = nodeIdOfLocation(session.directory);
    return nodeId === null ? context.planSessionIds.has(session.id)
      : machinePlan?.nodeId === nodeId && machinePlan.sessionIds.has(session.id);
  }));
  const planKnown = lazy(() => ref.projectId !== null
    && (workNode() === null ? context.planKnownProjectIds?.has(ref.projectId) === true : machinePlan?.nodeId === workNode())
    && sessions().all.every((session) => nodeIdOfLocation(session.directory) === workNode()));
  const lastActivityAt = lazy(() => sessions().all.reduce((latest, session) => Math.max(latest, session.time.updated), 0));
  const texts = lazy(() => [
    ...sessions().top.map((session) => session.title ?? ''),
    ...(group ? [group.label, group.branch ?? ''] : []),
  ]);
  return {
    kind,
    inWorktree: kind === 'worktree' || (ref.kind === 'session' && ref.originGroup !== undefined),
    get lead() { return topFacts().some((facts) => facts.lead); },
    get scheduled() { return topFacts().some((facts) => facts.scheduled); },
    projectId: ref.projectId,
    get folderId() { return folderId(); },
    get pins() { return pins(); },
    get inWork() { return inWork(); },
    get done() { return !inWork() && topFacts().some((facts) => facts.work === 'done'); },
    get running() {
      return sessions().all.some((session) => {
        if (context.live.activeIds.has(session.id)) return true;
        const btwSessionId = getBtwSessionID(session);
        return Boolean(btwSessionId && context.live.activeIds.has(btwSessionId));
      });
    },
    get needsAnswer() { return sessions().all.some((session) => context.live.blockingIds.has(session.id)); },
    get waitingOnYou() { return sessions().top.some((session) => !context.live.activeIds.has(session.id) && recordFacts(session).waitingOnYou); },
    get unread() { return sessions().top.some((session) => context.live.unreadIds.has(session.id)); },
    get failed() { return sessions().top.some((session) => context.live.failedIds.has(session.id)); },
    get looksDone() { return context.doneHintEnabled && topFacts().some((facts) => facts.looksDone); },
    get hasPr() { return worktree?.kind === 'pr' || topFacts().some((facts) => facts.hasChange); },
    get hasIssue() { return topFacts().some((facts) => facts.hasIssue); },
    get hasTrackerItem() { return topFacts().some((facts) => facts.hasTrackerItem); },
    get hasPlan() { return hasPlan(); },
    get planKnown() { return planKnown(); },
    get hasGoal() { return topFacts().some((facts) => facts.openGoal); },
    get lastActivityAt() { return lastActivityAt(); },
    get texts() { return texts(); },
  };
};
