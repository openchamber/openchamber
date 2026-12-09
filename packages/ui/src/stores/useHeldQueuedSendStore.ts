import { create } from 'zustand';
import { useInputStore, type SyntheticContextPart } from '@/sync/input-store';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';

type HeldQueuedSend = {
    goal: { objective: string | null } | null;
    synthetic: SyntheticContextPart[];
};

type HeldQueuedSendStore = {
    held: Record<string, HeldQueuedSend>;
    hold: (draftKey: string, send: HeldQueuedSend) => void;
    take: (draftKey: string) => HeldQueuedSend | null;
};

export const useHeldQueuedSendStore = create<HeldQueuedSendStore>((set, get) => ({
    held: {},
    hold: (draftKey, send) => {
        if (!send.goal && send.synthetic.length === 0) return;
        set((state) => {
            const earlier = state.held[draftKey];
            const merged: HeldQueuedSend = earlier
                ? { goal: send.goal ?? earlier.goal, synthetic: [...earlier.synthetic, ...send.synthetic] }
                : send;
            return { held: { ...state.held, [draftKey]: merged } };
        });
    },
    take: (draftKey) => {
        const send = get().held[draftKey];
        if (!send) return null;
        set((state) => {
            const held = { ...state.held };
            delete held[draftKey];
            return { held };
        });
        return send;
    },
}));

export const applyHeldQueuedSend = (send: HeldQueuedSend, mailboxTarget: string | null): void => {
    if (send.goal) useSessionGoalArmStore.getState().setArmed(true, send.goal.objective);
    if (send.synthetic.length === 0) return;
    const input = useInputStore.getState();
    input.setPendingSyntheticParts([...(input.getPendingSyntheticParts(mailboxTarget) ?? []), ...send.synthetic], mailboxTarget);
};
