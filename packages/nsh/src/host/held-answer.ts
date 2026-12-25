import { getRuntimeKey } from "@/lib/runtime-switch";

import { afterPageShows } from "./open-reads";

const PRIMED_FOR_MS = 5_000;

export type HeldAnswer<T> = {
  has: () => boolean;
  prime: (read: () => Promise<T>) => void;
  follow: (read: () => Promise<T>, show: (value: T) => void, failed: () => void) => () => void;
  keep: (value: T, runtime?: string) => void;
  change: (next: (value: T) => T) => void;
  forget: () => void;
};

export function heldAnswer<T>(): HeldAnswer<T> {
  let held: { runtime: string; value: T } | null = null;
  let writes = 0;
  let forgotten = 0;
  let primed: { runtime: string; at: number; answer: Promise<T> } | null = null;
  const followers = new Set<(value: T) => void>();
  const earlyAnswer = () => (primed?.runtime === getRuntimeKey() && Date.now() - primed.at < PRIMED_FOR_MS ? primed : null);
  const keep = (value: T, runtime = getRuntimeKey()) => {
    if (runtime !== getRuntimeKey()) return;
    writes += 1;
    held = { runtime, value };
    for (const show of [...followers]) show(value);
  };
  return {
    has: () => held?.runtime === getRuntimeKey(),
    keep,
    forget: () => {
      forgotten += 1;
      held = null;
      primed = null;
    },
    prime(read) {
      const runtime = getRuntimeKey();
      if (held?.runtime === runtime || earlyAnswer()) return;
      const before = writes;
      const known = forgotten;
      const asked = { runtime, at: Date.now(), answer: read() };
      primed = asked;
      asked.answer.then((value) => {
        if (primed !== asked) return;
        if (before === writes && known === forgotten && runtime === getRuntimeKey()) held = { runtime, value };
        else primed = null;
      }, () => { if (primed === asked) primed = null; });
    },
    change: (next) => { if (held?.runtime === getRuntimeKey()) keep(next(held.value)); },
    follow(read, show, failed) {
      const runtime = getRuntimeKey();
      let over = false;
      const early = earlyAnswer();
      primed = null;
      const load = (first?: typeof early) => {
        const before = writes;
        const known = forgotten;
        (first ? first.answer : read()).then((value) => {
          if (over || before !== writes) return;
          if (runtime !== getRuntimeKey()) return failed();
          if (known === forgotten) held = { runtime, value };
          show(value);
        }, () => { if (!over && before === writes) failed(); });
      };
      const shown = held?.runtime === runtime ? held : null;
      if (shown) show(shown.value);
      followers.add(show);
      const stop = shown ? early ? undefined : afterPageShows(() => load()) : load(early);
      return () => {
        over = true;
        followers.delete(show);
        stop?.();
      };
    },
  };
}

export function heldPerDirectory<T>() {
  const known = new Map<string, HeldAnswer<T>>();
  return {
    of: (directory: string) => {
      const held = known.get(directory) ?? heldAnswer<T>();
      known.set(directory, held);
      return held;
    },
    forget: () => known.forEach((held) => held.forget()),
  };
}
