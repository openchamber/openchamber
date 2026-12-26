import type { Session } from '@/lib/opencode/model';
import type { SessionDraft } from '@/stores/useSessionDraftsStore';
import type { SessionSidebarTimelineEntry, SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import { createLocalDayStart, type TimelineActivity } from '../timelineDates';
import { orderSidebarWorks, projectsSessionRows, resolveWorkActivity, sessionWorkKey, type SidebarWorkIndex, type SidebarWorkRef, type WorktreeArchiveAnchors } from '../works/sidebarWorks';

const LEAD: TimelineActivity = { kind: 'lead' };
const UNSTARTED: TimelineActivity = { kind: 'unstarted' };

export const buildTimelineEntries = ({
  orderedSessions,
  workIndex,
  archive,
  include,
  isExcluded,
  sessionRows = false,
  isLiveSpace,
  orderValueOf,
  isPinned,
  rootDrafts,
  sessionRowDrafts = [],
  toWorkEntries,
}: {
  orderedSessions: readonly Session[];
  workIndex: SidebarWorkIndex;
  archive: WorktreeArchiveAnchors;
  include: (session: Session) => boolean;
  isExcluded: (ref: SidebarWorkRef) => boolean;
  sessionRows?: boolean;
  isLiveSpace: (ref: SidebarWorkRef) => boolean;
  orderValueOf: (session: Session) => number;
  isPinned: (session: Session) => boolean;
  rootDrafts: readonly { draft: SessionDraft; projectId: string }[];
  sessionRowDrafts?: readonly SessionSidebarWorkEntry[];
  toWorkEntries: (refs: readonly SidebarWorkRef[]) => readonly SessionSidebarWorkEntry[];
}): readonly SessionSidebarTimelineEntry[] => {
  const refs = orderSidebarWorks(orderedSessions, workIndex, include, archive.timelineAnchors).filter((ref) => !isExcluded(ref));
  const ordered = resolveWorkActivity({ orderedSessions, index: workIndex, include, orderValueOf, isPinned, archivedAt: archive.archivedAt });
  const activityByKey = new Map<string, TimelineActivity>(refs.map((ref) => [ref.key, ordered.get(ref.key) ?? UNSTARTED]));
  const seen = new Set(refs.map((ref) => ref.key));
  const unstarted = workIndex.groupWorks.filter((ref) => !seen.has(ref.key) && !isExcluded(ref) && !projectsSessionRows(ref.group, sessionRows));
  const isPinnedWorktree = (ref: SidebarWorkRef): boolean => (ref.kind === 'group' ? ref.group : ref.originGroup)?.worktree?.pinnedAt !== undefined;
  for (const ref of unstarted) activityByKey.set(ref.key, isLiveSpace(ref) ? LEAD : UNSTARTED);
  refs.unshift(...unstarted.filter(isLiveSpace));
  refs.push(...unstarted.filter((ref) => !isLiveSpace(ref)));
  for (const ref of refs) if (isPinnedWorktree(ref)) activityByKey.set(ref.key, LEAD);
  const withActivity = (entry: SessionSidebarWorkEntry): SessionSidebarTimelineEntry => {
    if (entry.kind === 'draft') return { ...entry, activity: LEAD };
    const key = entry.kind === 'group' ? entry.groupKey : sessionWorkKey(entry.item.node.session.id);
    return { ...entry, activity: activityByKey.get(key) ?? UNSTARTED };
  };
  const entries = [
    ...rootDrafts.map(({ draft, projectId }): SessionSidebarWorkEntry => ({ kind: 'draft', draft, projectId })),
    ...sessionRowDrafts,
    ...toWorkEntries([...refs.filter(isPinnedWorktree), ...refs.filter((ref) => !isPinnedWorktree(ref))]),
  ].map(withActivity);
  return byDay(entries);
};

const byDay = (entries: SessionSidebarTimelineEntry[]): SessionSidebarTimelineEntry[] => {
  const slots = entries.flatMap((entry, index) => (entry.activity.kind === 'active' ? [index] : []));
  const dayStartOf = createLocalDayStart();
  const active = slots
    .map((index) => {
      const entry = entries[index];
      return { entry, day: entry.activity.kind === 'active' ? dayStartOf(entry.activity.at) : 0 };
    })
    .sort((left, right) => right.day - left.day);
  slots.forEach((slot, index) => { entries[slot] = active[index].entry; });
  return entries;
};
