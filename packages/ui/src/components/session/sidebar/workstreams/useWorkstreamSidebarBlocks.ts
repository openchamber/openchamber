import React from 'react';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import type { Session } from '@/lib/opencode/model';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import type { SessionSidebarBlock } from '../sessionSidebarBlocks';
import type { SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import type { SidebarWorkRef } from '../works/sidebarWorks';
import { collectWorkstreamSessionRefs } from './workstreamSessions';

type WorkstreamSidebarBlock = Extract<SessionSidebarBlock, { kind: 'workstreams' }>['workstreams'][number];

export const useWorkstreamSidebarBlocks = ({
  sessions,
  ownershipBySessionId,
  goneArchivedIds,
  toWorkEntries,
}: {
  sessions: readonly Session[];
  ownershipBySessionId: ReadonlyMap<string, { projectId: string }>;
  goneArchivedIds: ReadonlySet<string>;
  toWorkEntries: (refs: readonly SidebarWorkRef[]) => readonly SessionSidebarWorkEntry[];
}): readonly WorkstreamSidebarBlock[] => {
  const workstreams = useSessionDisplayStore((state) => state.workstreams);
  const workstreamIds = React.useMemo(() => new Set(workstreams.map((workstream) => workstream.id)), [workstreams]);
  const entriesByWorkstream = React.useMemo(() => {
    const refsByWorkstream = collectWorkstreamSessionRefs({
      sessions,
      workstreamIds,
      projectIdOf: (sessionId) => ownershipBySessionId.get(sessionId)?.projectId ?? null,
      isChat: isChatDirectoryPath,
      goneArchivedIds,
    });
    return new Map([...refsByWorkstream].map(([id, refs]) => [id, toWorkEntries(refs)] as const));
  }, [goneArchivedIds, ownershipBySessionId, sessions, toWorkEntries, workstreamIds]);
  return React.useMemo(() => workstreams.map((workstream) => {
    const block = { id: workstream.id, name: workstream.name, entries: entriesByWorkstream.get(workstream.id) ?? [] };
    return workstream.archivedAt === undefined ? block : { ...block, archivedAt: workstream.archivedAt };
  }), [entriesByWorkstream, workstreams]);
};
