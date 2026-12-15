import { create } from 'zustand';

import type { ComposerReference } from './composerReferences';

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
        if (references.length === 0) return;
        set((state) => ({ pending: [...state.pending, { references: [...references], target }] }));
    },
    consume: (target) => get().consumeForComposer([target]),
    consumeForComposer: (targets, columnId) => {
        const { pending } = get();
        const matches = (entry: { target: ComposerReferenceHandoff }) => targets.some((target) => sameComposerReferenceTarget(entry.target, target));
        const taken = pending.filter(matches);
        const remaining = pending.filter((entry) => !matches(entry) && !(columnId && entry.target.columnId === columnId));
        if (taken.length === 0 && remaining.length === pending.length) return [];
        set({ pending: remaining });
        return taken.flatMap((entry) => entry.references);
    },
    dropColumn: (columnId) => {
        const { pending } = get();
        const remaining = pending.filter((entry) => entry.target.columnId !== columnId);
        if (remaining.length !== pending.length) set({ pending: remaining });
    },
}));
