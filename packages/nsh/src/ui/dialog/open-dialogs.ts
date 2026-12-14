import { signal } from "nsh";

const openDialogs = signal(0);

export const dialogOpen = () => openDialogs() > 0;

export function holdDialogOpen(): () => void {
  openDialogs.update((count) => count + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    openDialogs.update((count) => count - 1);
  };
}
