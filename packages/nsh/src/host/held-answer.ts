import { getRuntimeKey } from "@/lib/runtime-switch";

import { afterPageShows } from "./open-reads";

export type HeldAnswer<T> = {
  follow: (read: () => Promise<T>, show: (value: T) => void, failed: () => void) => () => void;
  keep: (value: T, runtime?: string) => void;
  change: (next: (value: T) => T) => void;
};

export function heldAnswer<T>(): HeldAnswer<T> {
  let held: { runtime: string; value: T } | null = null;
  let writes = 0;
  const followers = new Set<(value: T) => void>();
  const keep = (value: T, runtime = getRuntimeKey()) => {
    if (runtime !== getRuntimeKey()) return;
    writes += 1;
    held = { runtime, value };
    for (const show of [...followers]) show(value);
  };
  return {
    keep,
    change: (next) => { if (held?.runtime === getRuntimeKey()) keep(next(held.value)); },
    follow(read, show, failed) {
      const runtime = getRuntimeKey();
      let over = false;
      const load = () => {
        const before = writes;
        read().then((value) => {
          if (over || before !== writes) return;
          if (runtime !== getRuntimeKey()) return failed();
          held = { runtime, value };
          show(value);
        }, () => { if (!over && before === writes) failed(); });
      };
      const shown = held?.runtime === runtime ? held : null;
      if (shown) show(shown.value);
      followers.add(show);
      const stop = shown ? afterPageShows(load) : load();
      return () => {
        over = true;
        followers.delete(show);
        stop?.();
      };
    },
  };
}
