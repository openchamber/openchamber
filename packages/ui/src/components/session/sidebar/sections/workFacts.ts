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
import type { SessionGroup, SessionNode } from '../types';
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

type WorkSessions = { all: readonly Session[]; top: readonly Session[] };

const topOf = (all: readonly Session[]): WorkSessions => ({ all, top: all.filter((session) => !session.parentID) });

const groupSessions = new WeakMap<SessionGroup, WorkSessions>();

const collectWorkSessions = (ref: SidebarWorkRef, context: FactsContext): WorkSessions => {
  const all: Session[] = [];
  if (ref.kind === 'group') {
    const known = groupSessions.get(ref.group);
    if (known) return known;
    const stack: SessionNode[] = [...ref.group.sessions];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) continue;
      all.push(node.session);
      stack.push(...node.children);
    }
    const sessions = topOf(all);
    groupSessions.set(ref.group, sessions);
    return sessions;
  }
  const root = context.sessionById.get(ref.rootSessionId);
  if (root && !context.childrenMap.has(root.id)) return topOf([root]);
  const stack: Session[] = root ? [root] : [];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const session = stack.pop();
    if (!session || seen.has(session.id)) continue;
    seen.add(session.id);
    all.push(session);
    for (const child of context.childrenMap.get(session.id) ?? []) stack.push(child);
  }
  return topOf(all);
};

/**
 * A section asks every work in the list, and most filters read one or two
 * facts, so each fact is worked out when it is first read.
 */
class WorkFacts implements SidebarWorkFacts {
  readonly kind: SidebarWorkFacts['kind'];
  readonly projectId: string | null;
  private readonly group: SessionGroup | undefined;
  private collected: WorkSessions | null = null;

  constructor(private readonly ref: SidebarWorkRef, private readonly context: FactsContext) {
    this.projectId = ref.projectId;
    this.group = ref.kind === 'group' ? ref.group : ref.originGroup;
    if (ref.kind === 'group') this.kind = ref.group.space ? 'space' : 'worktree';
    else this.kind = context.runKeyBySessionId.has(ref.rootSessionId) ? 'run' : 'session';
  }

  private get sessions(): WorkSessions { return this.collected ??= collectWorkSessions(this.ref, this.context); }
  private get root(): Session | null { return this.ref.kind === 'session' ? this.context.sessionById.get(this.ref.rootSessionId) ?? null : null; }
  private get workNode(): string | null { return nodeIdOfLocation(this.root?.directory ?? (this.ref.kind === 'group' ? this.ref.group.directory : null)); }
  private get machinePlan() { return this.projectId === null ? undefined : this.context.machinePlans?.get(this.projectId); }
  private someTop(test: (facts: SessionRecordFacts) => boolean): boolean { return this.sessions.top.some((session) => test(recordFacts(session))); }

  get inWorktree() { return this.kind === 'worktree' || (this.ref.kind === 'session' && this.ref.originGroup !== undefined); }
  get lead() { return this.someTop((facts) => facts.lead); }
  get scheduled() { return this.someTop((facts) => facts.scheduled); }
  get folderId() { return findWorkFolderId(this.ref, this.context.folderByMember); }
  get pins() {
    const { root } = this;
    const worktree = this.group?.worktree;
    const lists = new Set<string>();
    if (worktree?.pinnedAt !== undefined && (!root || recordFacts(root).pin === null)) lists.add(worktree.pinList ?? DEFAULT_PIN_LIST);
    for (const session of this.ref.kind === 'group' ? this.sessions.top : root ? [root] : []) {
      const { pin } = recordFacts(session);
      if (pin !== null) lists.add(pin);
    }
    return [...lists];
  }
  get inWork() { return this.someTop((facts) => facts.work === 'open'); }
  get done() { return !this.inWork && this.someTop((facts) => facts.work === 'done'); }
  get running() {
    const { activeIds } = this.context.live;
    return this.sessions.all.some((session) => {
      if (activeIds.has(session.id)) return true;
      const btwSessionId = getBtwSessionID(session);
      return Boolean(btwSessionId && activeIds.has(btwSessionId));
    });
  }
  get needsAnswer() { return this.sessions.all.some((session) => this.context.live.blockingIds.has(session.id)); }
  get waitingOnYou() { return this.sessions.top.some((session) => !this.context.live.activeIds.has(session.id) && recordFacts(session).waitingOnYou); }
  get unread() { return this.sessions.top.some((session) => this.context.live.unreadIds.has(session.id)); }
  get failed() { return this.sessions.top.some((session) => this.context.live.failedIds.has(session.id)); }
  get looksDone() { return this.context.doneHintEnabled && this.someTop((facts) => facts.looksDone); }
  get hasPr() { return this.group?.worktree?.kind === 'pr' || this.someTop((facts) => facts.hasChange); }
  get hasIssue() { return this.someTop((facts) => facts.hasIssue); }
  get hasTrackerItem() { return this.someTop((facts) => facts.hasTrackerItem); }
  get hasPlan() {
    const { machinePlan } = this;
    return this.sessions.all.some((session) => {
      const nodeId = nodeIdOfLocation(session.directory);
      return nodeId === null ? this.context.planSessionIds.has(session.id)
        : machinePlan?.nodeId === nodeId && machinePlan.sessionIds.has(session.id);
    });
  }
  get planKnown() {
    const { workNode } = this;
    return this.projectId !== null
      && (workNode === null ? this.context.planKnownProjectIds?.has(this.projectId) === true : this.machinePlan?.nodeId === workNode)
      && this.sessions.all.every((session) => nodeIdOfLocation(session.directory) === workNode);
  }
  get hasGoal() { return this.someTop((facts) => facts.openGoal); }
  get lastActivityAt() { return this.sessions.all.reduce((latest, session) => Math.max(latest, session.time.updated), 0); }
  get texts() {
    return [
      ...this.sessions.top.map((session) => session.title ?? ''),
      ...(this.group ? [this.group.label, this.group.branch ?? ''] : []),
    ];
  }
}

export const buildSidebarWorkFacts = (ref: SidebarWorkRef, context: FactsContext): SidebarWorkFacts => new WorkFacts(ref, context);
