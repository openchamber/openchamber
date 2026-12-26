import * as React from 'react';
import type { IslandHub } from '@/components/chat/engine/native/islandHub';
import { compareLeadStream } from '@/components/chat/column/leadStream';
import { buildSameRows } from '@/components/chat/lib/turns/liveRowParts';
import { buildLiveStreamingEntry } from '@/components/chat/lib/turns/streamingTailEntry';
import type { LiveTailStore } from '@/components/chat/timeline/liveTailStore';
import type { RenderEntry } from '@/components/chat/timeline/types';
import type { ChatMessageEntry } from '@/components/chat/lib/turns/types';
import { isLeadProjection, leadPublications } from '@/lib/leadConversation';
import type { Message, Part } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { LivePartsVisible } from '@/sync/session-message-hooks';
import { subscribeDirectorySessionMessages } from '@/sync/session-message-subscribers';
import { useDirectoryStore } from '@/sync/sync-context';
import { registerTranscriptTail } from '@/sync/transcript-tail';

const NO_MESSAGES: readonly Message[] = [];
const NO_PARTS: Part[] = [];

const tailIdsOf = (entry: RenderEntry | undefined): readonly string[] => {
    if (!entry) return [];
    return entry.kind === 'turn' ? entry.turn.assistantMessageIds : [entry.message.info.id];
};
const tailMessagesOf = (entry: RenderEntry): readonly ChatMessageEntry[] => entry.kind === 'turn' ? entry.turn.assistantMessages : [entry.message];
const sameMessages = (left: readonly Message[], right: readonly Message[]) => left === right
    || (left.length === right.length && left.every((message, index) => message.id === right[index].id));
const publishedOf = (sessionId: string) => useGlobalSessionsStore.getState().entityById.get(sessionId)?.metadata;
const samePublications = (left: ReturnType<typeof publishedOf>, right: ReturnType<typeof publishedOf>) => left === right
    || JSON.stringify(leadPublications(left)) === JSON.stringify(leadPublications(right));

export const useTranscriptTail = ({ enabled, sessionId, directory, messages, entry, showTurnChangedFiles, liveTail, hub }: {
    enabled: boolean;
    sessionId: string;
    directory: string | undefined;
    messages: readonly ChatMessageEntry[];
    entry: RenderEntry | undefined;
    showTurnChangedFiles: boolean;
    liveTail: LiveTailStore;
    hub: IslandHub;
}): (() => void) => {
    // external: https://react.dev/reference/react-compiler/directives/use-no-memo the compiler would keep the first reading of the store, which changes without a render.
    'use no memo';
    const partsVisible = React.useContext(LivePartsVisible);
    const store = useDirectoryStore(directory);
    const renderedRef = React.useRef<(() => () => void) | null>(null);
    const releaseRef = React.useRef<(() => void) | null>(null);
    const readParts = (ids: readonly string[]) => {
        const { part } = store.getState();
        return Object.fromEntries(ids.map((id) => [id, part[id] ?? NO_PARTS]));
    };
    const readMessages = () => store.getState().message[sessionId] ?? NO_MESSAGES;
    const shownMessages = readMessages();
    const lastId = shownMessages.at(-1)?.id;
    const tailIds = tailIdsOf(entry);
    const ids = lastId === undefined || tailIds.includes(lastId) ? tailIds : [...tailIds, lastId];
    const shownParts = readParts(ids);
    const shownMetadata = publishedOf(sessionId);

    const catchUp = (): boolean => {
        if (!sameMessages(shownMessages, readMessages())) return false;
        const lead = messages.some((message) => isLeadProjection(message.info));
        if (lead && !samePublications(shownMetadata, publishedOf(sessionId))) return false;
        const parts = readParts(ids);
        const changed = ids.filter((id) => parts[id] !== shownParts[id]);
        if (changed.length === 0) return true;
        const own = entry ? tailMessagesOf(entry).filter((message) => !isLeadProjection(message.info)).map((message) => message.info.id) : [];
        const staysHidden = (id: string) => lead && !tailIds.includes(id) && compareLeadStream(id, true)(shownParts, parts, shownParts);
        if (!changed.every((id) => own.includes(id) || staysHidden(id))) return false;
        if (!entry || !changed.some((id) => own.includes(id))) return true;
        if (!own.every((id) => buildSameRows({ [id]: shownParts[id] }, { [id]: parts[id] }))) return false;
        const islands = hub.getSnapshot();
        liveTail.set(buildLiveStreamingEntry(entry, { livePartsByMessageId: parts, showTurnChangedFiles, mergeHiddenUserTurns: true }));
        liveTail.notify();
        return islands === hub.getSnapshot();
    };

    // external: https://react.dev/reference/react/Activity a hidden Activity runs neither layout nor passive effects; insertion effects still run with its commits.
    React.useInsertionEffect(() => {
        renderedRef.current = enabled && partsVisible ? () => registerTranscriptTail(sessionId, {
            catchUp,
            follow: (listener) => subscribeDirectorySessionMessages(store, sessionId, listener),
        }) : null;
    });
    const markDrawn = React.useCallback(() => {
        if (renderedRef.current) releaseRef.current = renderedRef.current();
    }, []);
    React.useLayoutEffect(markDrawn);
    React.useInsertionEffect(() => () => releaseRef.current?.(), [enabled, sessionId]);
    return markDrawn;
};
