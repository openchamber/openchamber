import { cleanup, effect, keymap, signal, untracked, windowSize } from "nsh";
import type { MouseEvent } from "nsh";

import { useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { useLayoutAnimationMs } from "@/hooks/useLayoutAnimationMs";
import { useUIStore } from "@/stores/useUIStore";

import { focusedField } from "../../host/focus";
import { onPagePointer, pageTellsPointer } from "../../host/page";
import { direction } from "../../lib/i18n";
import { useSidebarPeek } from "../../ported/components/layout/useSidebarPeek";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { menuOpen } from "../../ui/dropdown-menu/menu-window-dismiss";
import { onUnclaimedEscape } from "../../ui/tooltip-escape";

type PeekHost = Parameters<typeof useSidebarPeek>[0]["host"];
type PeekEvent = Parameters<Parameters<PeekHost["subscribe"]>[0]>[0];

const mouseUnlessTold = (pointer: MouseEvent["pointerType"] | undefined) => pointer ?? "mouse";

export function createSidebarPeek({ headerHeight }: { headerHeight: () => number }) {
  const listeners = new Set<(event: PeekEvent) => void>();
  const tell = (event: PeekEvent) => { for (const listener of [...listeners]) listener(event); };
  const focusInside = signal(false);
  const host: PeekHost = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    isHeldOpen: () => untracked(() => menuOpen() || dialogOpen() || useSidebarSectionsUiStore.getState().managerOpen || (focusInside() && focusedField() !== null)),
  };
  const enabled = select(useUIStore, (state) => state.sidebarEdgePeekEnabled && !state.isSidebarOpen && !state.isMobile);
  const peek = useHook(() => useSidebarPeek({ enabled: enabled(), layoutAnimationMs: useLayoutAnimationMs(), host }));

  const escaped = () => tell({ type: "escape", composing: false, prevented: false });
  cleanup(onUnclaimedEscape(escaped));
  const boundBeforeEveryOtherEscape = keymap.bind("escape", escaped, { when: "always", passThrough: true });
  cleanup(boundBeforeEveryOtherEscape);

  const moved = (pointer: string, buttons: number, x: number, y: number, width: number) => tell({
    type: "move", pointer, buttons, fromStart: direction() === "rtl" ? width - x : x, belowHeader: y >= headerHeight(),
  });
  const left = () => tell({ type: "window-exit" });
  const viewsTellPointer = () => enabled() && !pageTellsPointer();
  effect(() => {
    if (enabled() && pageTellsPointer()) return onPagePointer(
      ({ pointerType, buttons, clientX, clientY }, width) => untracked(() => moved(pointerType, buttons, clientX, clientY, width)), left);
  });

  return {
    peek,
    sidebarFocus: {
      onFocusIn: () => focusInside.set(true),
      onFocusOut: () => focusInside.set(false),
    },
    pressOutside: () => tell({ type: "outside-press" }),
    onMouseMove: () => viewsTellPointer() ? ({ pagePosition, pointerType, pressedButton }: MouseEvent) =>
      moved(mouseUnlessTold(pointerType), pressedButton === null ? 0 : 1, pagePosition.x, pagePosition.y, windowSize().width) : undefined,
    onMouseLeave: () => viewsTellPointer() ? left : undefined,
  };
}
