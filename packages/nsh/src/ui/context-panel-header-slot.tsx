import { context, effect, signal, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { drawnFor, drawnHere } from "../web/page/page-root";

export function createContextPanelHeaderSlot() {
  return drawnHere(signal<JSX.Element[]>([]));
}

export type ContextPanelHeaderSlot = ReturnType<typeof createContextPanelHeaderSlot>;

const HeaderSlot = context<Accessor<ContextPanelHeaderSlot | null>>(() => null);

export type ContextPanelHeaderSlotProviderProps = {
  value: ContextPanelHeaderSlot | null;
  children: JSX.Element;
};

export type ContextPanelHeaderToolbarProps = {
  children: JSX.Element;
};

export function ContextPanelHeaderSlotProvider(props: ContextPanelHeaderSlotProviderProps) {
  return <HeaderSlot.Provider value={() => props.value}>{props.children}</HeaderSlot.Provider>;
}

export function useInContextPanelHeader(): Accessor<boolean> {
  const slot = HeaderSlot();
  return () => slot() !== null;
}

export function ContextPanelHeaderToolbar(props: ContextPanelHeaderToolbarProps) {
  const target = HeaderSlot();
  effect(() => {
    const slot = target();
    if (!slot) return;

    const toolbar = drawnFor(slot, () => <View class="flex-row min-w-0 flex-1 items-stretch">{props.children}</View>);
    slot.set([...untracked(slot), toolbar]);
    return () => slot.set(untracked(slot).filter((entry) => entry !== toolbar));
  });

  return () => target() ? null : props.children;
}
