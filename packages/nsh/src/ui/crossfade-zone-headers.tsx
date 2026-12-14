import { computed, createMotion, effect, reduceMotion, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

type Header = { key: string; index: number };

export function useCrossfadeZoneHeaders(
  headers: () => readonly Header[],
  firstVisible: () => number,
  suspended: () => boolean = () => false,
) {
  const active = computed(() => {
    if (suspended()) return null;
    const first = firstVisible();
    let current: Header | null = null;
    for (const header of headers()) {
      if (header.index > first) break;
      current = header;
    }
    return current;
  });
  const activeKey = computed(() => active()?.key ?? null);
  const stickyHeaderIndices = computed(() => {
    const header = active();
    return header ? [header.index] : [];
  });
  const layoutKey = computed(() => JSON.stringify(headers().map(({ key, index }) => [key, index])));
  const outgoing = signal<string | null>(null);
  let previous: string | null = null;
  let previousLayout: string | undefined;

  effect(() => {
    const current = activeKey();
    const layout = layoutKey();
    const reduced = reduceMotion();
    if (layout !== previousLayout || current === null || reduced) outgoing.set(null);
    else if (current !== previous) outgoing.set(previous);
    previous = current;
    previousLayout = layout;
  });

  return {
    activeKey,
    stickyHeaderIndices,
    outgoing,
    finishFade: (key: string) => {
      if (untracked(outgoing) === key) outgoing.set(null);
    },
  };
}

export function OutgoingZoneHeader(props: {
  headerKey: string;
  onFinish: (key: string) => void;
  children: JSX.Element;
  testID?: string;
}) {
  const fade = createMotion({ initial: { opacity: 1 } });
  effect(() => {
    const key = props.headerKey;
    let cancelled = false;
    void fade.play({ duration: 150, easing: [0, 0, 0.58, 1], keyframes: { opacity: [1, 0] } }).then(({ finished }) => {
      if (finished && !cancelled) props.onFinish(key);
    });
    return () => {
      cancelled = true;
      fade.reset();
    };
  });

  return (
    <View testID={props.testID} disabled accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      class="pointer-events-none absolute inset-x-0 top-0 z-30" style={{ opacity: fade.opacity }}>
      {props.children}
    </View>
  );
}
