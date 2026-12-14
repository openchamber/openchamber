import { context } from "nsh";
import type { Accessor, JSX, Signal } from "nsh";

export type ContextPanelHeaderSlot = Signal<JSX.Element[]>;

export const ContextPanelHeaderSlotContext = context<Accessor<ContextPanelHeaderSlot | null>>(() => null);

export function useInContextPanelHeader(): boolean {
  return ContextPanelHeaderSlotContext()() !== null;
}
