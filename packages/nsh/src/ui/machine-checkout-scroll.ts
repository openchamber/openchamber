import type { Accessor, ScrollRef } from "nsh";

import type { SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { useScrollToMachineCheckout } from "@/hooks/useMachineCheckoutNavigation";

import { useHook } from "../state/hooks/use-hook";

export type SidebarScrollRequest = { index: number; id: number; viewPosition?: number };

export function scrollToMachineCheckout(
  model: Accessor<SessionSidebarRowModel>,
  scroll: Accessor<ScrollRef | null>,
  request: (next: SidebarScrollRequest) => void,
): void {
  let negativeId = 0;
  const list = { scrollToIndex: (index: number) => request({ index, id: --negativeId, viewPosition: 0 }) };
  // SAFETY: useScrollToMachineCheckout reads only clientHeight, to tell a laid-out list from a hidden one; NSH mounts the list only when it shows.
  const laidOut: HTMLElement = Object.assign(Object.create(null), { clientHeight: 1 });
  useHook(() => useScrollToMachineCheckout(model(), scroll() ? laidOut : null, list));
}
