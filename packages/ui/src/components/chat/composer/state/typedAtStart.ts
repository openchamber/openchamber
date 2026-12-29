import { isNewSessionDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { isTransientRuntimeKey } from '@/lib/runtime-switch';
import { useInputStore } from '@/sync/input-store';
import { endAppStart, isAppStarting, isStartChat, wasKeptFromBefore } from '@/sync/start-chat';
import { moveAddedReferences, readLinkedReferences } from '../linkedReferenceDrafts';

export type StartText = {
    readonly old: string;
    readonly text: string;
    readonly oldAt: number | null;
    readonly added: boolean;
};

export const startTextOf = (old: string, typed = ''): StartText => ({ old, text: old + typed, oldAt: 0, added: false });

export const followStartText = (state: StartText, next: string): StartText => {
    const { old, text, oldAt } = state;
    if (next === text) return state;
    const shorter = Math.min(text.length, next.length);
    let from = 0;
    while (from < shorter && text[from] === next[from]) from += 1;
    let tail = 0;
    while (tail < shorter - from && text[text.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
    const to = text.length - tail;
    const replacedByOneLetter = next.length === 1 && text.length > 2;
    const inserted = next.length - tail > from || replacedByOneLetter;
    if (oldAt === null) return { old, text: next, oldAt, added: next !== '' && (state.added || inserted) };
    const oldEnd = oldAt + old.length;
    if (from >= oldEnd) return { ...state, text: next };
    if (to <= oldAt) return { ...state, text: next, oldAt: oldAt + next.length - text.length };
    const typedLeft = text.slice(0, Math.min(from, oldAt)) + text.slice(Math.max(to, oldEnd));
    return { old, text: next, oldAt: null, added: next !== '' && (inserted || typedLeft.trim() !== '') };
};

export const typedAtStart = ({ old, text, oldAt, added }: StartText): string => {
    if (!old) return text;
    if (oldAt === null) return added && text !== old ? text : '';
    return (text.slice(0, oldAt) + text.slice(oldAt + old.length)).trim();
};

export const startTextAfter = (state: StartText, before: string): StartText => {
    if (!before) return state;
    const inOrder = state.oldAt === 0;
    return { old: before + state.old, text: before + state.text, oldAt: inOrder ? 0 : null, added: state.added || !inOrder };
};

export const joinDraftTexts = (saved: string, typed: string): string => (
    saved && saved !== typed ? `${saved}\n\n${typed}` : typed
);

export const startTextFollows = (from: ChatDraftIdentity | null, to: ChatDraftIdentity | null): boolean => {
    if (!isAppStarting() || !from || !to || !isNewSessionDraftIdentity(from)) return false;
    if (from.runtimeKey !== to.runtimeKey && !isTransientRuntimeKey(from.runtimeKey)) return false;
    return isNewSessionDraftIdentity(to) || isStartChat(to.runtimeKey, to.sessionId);
};

export const moveAddedAtStart = (from: ChatDraftIdentity | null, to: ChatDraftIdentity | null): boolean => {
    const input = useInputStore.getState();
    const files = from ? input.getAttachedFiles(from) : [];
    const added = files.filter((file) => !wasKeptFromBefore(file.id));
    if (added.length && from) {
        input.restoreAttachedFiles(added, to);
        input.setAttachedFiles(files.filter((file) => wasKeptFromBefore(file.id)), from);
    }
    moveAddedReferences(from, to);
    return added.length === files.length && readLinkedReferences(from).length === 0;
};

export const endStartOnChat = (shown: ChatDraftIdentity | null): void => {
    if (shown && !isNewSessionDraftIdentity(shown)) endAppStart();
};
