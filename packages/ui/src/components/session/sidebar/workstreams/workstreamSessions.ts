import type { Session } from '@/lib/opencode/model';
import { getSessionWorkstreamId } from '@/lib/workstreams';
import type { SidebarWorkRef } from '../works/sidebarWorks';

export const collectWorkstreamSessionRefs = ({
  sessions,
  workstreamIds,
  projectIdOf,
  isChat,
  goneArchivedIds,
}: {
  sessions: readonly Session[];
  workstreamIds: ReadonlySet<string>;
  projectIdOf: (sessionId: string) => string | null;
  isChat: (directory: string | null | undefined) => boolean;
  goneArchivedIds: ReadonlySet<string>;
}): Map<string, SidebarWorkRef[]> => {
  const refsByWorkstream = new Map<string, SidebarWorkRef[]>();
  for (const session of sessions) {
    if (session.parentID || session.time?.archived || goneArchivedIds.has(session.id)) continue;
    const workstreamId = getSessionWorkstreamId(session);
    if (!workstreamId || !workstreamIds.has(workstreamId)) continue;
    const chat = isChat(session.directory);
    const ref: SidebarWorkRef = {
      kind: 'session',
      key: `session:${session.id}`,
      projectId: chat ? null : projectIdOf(session.id),
      rootSessionId: session.id,
      ...(chat ? { chat: true } : {}),
    };
    const refs = refsByWorkstream.get(workstreamId);
    if (refs) refs.push(ref);
    else refsByWorkstream.set(workstreamId, [ref]);
  }
  return refsByWorkstream;
};
