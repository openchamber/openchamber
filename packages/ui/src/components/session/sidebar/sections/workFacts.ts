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

export const buildSidebarWorkFacts = (ref: SidebarWorkRef, context: FactsContext): SidebarWorkFacts => {
  const { all, top } = collectWorkSessions(ref, context);
  const group = ref.kind === 'group' ? ref.group : ref.originGroup;
  const worktree = group?.worktree;
  const root = ref.kind === 'session' ? context.sessionById.get(ref.rootSessionId) ?? null : null;
  const machinePlan = ref.projectId === null ? undefined : context.machinePlans?.get(ref.projectId);
  const workNode = nodeIdOfLocation(root?.directory ?? (ref.kind === 'group' ? ref.group.directory : null));
  const hasPlan = all.some((session) => {
    const nodeId = nodeIdOfLocation(session.directory);
    return nodeId === null ? context.planSessionIds.has(session.id)
      : machinePlan?.nodeId === nodeId && machinePlan.sessionIds.has(session.id);
  });
  const planKnown = ref.projectId !== null && (workNode === null
    ? context.planKnownProjectIds?.has(ref.projectId) === true
    : machinePlan?.nodeId === workNode);
  const topFacts = top.map(recordFacts);
  const inWork = topFacts.some((facts) => facts.work === 'open');
  let kind: SidebarWorkFacts['kind'] = 'session';
  if (ref.kind === 'group') kind = ref.group.space ? 'space' : 'worktree';
  else if (context.runKeyBySessionId.has(ref.rootSessionId)) kind = 'run';
  const pins = new Set<string>();
  if (worktree?.pinnedAt !== undefined && (!root || recordFacts(root).pin === null)) pins.add(worktree.pinList ?? DEFAULT_PIN_LIST);
  const pinnedRecords = ref.kind === 'group' ? topFacts : [root].flatMap((session) => (session ? [recordFacts(session)] : []));
  for (const facts of pinnedRecords) {
    if (facts.pin !== null) pins.add(facts.pin);
  }
  return {
    kind,
    inWorktree: kind === 'worktree' || (ref.kind === 'session' && ref.originGroup !== undefined),
    lead: topFacts.some((facts) => facts.lead),
    scheduled: topFacts.some((facts) => facts.scheduled),
    projectId: ref.projectId,
    folderId: findWorkFolderId(ref, context.folderByMember),
    pins: [...pins],
    inWork,
    done: !inWork && topFacts.some((facts) => facts.work === 'done'),
    running: all.some((session) => {
      if (context.live.activeIds.has(session.id)) return true;
      const btwSessionId = getBtwSessionID(session);
      return Boolean(btwSessionId && context.live.activeIds.has(btwSessionId));
    }),
    needsAnswer: all.some((session) => context.live.blockingIds.has(session.id)),
    waitingOnYou: top.some((session) => !context.live.activeIds.has(session.id) && recordFacts(session).waitingOnYou),
    unread: top.some((session) => context.live.unreadIds.has(session.id)),
    failed: top.some((session) => context.live.failedIds.has(session.id)),
    looksDone: context.doneHintEnabled && topFacts.some((facts) => facts.looksDone),
    hasPr: worktree?.kind === 'pr' || topFacts.some((facts) => facts.hasChange),
    hasIssue: topFacts.some((facts) => facts.hasIssue),
    hasTrackerItem: topFacts.some((facts) => facts.hasTrackerItem),
    hasPlan,
    planKnown: planKnown && all.every((session) => nodeIdOfLocation(session.directory) === workNode),
    hasGoal: topFacts.some((facts) => facts.openGoal),
    lastActivityAt: all.reduce((latest, session) => Math.max(latest, session.time.updated), 0),
    texts: [
      ...top.map((session) => session.title ?? ''),
      ...(group ? [group.label, group.branch ?? ''] : []),
    ],
  };
};
