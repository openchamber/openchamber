import { context, effect, signal, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

export const KeepAliveVisible = context<Accessor<boolean>>(() => true);

export type KeepAliveRetentionProps = {
  entryKey: string;
  visible: Accessor<boolean>;
  evict: (key: string) => void;
  children: () => JSX.Element;
};

export type KeepAliveProps = {
  cacheKey: string | null;
  capacity: number;
  onBeforeHide?: () => void;
  retention?: (props: KeepAliveRetentionProps) => JSX.Element;
  children: (key: string) => JSX.Element;
  class?: string;
};

export function nextEntries(entries: readonly string[], key: string | null, capacity: number, retained: boolean): string[] {
  if (key === null) return [...entries];
  const next = [...entries.filter((entry) => entry !== key), key];
  return !retained && next.length > capacity ? next.slice(next.length - capacity) : next;
}

export function KeepAlive(props: KeepAliveProps) {
  if (!Number.isInteger(props.capacity) || props.capacity < 1) {
    throw new Error("KeepAlive capacity must be a positive integer");
  }
  const outerVisible = KeepAliveVisible();
  const entries = signal<string[]>([]);
  const shown = signal<string | null>(null);
  let previous: string | null = null;

  effect(() => {
    const key = props.cacheKey;
    untracked(() => {
      if (previous !== null && previous !== key) props.onBeforeHide?.();
      previous = key;
      entries.set(nextEntries(entries(), key, props.capacity, props.retention !== undefined));
      shown.set(key);
    });
  });

  const evict = (key: string) => entries.set(entries().filter((entry) => entry !== key));
  const ordered = () => [...entries()].sort();

  return (
    <Each of={ordered()}>
      {(key: () => string) => {
        const visible = () => outerVisible() && shown() === key();
        const selected = () => shown() === key();
        const content = () => (
          <KeepAliveVisible.Provider value={visible}>
            <View class={`${props.class ?? "flex-1"} ${selected() ? "" : "hidden"}`}>{props.children(key())}</View>
          </KeepAliveVisible.Provider>
        );
        return props.retention ? props.retention({ entryKey: key(), visible, evict, children: content }) : content();
      }}
    </Each>
  );
}
