import { context, effect, lifecycle, signal, untracked } from "nsh";

const openMenus = signal<symbol[]>([]);

export const menuOpen = () => openMenus().length > 0;
export const MenuTooltipScope = context<symbol | null>(null);
export const tooltipBlockedByMenu = (scope: symbol | null) => menuOpen() && openMenus().at(-1) !== scope;

export function useMenuTooltipScope(open: () => boolean, onOpen?: () => void) {
  const scope = Symbol();
  effect(() => {
    if (!open()) return;
    if (onOpen) untracked(onOpen);
    openMenus.update((menus) => [...menus, scope]);
    return () => openMenus.update((menus) => menus.filter((menu) => menu !== scope));
  });
  return scope;
}

export function useMenuWindowDismiss(open: () => boolean, close: () => void, onOpen?: () => void) {
  return useMenuTooltipScope(open, () => {
    let was = lifecycle();
    effect(() => {
      const now = lifecycle();
      const left = was === "active" && now !== "active";
      was = now;
      if (left && untracked(open)) close();
    });
    onOpen?.();
  });
}
