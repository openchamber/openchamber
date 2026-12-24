import { effect, type Signal } from "nsh";

type Scoped = { scope: { isCurrent: () => boolean } };

export function closeWhenLeft<T extends Scoped>(dialog: Signal<T | null>) {
  effect(() => {
    const open = dialog();
    if (open && !open.scope.isCurrent()) dialog.set(null);
  });
}
