import { signal } from "nsh";

const openDialogs = signal<readonly symbol[]>([]);

export const dialogOpen = () => openDialogs().length > 0;

export function dialogOpenAbove(owner: symbol): boolean {
  const at = openDialogs().indexOf(owner);
  return at >= 0 && at < openDialogs().length - 1;
}

export function holdDialogOpen(owner = Symbol()): () => void {
  openDialogs.update((owners) => [...owners, owner]);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    openDialogs.update((owners) => owners.filter((entry) => entry !== owner));
  };
}
