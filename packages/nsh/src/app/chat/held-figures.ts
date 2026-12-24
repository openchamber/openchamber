import { effect, signal, type Accessor } from "nsh";

import { memo } from "../../state/bind";

const LONGEST_HOLD_MS = 2000;

type Later = (run: () => void, ms: number) => () => void;

const byTimeout: Later = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function heldFigures(willRead: Accessor<string | null>, later: Later = byTimeout) {
  const ready = signal<string | null>(null);
  const expired = signal(false);
  const holding = memo(() => {
    const session = willRead();
    return session !== null && session !== ready() && !expired();
  });
  effect(() => {
    if (holding()) return later(() => expired.set(true), LONGEST_HOLD_MS);
  });
  return {
    settle: (session: string | null) => {
      ready.set(session);
      if (session !== null) expired.set(false);
    },
    held: <T>(read: () => T): Accessor<T> => {
      let last: { value: T } | null = null;
      return memo(() => {
        if (last && holding()) return last.value;
        last = { value: read() };
        return last.value;
      });
    },
  };
}
