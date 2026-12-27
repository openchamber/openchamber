import { isNewSessionDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { holdForDraft, takeOwnPendingParts } from '@/stores/useHeldQueuedSendStore';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { useInputStore, type SyntheticContextPart } from '@/sync/input-store';
import { withContextIds } from '@/sync/synthetic-context-part';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';

export function firstSendFiles(identity: ChatDraftIdentity | null, initial: AttachedFile[], draft: NewSessionDraftState | null) {
    const live = () => useInputStore.getState().getAttachedFiles(identity);
    let originals = initial;
    let outgoing: AttachedFile[] | undefined;
    const current = () => {
        const files = live();
        return files.length === originals.length && files.every((file, index) => file === originals[index]);
    };
    const prepared = (files: AttachedFile[], directory?: string) => {
        const latest = live();
        if (latest.length !== initial.length || latest.some((file, index) => file !== initial[index])) return;
        if (draft && directory && !draft.preparedChatDirectory && useSessionUIStore.getState().newSessionDraft.preparedChatDirectory === directory) {
            draft.preparedChatDirectory = directory;
        }
        originals = latest;
        outgoing = files;
    };
    return { current, prepared, get originals() { return originals; }, get outgoing() { return outgoing; } };
}

export function pendingForSubmission(mailbox: string | null, bindToDraft: boolean) {
    const input = useInputStore.getState();
    const pending = input.getPendingSyntheticParts(mailbox) ?? [];
    if (!bindToDraft || pending.every(part => part.id)) return pending;
    const owned = withContextIds(pending);
    input.setPendingSyntheticParts(owned, mailbox);
    return owned;
}

export function submissionContext(
    identity: ChatDraftIdentity | null, draftKey: string | null, mailbox: string | null,
    target: InlineCommentDraftTarget | null, pending: readonly SyntheticContextPart[], defer: boolean,
) {
    const runtimeKey = getRuntimeKey();
    const input = useInputStore.getState();
    const comments = useInlineCommentDraftStore.getState();
    const takePending = () => pending.length ? takeOwnPendingParts(pending, input.consumePendingSyntheticParts(mailbox, pending), draftKey) : [];
    const syntheticParts = defer ? pending : withContextIds(takePending());
    const original = target ? comments.getDrafts(target) : null;
    const drafts = defer && original ? [...original].sort((a, b) => a.createdAt - b.createdAt)
        : target ? comments.consumeDrafts(target) : [];
    let consumed = !defer;
    let finish: (() => void) | undefined;
    const accepted = defer ? new Promise<void>(resolve => { finish = resolve; }) : undefined;
    const current = () => {
        if (target && useInlineCommentDraftStore.getState().getDrafts(target) !== original) return false;
        const parts = useInputStore.getState().getPendingSyntheticParts(mailbox) ?? [];
        return (!target && !pending.length) || (pending.length === parts.length && pending.every((part, index) => parts[index] === part));
    };
    const accept = () => {
        if (consumed) return;
        consumed = true;
        finish?.();
        if (pending.length) takePending();
        if (target && drafts.length) {
            const store = useInlineCommentDraftStore.getState();
            if (store.getDrafts(target) === original) store.consumeDrafts(target);
            else for (const draft of drafts) {
                if (store.getDrafts(target).includes(draft)) store.removeDraft(target, draft.id);
            }
        }
    };
    const restore = (owner: ChatDraftIdentity | null = identity) => {
        if (!consumed) return;
        consumed = false;
        if (target && drafts.length) {
            const destination = identity && isNewSessionDraftIdentity(identity) && owner?.sessionId && !isNewSessionDraftIdentity(owner)
                ? { directory: owner.directory, sessionKey: owner.sessionId } : target;
            useInlineCommentDraftStore.getState().restoreDrafts({ ...destination, runtimeKey },
                destination === target ? drafts : drafts.map(draft => ({ ...draft, sessionKey: destination.sessionKey })));
        }
        if (syntheticParts.length) holdForDraft(owner, { goal: null, synthetic: [...syntheticParts] });
    };
    return { drafts, syntheticParts, current, accept, accepted, restore };
}
