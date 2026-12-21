import { create } from 'zustand';

import { getRuntimeKey, isTransientRuntimeKey } from '@/lib/runtime-switch';
import { lostSiteLessTrackerProviders, useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

import type { ComposerReference } from './composerReferences';
import { connectedComposerReferences } from './linkedReferenceDrafts';

export type ComposerReferenceHandoff =
    | { kind: 'session'; sessionId: string; columnId?: string }
    | { kind: 'draft'; workDraftId: string; runtimeKey: string; columnId?: string };

type PendingComposerReferences = {
    pending: Array<{ references: ComposerReference[]; target: ComposerReferenceHandoff }>;
    push: (references: readonly ComposerReference[], target: ComposerReferenceHandoff) => void;
    consume: (target: ComposerReferenceHandoff) => ComposerReference[];
    consumeForComposer: (targets: readonly ComposerReferenceHandoff[], columnId?: string | null) => ComposerReference[];
    dropColumn: (columnId: string) => void;
};

const targetMatchesActiveRuntime = (target: ComposerReferenceHandoff): boolean => {
    if (target.kind !== 'draft') return true;
    const active = getRuntimeKey();
    return isTransientRuntimeKey(active) || target.runtimeKey === active;
};

const sameComposerReferenceTarget = (a: ComposerReferenceHandoff, b: ComposerReferenceHandoff): boolean => {
    if ((a.columnId ?? null) !== (b.columnId ?? null)) return false;
    if (a.kind === 'session') return b.kind === 'session' && a.sessionId === b.sessionId;
    if (b.kind !== 'draft') return false;
    return a.workDraftId === b.workDraftId && a.runtimeKey === b.runtimeKey;
};

export const resolveComposerReferenceHandoffTarget = (input: {
    columnPinned: boolean;
    btwActive: boolean;
    currentSessionId: string | null;
    draftOpen: boolean;
    workDraftId: string | null;
    runtimeKey: string;
}): ComposerReferenceHandoff | null => {
    if (input.columnPinned || input.btwActive) return null;
    if (input.currentSessionId) return { kind: 'session', sessionId: input.currentSessionId };
    if (!input.draftOpen || !input.workDraftId) return null;
    return { kind: 'draft', workDraftId: input.workDraftId, runtimeKey: input.runtimeKey };
};

export const resolveComposerReferenceHandoffTargets = (input: {
    columnPinned: boolean;
    btwActive: boolean;
    currentSessionId: string | null;
    draftOpen: boolean;
    workDraftId: string | null;
    runtimeKey: string;
    columnId: string | null;
}): ComposerReferenceHandoff[] => {
    if (input.btwActive) return [];
    const targets: ComposerReferenceHandoff[] = [];
    const generic = resolveComposerReferenceHandoffTarget(input);
    if (generic) targets.push(generic);
    if (!input.columnId) return targets;
    if (input.currentSessionId) {
        targets.push({ kind: 'session', sessionId: input.currentSessionId, columnId: input.columnId });
    } else if (!input.columnPinned && input.draftOpen && input.workDraftId) {
        targets.push({ kind: 'draft', workDraftId: input.workDraftId, runtimeKey: input.runtimeKey, columnId: input.columnId });
    }
    return targets;
};

export const usePendingComposerReferences = create<PendingComposerReferences>()((set, get) => ({
    pending: [],
    push: (references, target) => {
        const kept = targetMatchesActiveRuntime(target) ? connectedComposerReferences(references) : [...references];
        if (kept.length === 0) return;
        set((state) => ({ pending: [...state.pending, { references: kept, target }] }));
    },
    consume: (target) => get().consumeForComposer([target]),
    consumeForComposer: (targets, columnId) => {
        const { pending } = get();
        const matches = (entry: { target: ComposerReferenceHandoff }) => targets.some((target) => sameComposerReferenceTarget(entry.target, target));
        const taken = pending.filter(matches);
        const remaining = pending.filter((entry) => !matches(entry) && !(columnId && entry.target.columnId === columnId));
        if (taken.length === 0 && remaining.length === pending.length) return [];
        set({ pending: remaining });
        return connectedComposerReferences(taken.flatMap((entry) => entry.references));
    },
    dropColumn: (columnId) => {
        const { pending } = get();
        const remaining = pending.filter((entry) => entry.target.columnId !== columnId);
        if (remaining.length !== pending.length) set({ pending: remaining });
    },
}));

useTrackerAuthStore.subscribe((next, previous) => {
    if (next.entries === previous.entries) return;
    const { pending } = usePendingComposerReferences.getState();
    if (pending.length === 0) return;
    const lostSiteLess = lostSiteLessTrackerProviders(previous.entries, next.entries);
    let changed = false;
    const updated = pending.flatMap((entry) => {
        if (!targetMatchesActiveRuntime(entry.target)) return [entry];
        const kept = connectedComposerReferences(entry.references, next.entries, lostSiteLess);
        if (kept.length !== entry.references.length) changed = true;
        if (kept.length === 0) return [];
        return [kept.length === entry.references.length ? entry : { ...entry, references: kept }];
    });
    if (changed) usePendingComposerReferences.setState({ pending: updated });
});
