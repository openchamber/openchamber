import { context, effect, signal, untracked } from "nsh";

type IconSlot = { add: () => () => void };

const ButtonIconSlot = context<IconSlot | null>(null);

export const ButtonIconSlotProvider = ButtonIconSlot.Provider;

export function createButtonIconSlot() {
  const icons = signal(0);
  const slot: IconSlot = {
    add: () => {
      icons.update((count) => count + 1);
      return () => icons.update((count) => count - 1);
    },
  };
  return { slot, hasIcon: () => icons() > 0 };
}

export function useButtonIcon() {
  const slot = ButtonIconSlot();
  if (slot) effect(() => untracked(() => slot.add()));
}
