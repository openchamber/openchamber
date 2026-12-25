import { context, effect, signal } from "nsh";

const PAGE = Symbol("page");
const holds = signal<{ area: symbol }[]>([]);

export const MenuHeldArea = context<symbol>(PAGE);

export function holdAreaWhileOpen(open: () => boolean, area?: () => symbol | undefined) {
  effect(() => {
    if (!open()) return;
    const hold = { area: area?.() ?? PAGE };
    holds.update((all) => [...all, hold]);
    const release = () => holds.update((all) => all.filter((other) => other !== hold));
    const releaseAfterTheClosingPress = () => setTimeout(release, 0);
    return releaseAfterTheClosingPress;
  });
}

export const areaHeldByMenu = (area: symbol = PAGE) => holds().some((hold) => hold.area === area);

export const menuTriggerClass = () => (holds().length > 0 ? "pointer-events-auto" : "");

export const unlessHeldByMenu = (pointerClasses: string) => (areaHeldByMenu() ? "" : pointerClasses);

export const takesPointerClass = () => unlessHeldByMenu("pointer-events-auto");
