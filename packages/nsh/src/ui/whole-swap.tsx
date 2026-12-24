import { batch, computed, effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { readMark, whenReadsSettle } from "../host/open-reads";

const LONGEST_WAIT_MS = 250;
const LEAVES_AFTER_MS = 50;

export function WholeSwap<Key extends string>(props: { page: Key; testID?: string; children: (page: Key) => JSX.Element }) {
  const shown = signal<Key | null>(null);
  const unfinished = new Map<Key, number>();
  const wanted = computed(() => {
    const { page } = props;
    const mark = unfinished.get(page) ?? readMark();
    unfinished.set(page, mark);
    return { page, mark };
  });
  const leaving = signal<Key | null>(null);
  const pages = computed(() => [...new Set([leaving(), shown(), wanted().page])].filter((page) => page !== null));
  effect(() => {
    if (leaving() === null) return;
    const timer = setTimeout(() => leaving.set(null), LEAVES_AFTER_MS);
    return () => clearTimeout(timer);
  });
  effect(() => {
    const { page, mark } = wanted();
    if (untracked(shown) === page) return;
    return whenReadsSettle(mark, LONGEST_WAIT_MS, () => batch(() => {
      leaving.set(untracked(shown));
      shown.set(page);
      unfinished.clear();
    }));
  });
  return (
    <Each of={pages()} key={(page) => page}>
      {(page) => (
        <View testID={props.testID} class={`absolute inset-0 ${shown() === page() ? "" : "opacity-0"}`}
          style={{ pointerEvents: shown() === page() ? "auto" : "none" }} accessibilityElementsHidden={shown() !== page()} disabled={leaving() === page() && shown() !== page() || undefined}>
          {untracked(() => props.children(page()))}
        </View>
      )}
    </Each>
  );
}
