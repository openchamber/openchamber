import React from 'react';

import {
  listPinnedRowItems,
  type PinnedRowInput,
  type PinnedRowItem,
} from '@/components/chat/column/pinnedRowItems';
import { useProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { usePinnedMessageLabels, type PinnedMessageLabel } from '@/hooks/usePinnedMessageLabels';
import { useSessionKnowledge } from '@/hooks/useSessionKnowledge';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { nodeIdOfLocation } from '@/lib/locations/location';
import type { Session } from '@/lib/opencode/model';
import { resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionSelector } from '@/sync/sync-context';

type PinnedMessages = { ids: readonly string[]; revertMessageId: string | null };

const NO_MESSAGES: PinnedMessages = { ids: [], revertMessageId: null };
const NO_DRAFT_PINS = { notes: [], plans: [] };

const pinnedByOwner = new WeakMap<object, { session: string; pinned: PinnedMessages }>();

const readPinnedMessages = (session: Session | undefined): PinnedMessages | null => {
  if (!session) return null;
  const revertMessageId = session.revert?.messageID ?? null;
  const owner = session.metadata ?? session;
  const sessionKey = `${session.id}\u0000${session.parentID ?? ''}\u0000${session.time?.created ?? ''}\u0000${revertMessageId ?? ''}`;
  const held = pinnedByOwner.get(owner);
  if (held?.session === sessionKey) return held.pinned;
  const pinned = { ids: getContextObligatoryMessages(session).map((entry) => entry.id), revertMessageId };
  pinnedByOwner.set(owner, { session: sessionKey, pinned });
  return pinned;
};

const samePinnedMessages = (left: PinnedMessages | null, right: PinnedMessages | null): boolean => (
  left === right || (left !== null && right !== null
    && left.revertMessageId === right.revertMessageId && left.ids.join(' ') === right.ids.join(' '))
);

const usePinnedMessages = (sessionId: string | null, directory: string | undefined): PinnedMessages => {
  const live = useSessionSelector(sessionId, directory, readPinnedMessages, samePinnedMessages);
  const listed = useGlobalSessionsStore(React.useCallback(
    (state) => (live === null && sessionId ? readPinnedMessages(state.entityById.get(sessionId)) : null),
    [live, sessionId],
  ));
  return live ?? listed ?? NO_MESSAGES;
};

type Shown = {
  items: PinnedRowItem[];
  labels: ReadonlyMap<string, PinnedMessageLabel>;
};

type PinnedRowModel = Shown & { project: ProjectRef | null };

type Options = {
  sessionId: string | null;
  directory: string | undefined;
  readAllLabels: boolean;
  retry: number;
  carriesDraft: boolean;
};

export const usePinnedRowItems = ({ sessionId, directory, readAllLabels, retry, carriesDraft }: Options): PinnedRowModel => {
  const draft = sessionId === null;
  const pinnedMessages = usePinnedMessages(sessionId, directory);
  const liveIds = React.useMemo(
    () => pinnedMessages.ids.filter((id) => pinnedMessages.revertMessageId === null || id < pinnedMessages.revertMessageId),
    [pinnedMessages],
  );
  const messageLabels = usePinnedMessageLabels(sessionId, directory ?? null, liveIds, readAllLabels ? 'all' : 'last', retry);

  const draftDirectory = useSessionUIStore((state) => (draft ? state.currentSessionDirectory : null));
  const project = useProjectContextOwner(draft ? draftDirectory : directory ?? null);
  const remote = Boolean(nodeIdOfLocation(directory));
  const knowledge = useSessionKnowledge(directory ?? null, sessionId, {
    enabled: !draft && !remote && 'pinned',
    project: draft || remote ? null : project,
  });

  const draftPins = useSessionUIStore((state) => (draft ? state.newSessionDraft.projectContextPins : undefined)) ?? NO_DRAFT_PINS;
  const draftHasPins = draft && draftPins.notes.length + draftPins.plans.length > 0;
  const contextId = draftHasPins && project ? resolveProjectContextId(project) : null;
  const draftEntry = useProjectContextStore((state) => (contextId ? state.entries[contextId] : undefined));
  React.useEffect(() => {
    if (contextId && project) void useProjectContextStore.getState().load(project);
  }, [contextId, project]);

  const current = React.useMemo((): Shown => {
    const labels = new Map(messageLabels.map((label) => [label.id, label]));
    const shared: Pick<PinnedRowInput, 'sessionId' | 'messageIds' | 'missingMessageIds' | 'revertMessageId'> = {
      sessionId,
      messageIds: pinnedMessages.ids,
      missingMessageIds: new Set(messageLabels.filter((label) => label.state === 'missing').map((label) => label.id)),
      revertMessageId: pinnedMessages.revertMessageId,
    };
    if (draft) {
      return {
        labels,
        items: listPinnedRowItems({
          ...shared,
          pins: draftPins,
          notes: (draftEntry?.notes ?? []).map((note) => ({ id: note.id, body: note.body, origin: note.origin ?? null })),
          plans: draftEntry?.plans ?? [],
        }),
      };
    }
    const summary = knowledge.entry?.summary;
    return {
      labels,
      items: listPinnedRowItems({
        ...shared,
        pins: remote ? null : knowledge.recordPins,
        notes: summary?.notes ?? [],
        plans: summary?.plans ?? [],
      }),
    };
  }, [draft, draftEntry, draftPins, knowledge, messageLabels, pinnedMessages, remote, sessionId]);

  const recordPins = knowledge.recordPins;
  const knowledgeSettled = recordPins !== null && (
    remote
    || recordPins.notes.length + recordPins.plans.length === 0
    || Boolean(knowledge.entry?.summary)
    || knowledge.entry?.status === 'failed'
  );
  const [carried, setCarried] = React.useState<Shown | null>(null);
  const keepsCarried = !draft && carriesDraft && !knowledgeSettled;
  React.useEffect(() => {
    setCarried(draft ? current : (held) => (keepsCarried ? held : null));
  }, [current, draft, keepsCarried]);
  const shown = keepsCarried && carried ? carried : current;

  return React.useMemo(() => ({ ...shown, project }), [project, shown]);
};
