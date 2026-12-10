import { shallow } from "zustand/vanilla/shallow";

export { shallow };

export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  let held = false;
  let previous: U;
  return (state) => {
    const next = selector(state);
    if (held && shallow(previous, next)) return previous;
    held = true;
    previous = next;
    return next;
  };
}
