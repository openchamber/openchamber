import { effect, signal, untracked } from "nsh";

import { focusedField } from "../host/focus";

const WAIT_MS = 5000;

type Waiting = { owner: string | null; field: ReturnType<typeof focusedField> };

export function createOpenWhenReady(options: {
  owner: () => string | null;
  ready: () => boolean;
  unavailable: () => boolean;
  setOpen: (open: boolean) => void;
}) {
  const waiting = signal<Waiting | null>(null);
  effect(() => {
    const wanted = waiting();
    if (!wanted) return;
    const field = focusedField();
    const same = wanted.owner === options.owner() && (field === null || field === wanted.field);
    if (options.ready() || options.unavailable() || !same) {
      const open = same && options.ready();
      untracked(() => {
        waiting.set(null);
        if (open) options.setOpen(true);
      });
      return;
    }
    const timer = setTimeout(() => waiting.set(null), WAIT_MS);
    return () => clearTimeout(timer);
  });
  return (open: boolean) => untracked(() => {
    if (options.ready()) options.setOpen(open);
    else waiting.set(open && !options.unavailable() && !waiting() ? { owner: options.owner(), field: focusedField() } : null);
  });
}
