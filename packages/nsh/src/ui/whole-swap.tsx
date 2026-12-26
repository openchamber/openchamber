import { batch, computed, effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { readMark, whenReadsSettle } from "../host/open-reads";
import { inPage } from "../web/page/seam";

const answeredPages = new Map<string, string>();

const LONGEST_WAIT_MS = 250;
const LEAVES_AFTER_MS = 50;
const LONGEST_WAIT_AHEAD_MS = 10_000;

export function WholeSwap<Key extends string>(props: { page: Key; likely?: Key | null; answersFor?: (page: Key) => string | null; onShown?: () => void; testID?: string; children: (page: Key) => JSX.Element }) {
  const atOnce = inPage();
  const built = signal(untracked(() => props.page));
  let builtAhead: Key | null = null;
  let current = untracked(built);
  const asked = computed(() => {
    const { page } = props;
    if (page === built() || page === builtAhead) current = page;
    return current;
  });
  const shown = signal<Key | null>(null);
  const unfinished = new Map<Key, number>();
  const wanted = computed(() => {
    const page = asked();
    const mark = unfinished.get(page) ?? readMark();
    unfinished.set(page, mark);
    return { page, mark };
  });
  const ahead = computed(() => {
    const page = props.likely ?? null;
    if (page === null || page === untracked(shown)) return null;
    const mark = unfinished.get(page) ?? readMark();
    unfinished.set(page, mark);
    return { page, mark };
  });
  effect(() => {
    const { page } = props;
    if (atOnce || page === untracked(asked)) return built.set(page);
    let build: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => { build = setTimeout(() => built.set(page)); });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(build);
    };
  });
  const leaving = signal<Key | null>(null);
  const pages = computed(() => [...new Set([leaving(), shown(), ahead()?.page ?? null, wanted().page])].filter((page) => page !== null));
  effect(() => {
    if (leaving() === null) return;
    const timer = setTimeout(() => leaving.set(null), LEAVES_AFTER_MS);
    return () => clearTimeout(timer);
  });
  effect(() => {
    const next = ahead();
    builtAhead = next?.page ?? null;
    if (!next) return;
    const forget = () => { if (untracked(wanted).page !== next.page) unfinished.delete(next.page); };
    const stop = whenReadsSettle(next.mark, LONGEST_WAIT_AHEAD_MS, forget);
    return () => { stop(); forget(); };
  });
  effect(() => {
    const { page, mark } = wanted();
    if (untracked(shown) === page || props.page !== page) return;
    const answers = untracked(() => props.answersFor?.(page) ?? null);
    return whenReadsSettle(answers !== null && answeredPages.get(page) === answers ? null : mark, LONGEST_WAIT_MS, (answered) => batch(() => {
      if (answers !== null && answered) answeredPages.set(page, answers);
      if (!atOnce) leaving.set(untracked(shown));
      shown.set(page);
      unfinished.clear();
      props.onShown?.();
    }));
  });
  return (
    <Each of={pages()} key={(page) => page}>
      {(page) => (
        <View testID={props.testID} class={`absolute inset-0 ${shown() === page() ? "" : "opacity-0"}`}
          style={{ pointerEvents: shown() === page() ? undefined : "none" }} accessibilityElementsHidden={shown() !== page()} disabled={shown() !== page() && (leaving() === page() || wanted().page !== page()) || undefined}>
          {untracked(() => props.children(page()))}
        </View>
      )}
    </Each>
  );
}
