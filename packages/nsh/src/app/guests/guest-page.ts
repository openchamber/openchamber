import { cleanup, effect, untracked, type Accessor } from "nsh";

import { useOpenGuestPage } from "@/hooks/useGuestSurfaces";
import { resetGuestPageDirtyForRuntimeSwitch } from "@/lib/guests/page-dirty";
import type { InstalledGuest } from "@/lib/guests/types";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { useHook } from "../../state/hooks/use-hook";

export function openGuestPage(): Accessor<InstalledGuest | null> {
  const open = useHook(() => {
    const id = useUIStore((state) => state.openGuestPageId);
    return { id, page: useOpenGuestPage(id) };
  });
  effect(() => {
    const { id, page } = open();
    if (id && !page) untracked(() => useUIStore.getState().forceCloseGuestPage(id));
  });
  cleanup(subscribeRuntimeEndpointChanged(() => {
    resetGuestPageDirtyForRuntimeSwitch();
    useUIStore.getState().forceCloseGuestPage();
  }));
  return () => open().page;
}

export function closeGuestPage(guestId: string): void {
  if (useUIStore.getState().openGuestPageId === guestId) useUIStore.getState().setOpenGuestPage(null);
}
