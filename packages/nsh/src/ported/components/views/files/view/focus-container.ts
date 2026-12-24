export type FocusContainer = {
  containsFocus(): boolean;
  subscribe(listener: () => void): () => void;
};

export function createFocusContainer() {
  let within = false;
  const listeners = new Set<() => void>();
  const report = (next: boolean) => () => {
    within = next;
    listeners.forEach((listener) => listener());
  };
  const container: FocusContainer = {
    containsFocus: () => within,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { container, focusProps: { onFocusIn: report(true), onFocusOut: report(false) } };
}
