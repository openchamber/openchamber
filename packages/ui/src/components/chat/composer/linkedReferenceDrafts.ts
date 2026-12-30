import { create } from 'zustand';

import { getChatDraftIdentityKey, subscribeChatDraftDeletion, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { getRuntimeKey, isTransientRuntimeKey } from '@/lib/runtime-switch';
import { isTrackerInstanceDisconnected, lostSiteLessTrackerProviders, useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

import { withComposerReferences, type ComposerReference } from './composerReferences';
import { readStoredSharedPageChips, storeSharedPageChips } from './sharedPageChipDrafts';

type LinkedReferenceDraftsState = {
    drafts: Map<string, ComposerReference[]>;
    set: (references: readonly ComposerReference[], target: ChatDraftIdentity | null) => void;
    clear: (target: ChatDraftIdentity | null) => void;
    move: (from: ChatDraftIdentity | null, to: ChatDraftIdentity | null) => void;
};

const NO_REFERENCES: ComposerReference[] = [];

const runtimeByDraftKey = new Map<string, string>();

const matchesActiveRuntime = (runtimeKey: string | null | undefined): boolean => {
    if (!runtimeKey) return true;
    const active = getRuntimeKey();
    return isTransientRuntimeKey(active) || runtimeKey === active;
};

export const connectedComposerReferences = (
    references: readonly ComposerReference[],
    entries = useTrackerAuthStore.getState().entries,
    lostSiteLess?: ReadonlySet<string>,
): ComposerReference[] => references.filter((reference) => (
    reference.kind !== 'tracker-item'
    || (
        !(lostSiteLess?.has(reference.provider) && !reference.instance)
        && !isTrackerInstanceDisconnected(entries[reference.provider], reference.instance)
    )
));

const storedAtStart = readStoredSharedPageChips();
const storedShareKeys = new Set([...storedAtStart.values()].flat().map((chip) => chip.shareKey));

export const useLinkedReferenceDrafts = create<LinkedReferenceDraftsState>()((set) => ({
    drafts: new Map<string, ComposerReference[]>(storedAtStart),
    move: (from, to) => {
        if (!from || !to) return;
        const fromKey = getChatDraftIdentityKey(from);
        const toKey = getChatDraftIdentityKey(to);
        if (fromKey === toKey) return;
        set((state) => {
            const source = state.drafts.get(fromKey);
            if (!source) return state;
            const drafts = new Map(state.drafts);
            const merged = withComposerReferences(source, drafts.get(toKey) ?? []);
            const kept = matchesActiveRuntime(to.runtimeKey) ? connectedComposerReferences(merged) : merged;
            runtimeByDraftKey.delete(fromKey);
            drafts.delete(fromKey);
            if (kept.length > 0) {
                runtimeByDraftKey.set(toKey, to.runtimeKey);
                drafts.set(toKey, kept);
            } else {
                runtimeByDraftKey.delete(toKey);
                drafts.delete(toKey);
            }
            return { drafts };
        });
    },
    set: (references, target) => {
        if (!target) return;
        const key = getChatDraftIdentityKey(target);
        const kept = matchesActiveRuntime(target.runtimeKey) ? connectedComposerReferences(references) : [...references];
        set((state) => {
            const drafts = new Map(state.drafts);
            if (kept.length > 0) {
                runtimeByDraftKey.set(key, target.runtimeKey);
                drafts.set(key, kept);
            } else {
                runtimeByDraftKey.delete(key);
                drafts.delete(key);
            }
            return { drafts };
        });
    },
    clear: (target) => {
        if (!target) return;
        const key = getChatDraftIdentityKey(target);
        runtimeByDraftKey.delete(key);
        set((state) => {
            if (!state.drafts.has(key)) return state;
            const drafts = new Map(state.drafts);
            drafts.delete(key);
            return { drafts };
        });
    },
}));

export const readLinkedReferences = (target: ChatDraftIdentity | null): ComposerReference[] => {
    if (!target) return NO_REFERENCES;
    return useLinkedReferenceDrafts.getState().drafts.get(getChatDraftIdentityKey(target)) ?? NO_REFERENCES;
};

const wasStoredAtStart = (reference: ComposerReference): boolean => (
    reference.kind === 'shared-page' && storedShareKeys.has(reference.shareKey)
);

export const moveAddedReferences = (from: ChatDraftIdentity | null, to: ChatDraftIdentity | null): void => {
    const references = readLinkedReferences(from);
    const added = references.filter((reference) => !wasStoredAtStart(reference));
    if (!added.length || !to) return;
    const { set } = useLinkedReferenceDrafts.getState();
    set(withComposerReferences(added, readLinkedReferences(to)), to);
    set(references.filter(wasStoredAtStart), from);
};

export const useDraftLinkedReferences = (target: ChatDraftIdentity | null): ComposerReference[] => {
    const key = target ? getChatDraftIdentityKey(target) : null;
    return useLinkedReferenceDrafts((state) => (key ? state.drafts.get(key) ?? NO_REFERENCES : NO_REFERENCES));
};

useTrackerAuthStore.subscribe((next, previous) => {
    if (next.entries === previous.entries) return;
    const { drafts } = useLinkedReferenceDrafts.getState();
    if (drafts.size === 0) return;
    const lostSiteLess = lostSiteLessTrackerProviders(previous.entries, next.entries);
    let changed = false;
    const updated = new Map<string, ComposerReference[]>();
    for (const [key, references] of drafts) {
        if (!matchesActiveRuntime(runtimeByDraftKey.get(key))) {
            updated.set(key, references);
            continue;
        }
        const kept = connectedComposerReferences(references, next.entries, lostSiteLess);
        if (kept.length !== references.length) changed = true;
        if (kept.length > 0) updated.set(key, kept.length === references.length ? references : kept);
        else runtimeByDraftKey.delete(key);
    }
    if (changed) useLinkedReferenceDrafts.setState({ drafts: updated });
});

subscribeChatDraftDeletion((identity) => useLinkedReferenceDrafts.getState().clear(identity));
useLinkedReferenceDrafts.subscribe((state) => storeSharedPageChips(state.drafts));
