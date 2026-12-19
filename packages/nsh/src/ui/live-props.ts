import { computed, untracked } from "nsh";
import type { Accessor } from "nsh";

export function liveProps<T extends {}>(read: () => T): T {
  const props: T = untracked(() => ({ ...read() }));
  for (const name in props) {
    Object.defineProperty(props, name, { configurable: true, enumerable: true, get: computed(() => read()[name]) });
  }
  return props;
}

export function whileShown<T>(initial: T, read: () => T | null | undefined): Accessor<T> {
  let last = initial;
  return computed(() => {
    last = read() ?? last;
    return last;
  });
}
