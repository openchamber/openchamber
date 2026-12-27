import { computed, context, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

export type WorkStatusLeadSlot = { draw: () => () => void; leads: () => boolean };

const LeadSlot = context<WorkStatusLeadSlot | null>(null);
export const WorkStatusLeadProvider = LeadSlot.Provider;

export function createWorkStatusLead<Id extends string>(order: Accessor<readonly Id[]>) {
  const drawn = signal<readonly { id: Id }[]>([]);
  const lead = computed(() => order().find((id) => drawn().some((entry) => entry.id === id)));
  return (id: Id): WorkStatusLeadSlot => ({
    draw: () => {
      const entry = { id };
      drawn.set([...untracked(drawn), entry]);
      return () => drawn.set(untracked(drawn).filter((other) => other !== entry));
    },
    leads: () => lead() === id,
  });
}

export function useWorkStatusLead(): () => boolean {
  const slot = LeadSlot();
  if (!slot) return () => false;
  effect(() => untracked(slot.draw));
  return computed(slot.leads);
}
